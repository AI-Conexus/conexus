"""How the copy task reaches a company's database (decision 0092): the address of a connection
through the internet is checked and pinned, and a bridge of the company is asked first and then
opened as a `cloudflared` child that serves `127.0.0.1`. The tap only connects where this says."""

from __future__ import annotations

import http.client
import ipaddress
import os
import shutil
import socket
import subprocess
import time
import typing as t
from collections.abc import Callable, Mapping
from pathlib import Path

from conexus_extraction.contract import Reach

# The copy's network leaves only by 5432 (`infra/aws/lib/copy.ts:135`).
DIRECT_PORT = 5432
ASK_SECONDS = 10
LISTEN_SECONDS = 10

ADDRESS_REFUSED = "COPY_SOURCE_ADDRESS_REFUSED"
BRIDGE_REFUSED = "COPY_SOURCE_BRIDGE_REFUSED"
BRIDGE_OFFLINE = "COPY_SOURCE_BRIDGE_OFFLINE"
UNREACHABLE = "COPY_SOURCE_UNREACHABLE"

Resolver = Callable[..., list[tuple[t.Any, ...]]]


class Refused(Exception):
    """The reach says no, with the code the round ends by."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class Endpoint:
    """Where the tap connects. `hostaddr` is the checked address: libpq connects to it and keeps
    `host` for TLS, so a name that changes its answer later leads nowhere new."""

    def __init__(
        self,
        host: str,
        hostaddr: str,
        port: int,
        sslmode: str,
        child: subprocess.Popen[bytes] | None = None,
    ) -> None:
        self.host, self.hostaddr, self.port, self.sslmode = host, hostaddr, port, sslmode
        self._child = child

    def close(self) -> None:
        """Ends the `cloudflared` the task opened; the task owns it and it dies with the round."""
        if self._child is None or self._child.poll() is not None:
            return
        self._child.terminate()
        try:
            self._child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self._child.kill()
            self._child.wait()


def is_public_address(ip: str) -> bool:
    """A unicast address of the internet: `is_global` also holds for the multicast ranges."""
    address = ipaddress.IPv4Address(ip)
    return address.is_global and not address.is_multicast


def https_connection(hostname: str) -> http.client.HTTPSConnection:
    return http.client.HTTPSConnection(hostname, timeout=ASK_SECONDS)


def open_reach(
    where: Reach,
    credential: Mapping[str, str],
    folder: Path,
    resolve: Resolver = socket.getaddrinfo,
) -> Endpoint:
    if where["kind"] == "DIRECT":
        return _direct(credential["host"], resolve)
    return _bridged(where["hostname"], credential, folder)


def _direct(host: str, resolve: Resolver) -> Endpoint:
    """IPv4 only: the copy's network leaves for no other. A written IPv6 address and a name with no
    IPv4 address find nothing here."""
    try:
        found = resolve(host, DIRECT_PORT, family=socket.AF_INET, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        found = []
    addresses = [str(each[4][0]) for each in found if each[0] == socket.AF_INET]
    if not addresses or not all(is_public_address(ip) for ip in addresses):
        raise Refused(ADDRESS_REFUSED)
    return Endpoint(host, addresses[0], DIRECT_PORT, "require")


def _bridged(hostname: str, credential: Mapping[str, str], folder: Path) -> Endpoint:
    client_id, secret = credential["bridge_client_id"], credential["bridge_client_secret"]
    _asked(hostname, client_id, secret)
    program = shutil.which("cloudflared")
    if program is None:
        raise Refused(UNREACHABLE)
    port = _free_port()
    with (folder / "cloudflared.log").open("ab") as log:
        child = subprocess.Popen(
            [
                program,
                *["access", "tcp", "--hostname", hostname, "--url", f"127.0.0.1:{port}"],
                *["--loglevel", "info"],
            ],
            env={
                **os.environ,
                "TUNNEL_SERVICE_TOKEN_ID": client_id,
                "TUNNEL_SERVICE_TOKEN_SECRET": secret,
            },
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
        )
    endpoint = Endpoint("127.0.0.1", "127.0.0.1", port, "prefer", child)
    if not _listening(port, child):
        endpoint.close()
        raise Refused(UNREACHABLE)
    return endpoint


def _asked(hostname: str, client_id: str, secret: str) -> None:
    """One HTTPS question that follows no redirect: Cloudflare says why a bridge says no (401, 403
    or a redirect to a login: the credential; 530: the company's `cloudflared` is off). Any other
    answer lets the round go on."""
    connection = https_connection(hostname)
    headers = {"CF-Access-Client-Id": client_id, "CF-Access-Client-Secret": secret}
    try:
        connection.request("GET", "/", headers=headers)
        status = connection.getresponse().status
    except (OSError, http.client.HTTPException):
        raise Refused(UNREACHABLE) from None
    finally:
        connection.close()
    if status in (401, 403) or 300 <= status < 400:
        raise Refused(BRIDGE_REFUSED)
    if status == 530:
        raise Refused(BRIDGE_OFFLINE)


def _free_port() -> int:
    with socket.socket() as held:
        held.bind(("127.0.0.1", 0))
        return int(held.getsockname()[1])


def _listening(port: int, child: subprocess.Popen[bytes]) -> bool:
    deadline = time.monotonic() + LISTEN_SECONDS
    while child.poll() is None and time.monotonic() < deadline:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
        except OSError:
            time.sleep(0.05)
        else:
            return True
    return False
