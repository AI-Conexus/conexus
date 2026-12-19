"""A `cloudflared access tcp` for the tests: it listens on `--url` and relays each connection to
`FAKE_CLOUDFLARED_UPSTREAM` (host:port). It records its arguments, the `TUNNEL_` variables and its
own stderr in `FAKE_CLOUDFLARED_LOG` when it is stopped. `FAKE_CLOUDFLARED_CUT` (`<text>:<bytes>`)
closes a connection `<bytes>` after the client sent `<text>`, as a bridge that drops. At
`--loglevel debug` it writes the token to its stderr, as the real one does."""

from __future__ import annotations

import json
import os
import signal
import socket
import sys
import threading
import time
import typing as t
from contextlib import suppress
from pathlib import Path

Closing = threading.Event()
Connections = [0]


def relay(client: socket.socket, upstream: tuple[str, int], cut: tuple[bytes, int] | None) -> None:
    server = socket.create_connection(upstream)
    # Small replies each way: Nagle with a delayed ACK would hold each for 40 ms.
    for each in (client, server):
        each.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    seen = bytearray()
    budget = [-1]

    def up() -> None:
        while data := client.recv(65536):
            if cut is not None and budget[0] < 0:
                seen.extend(data)
                if cut[0] in seen:
                    budget[0] = cut[1]
            server.sendall(data)
        server.shutdown(socket.SHUT_WR)

    threading.Thread(target=up, daemon=True).start()
    try:
        while data := server.recv(65536):
            if budget[0] >= 0:
                data = data[: budget[0]]
                budget[0] -= len(data)
            client.sendall(data)
            if budget[0] == 0:
                break
    except OSError:
        pass
    finally:
        for each in (client, server):
            # `up` still waits in `recv` on one of them: only a shutdown ends the connection.
            with suppress(OSError):
                each.shutdown(socket.SHUT_RDWR)
            each.close()


def main(argv: list[str]) -> int:
    options = dict(zip(argv[2::2], argv[3::2], strict=False))
    host, port = options["--url"].rsplit(":", 1)
    upstream_host, upstream_port = os.environ["FAKE_CLOUDFLARED_UPSTREAM"].rsplit(":", 1)
    cut: tuple[bytes, int] | None = None
    if "FAKE_CLOUDFLARED_CUT" in os.environ:
        text, after = os.environ["FAKE_CLOUDFLARED_CUT"].rsplit(":", 1)
        cut = (text.encode(), int(after))
    if options.get("--loglevel") == "debug":
        print(
            "DBG token", os.environ.get("TUNNEL_SERVICE_TOKEN_SECRET"), file=sys.stderr, flush=True
        )
    started = time.time()
    print("INF Start Websocket listener", options["--url"], file=sys.stderr, flush=True)
    listener = socket.create_server((host, int(port)))
    signal.signal(signal.SIGTERM, lambda *_: Closing.set())
    listener.settimeout(0.05)
    while not Closing.is_set():
        try:
            client, _ = listener.accept()
        except TimeoutError:
            continue
        Connections[0] += 1
        args = (client, (upstream_host, int(upstream_port)), cut)
        threading.Thread(target=relay, args=args, daemon=True).start()
    held = Path(os.readlink("/proc/self/fd/2")).read_text()
    record: dict[str, t.Any] = {
        "pid": os.getpid(),
        "started": started,
        "connections": Connections[0],
        "argv": argv,
        "env": {k: v for k, v in os.environ.items() if k.startswith("TUNNEL_")},
        "stderr": held,
    }
    with Path(os.environ["FAKE_CLOUDFLARED_LOG"]).open("a") as log:
        log.write(json.dumps(record) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
