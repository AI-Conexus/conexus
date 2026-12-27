from __future__ import annotations

import http.client
import http.server
import json
import os
import socket
import ssl
import subprocess
import sys
import threading
import time
import typing as t
import urllib.parse
import uuid
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path

import boto3
import psycopg
import pytest
import sqlalchemy as sa
from jsonschema import Draft202012Validator, FormatChecker
from pyiceberg.types import DecimalType
from singer_sdk.sql import SQLStream

from conexus_extraction import entry
from conexus_extraction.contract import Spec, SpecInvalid, parse_spec
from conexus_extraction.copy import reach
from conexus_extraction.copy.database_tap import TapConexusBanco
from conexus_extraction.copy.update import Mode, Updater
from conexus_extraction.lake.athena import Athena
from tests.conftest import REGION, Postgres, Task, certificate, free_port

OWNER = os.environ.get("CONEXUS_TEST_DATABASE_URL", "")
PUBLIC = "93.184.216.34"
FULL: Mode = {"kind": "FULL"}
CUT_AFTER = 400_000
CLIENTES = ("clientes", "lago_clientes")
PEDIDOS = ("pedidos", "lago_pedidos")
AVULSA = ("avulsa", "lago_avulsa")
RECORDINGS = Path(__file__).parent / "recordings" / "database"
# Invented values (security S40): none of them is a real login or address.
LOGIN = {"id": "id-sentinela-8f2a", "secret": "segredo-sentinela-b71c"}


FAKE = Path(__file__).parent / "fake_cloudflared.py"
SPEC_SCHEMA = Draft202012Validator(
    json.loads((Path(__file__).parents[1] / "contract" / "copy-task.schema.json").read_text())[
        "spec"
    ],
    format_checker=FormatChecker(),
)


@dataclass(frozen=True)
class Source:
    """A database of its own with the three tables of the U1 proof and a read-only login, as a
    company's. Its own database, so that a discovery never meets another test's DDL."""

    database: str
    user: str
    password: str
    schema: str = "prova"

    def id(self, table: str) -> str:
        return f"{self.schema}__{table}"

    def query(self, text: str) -> list[tuple[t.Any, ...]]:
        with psycopg.connect(psycopg.conninfo.make_conninfo(OWNER, dbname=self.database)) as db:
            db.autocommit = True
            cursor = db.execute(text)
            return cursor.fetchall() if cursor.description else []

    def rows(self, table: str, *columns: str) -> list[tuple[t.Any, ...]]:
        return sorted(self.query(f"SELECT {', '.join(columns)} FROM {self.schema}.{table}"))

    def credential(self, **change: str) -> dict[str, str]:
        held = {
            "host": urllib.parse.urlsplit(OWNER).hostname or "",
            "port": "5432",
            "database": self.database,
            "user": self.user,
            "password": self.password,
        }
        return {**held, **change}


@pytest.fixture
def make_source() -> Iterator[Callable[[int], Source]]:
    made: list[Source] = []

    def make(clientes: int) -> Source:
        suffix = uuid.uuid4().hex[:10]
        source = Source(f"fonte_{suffix}", f"leitor_{suffix}", f"senha-{suffix}")
        made.append(source)
        with psycopg.connect(OWNER, autocommit=True) as admin:
            admin.execute(f"CREATE DATABASE {source.database}")
            admin.execute(f"CREATE ROLE {source.user} LOGIN PASSWORD '{source.password}'")
            # Membership lets the teardown end the sessions this role leaves open.
            admin.execute(f"GRANT {source.user} TO CURRENT_USER")
        for statement in (
            "CREATE SCHEMA prova",
            "CREATE TABLE prova.clientes (id integer PRIMARY KEY, nome text)",
            "INSERT INTO prova.clientes SELECT n, 'Cliente ' || n "
            f"FROM generate_series(1, {clientes}) n",
            "CREATE TABLE prova.pedidos (cliente integer, numero integer, "
            "valor numeric(18, 4), taxa numeric, PRIMARY KEY (cliente, numero))",
            "INSERT INTO prova.pedidos SELECT c, p, (c * 100 + p) + 0.1234, "
            "round((c + p) / 7.0, 10) FROM generate_series(1, 20) c, generate_series(1, 3) p",
            "CREATE TABLE prova.avulsa (nota text)",
            "INSERT INTO prova.avulsa VALUES ('a'), ('b'), ('b')",
            f"GRANT USAGE ON SCHEMA prova TO {source.user}",
            f"GRANT SELECT ON ALL TABLES IN SCHEMA prova TO {source.user}",
        ):
            source.query(statement)
        return source

    yield make
    with psycopg.connect(OWNER, autocommit=True) as admin:
        for source in made:
            admin.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = %s",
                (source.user,),
            )
            # Without FORCE, which refuses with 42501 when an autovacuum worker is in the database.
            admin.execute(f"DROP DATABASE {source.database}")
            admin.execute(f"DROP ROLE {source.user}")


def database_spec(
    task: Task,
    source: Source,
    where: dict[str, t.Any],
    credential: dict[str, str],
    *tables: tuple[str, str],
) -> Spec:
    spec = task.spec(*((source.id(each), name) for each, name in tables))
    return t.cast(
        "Spec",
        {
            **spec,
            "connector": "postgresql",
            "credential": credential,
            "source": {"kind": "DATABASE", "dialect": "postgresql+psycopg", "reach": where},
        },
    )


def result_of(task: Task) -> dict[str, t.Any]:
    return task.aws.sent[-1]


def failure_of(task: Task) -> str:
    outcome = result_of(task)["outcome"]
    assert outcome["kind"] == "ERROR", outcome
    return t.cast("str", outcome["code"])


def current(task: Task, name: str, *columns: str) -> list[tuple[t.Any, ...]]:
    held = task.lake.load_table(("bronze", name)).scan().to_arrow().to_pylist()
    return sorted(tuple(row[column] for column in columns) for row in held)


@dataclass
class Bridge:
    """The Cloudflare side of a bridge the test stands in for: an HTTPS server that answers the
    question, and a `cloudflared` on the PATH that relays to the database."""

    hostname: str
    status: int = 200
    asked: list[dict[str, t.Any]] = field(default_factory=list)
    log: Path = Path()

    def reach(self) -> dict[str, str]:
        return {"kind": "CLOUDFLARE", "hostname": self.hostname}

    def credential(self, source: Source, **change: str) -> dict[str, str]:
        # An address no machine here answers: only the forward can reach the database.
        held = source.credential(
            host="10.255.255.1", bridge_client_id=LOGIN["id"], bridge_client_secret=LOGIN["secret"]
        )
        return {**held, **change}

    def children(self) -> list[dict[str, t.Any]]:
        if not self.log.exists():
            return []
        return [json.loads(line) for line in self.log.read_text().splitlines()]


@pytest.fixture
def bridge(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, task: Task) -> Iterator[Bridge]:
    state = Bridge(f"ponte-{uuid.uuid4()}.conexus.fun", log=tmp_path / "cloudflared.jsonl")

    class Answer(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            state.asked.append({"at": time.time(), "headers": dict(self.headers.items())})
            self.send_response(state.status)
            if 300 <= state.status < 400:
                self.send_header("Location", "https://acesso.invalido/login")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_args: object) -> None:
            return None

    cert, key = certificate(tmp_path)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Answer)
    secure = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    secure.load_cert_chain(cert, key)
    server.socket = secure.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    unverified = ssl.create_default_context()
    unverified.check_hostname = False
    unverified.verify_mode = ssl.CERT_NONE
    monkeypatch.setattr(
        reach,
        "https_connection",
        lambda _hostname: http.client.HTTPSConnection(
            "127.0.0.1", server.server_port, timeout=10, context=unverified
        ),
    )
    program = tmp_path / "cloudflared-bin" / "cloudflared"
    program.parent.mkdir()
    program.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
    program.chmod(0o755)
    at = urllib.parse.urlsplit(OWNER)
    monkeypatch.setenv("PATH", f"{program.parent}:{os.environ['PATH']}")
    monkeypatch.setenv("FAKE_CLOUDFLARED_UPSTREAM", f"{at.hostname}:{at.port}")
    monkeypatch.setenv("FAKE_CLOUDFLARED_LOG", str(state.log))
    yield state
    server.shutdown()


def athena_of(task: Task) -> Updater:
    athena = Athena(boto3.client("athena", region_name=REGION), "conexus-lago", "catalogo")
    return Updater(task.lake, athena, lambda *_args, **_fields: None)


def tap_of(
    source: Source, folder: Path, catalog: dict[str, t.Any] | None = None
) -> TapConexusBanco:
    """The thin tap as the task's settings give it, straight to the test database (no bridge)."""
    at = urllib.parse.urlsplit(OWNER)
    (folder / "secret.json").write_text(json.dumps(source.credential()))
    settings = {
        "dialect": "postgresql+psycopg",
        "host": at.hostname,
        "hostaddr": "127.0.0.1" if at.hostname == "localhost" else at.hostname,
        "port": at.port,
        "sslmode": "prefer",
        "secret_path": str(folder / "secret.json"),
        "result_path": str(folder / "result.json"),
    }
    (folder / "config.json").write_text(json.dumps(settings))
    return TapConexusBanco(config=settings, catalog=catalog)


def messages_of(
    source: Source, folder: Path, asked: Sequence[tuple[str, str]]
) -> list[dict[str, t.Any]]:
    """One round of the thin tap, as the task runs it (its own process), for the asked tables,
    renamed to the lake's names by the task's own `_chosen`."""
    catalog = json.loads(json.dumps(tap_of(source, folder).catalog_dict))
    spec = {
        "source": {
            "kind": "DATABASE",
            "dialect": "postgresql+psycopg",
            "reach": {"kind": "DIRECT"},
        },
        "tables": [{"source": source.id(s), "name": n, "whole": True} for s, n in asked],
    }
    entry._chosen(catalog, t.cast("Spec", spec))
    (folder / "catalog.json").write_text(json.dumps(catalog))
    program = Path(sys.executable).with_name("tap-conexus-banco")
    done = subprocess.run(
        [
            str(program),
            "--config",
            str(folder / "config.json"),
            "--catalog",
            str(folder / "catalog.json"),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]


def stopped_messages(source: Source, folder: Path) -> list[dict[str, t.Any]]:
    """A round of the real tap whose session is ended on the server after a few rows: what it wrote
    before it died, which a correct tap does not close with an `ACTIVATE_VERSION`."""
    tap_of(source, folder)
    catalog = json.loads(json.dumps(tap_of(source, folder).catalog_dict))
    spec = {
        "source": {
            "kind": "DATABASE",
            "dialect": "postgresql+psycopg",
            "reach": {"kind": "DIRECT"},
        },
        "tables": [{"source": source.id("clientes"), "name": "lago_clientes", "whole": True}],
    }
    entry._chosen(catalog, t.cast("Spec", spec))
    (folder / "catalog.json").write_text(json.dumps(catalog))
    program = Path(sys.executable).with_name("tap-conexus-banco")
    command = [str(program), "--config", str(folder / "config.json")]
    round_ = subprocess.Popen(
        [*command, "--catalog", str(folder / "catalog.json")],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    assert round_.stdout is not None
    lines: list[str] = []
    for line in round_.stdout:
        lines.append(line)
        if len(lines) == 300:
            with psycopg.connect(OWNER, autocommit=True) as admin:
                admin.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = %s",
                    (source.user,),
                )
    assert round_.wait() != 0, "the round must have been cut"
    messages = [json.loads(line) for line in lines if line.startswith("{")]
    assert 0 < len([m for m in messages if m["type"] == "RECORD"]) < 25_000
    return messages


def fed(task: Task, messages: list[dict[str, t.Any]], origins: dict[str, str]) -> dict[str, t.Any]:
    return task.feed_lines([json.dumps(m) for m in messages], origins, whole=True)


# Criterion 2, 3, 5, 6: a round of a database table, through the bridge.


def test_a_tabela_do_banco_chega_igual_a_fonte(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    source = make_source(200)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES, PEDIDOS)
    assert task.run(spec) == 0
    assert result_of(task)["outcome"] == {"kind": "COMPLETE"}
    assert current(task, "lago_clientes", "id", "nome") == source.rows("clientes", "id", "nome")
    assert current(task, "lago_pedidos", "cliente", "numero", "valor", "taxa") == [
        (c, n, v, None if x is None else Decimal(x).quantize(Decimal("1.000000000")))
        for c, n, v, x in source.rows("pedidos", "cliente", "numero", "valor", "taxa")
    ]


def test_as_tabelas_de_nome_estranho_nao_derrubam_a_rodada(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    """Two tables no one can mark are never read, and the marked one still arrives."""
    source = make_source(5)
    for statement in (
        'CREATE TABLE prova."Itens Pedido" (id integer PRIMARY KEY)',
        'INSERT INTO prova."Itens Pedido" VALUES (1)',
        'CREATE TABLE prova."nota-fiscal" (id integer PRIMARY KEY)',
        'INSERT INTO prova."nota-fiscal" VALUES (1)',
        f"GRANT SELECT ON ALL TABLES IN SCHEMA prova TO {source.user}",
    ):
        source.query(statement)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    assert result_of(task)["outcome"] == {"kind": "COMPLETE"}
    assert [each["name"] for each in result_of(task)["tables"]] == ["lago_clientes"]
    assert current(task, "lago_clientes", "id") == [(n,) for n in range(1, 6)]


def test_a_linha_apagada_no_banco_sai_na_rodada_seguinte(
    task: Task, tmp_path: Path, make_source: Callable[[int], Source]
) -> None:
    source = make_source(200)
    origins = {"lago_clientes": source.id("clientes")}
    first = messages_of(source, tmp_path, [CLIENTES])
    fed(task, first, origins)
    athena_of(task).update("lago_clientes", key=["id"], mode=FULL, history=False, since=None)
    source.query("DELETE FROM prova.clientes WHERE id = 7")
    time.sleep(0.002)
    second = messages_of(source, tmp_path, [CLIENTES])
    fed(task, second, origins)
    athena_of(task).update("lago_clientes", key=["id"], mode=FULL, history=False, since=None)
    ids = [row[0] for row in current(task, "lago_clientes", "id")]
    assert 7 not in ids
    assert ids == [row[0] for row in source.rows("clientes", "id")]
    versions = [m["version"] for m in (*first, *second) if m["type"] == "ACTIVATE_VERSION"]
    # Milliseconds, and apart even when the rounds fall in one second.
    assert len(versions) == 2 and versions[0] < versions[1] and versions[0] > 10**12


def test_a_rodada_repetida_nao_duplica(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    source = make_source(200)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    assert (
        task.run(database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES))
        == 0
    )
    assert current(task, "lago_clientes", "id") == source.rows("clientes", "id")


def test_o_decimal_guarda_a_escala_do_banco(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    source = make_source(1)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), PEDIDOS)
    assert task.run(spec) == 0
    schema = task.lake.load_table(("raw", "lago_pedidos")).schema()
    assert schema.find_field("valor").field_type == DecimalType(18, 4)
    assert schema.find_field("taxa").field_type == DecimalType(38, 9)
    [pedidos] = result_of(task)["tables"]
    assert pedidos["rounded"] > 0


# Criterion 4: a round stopped in the middle of a table removes nothing from `bronze`.


@pytest.mark.parametrize("together", [False, True], ids=["logo", "junto"])
def test_a_rodada_parada_nao_remove_nada(
    task: Task, tmp_path: Path, make_source: Callable[[int], Source], together: bool
) -> None:
    source = make_source(25_000)
    origins = {"lago_clientes": source.id("clientes")}
    steps: list[int] = []

    class Counted(Updater):
        def _apply(self, table: str, *args: t.Any) -> bool:
            kept = super()._apply(table, *args)
            steps.append(task.lake.load_table(("bronze", table)).scan().to_arrow().num_rows)
            return kept

    def update() -> None:
        athena = Athena(boto3.client("athena", region_name=REGION), "conexus-lago", "catalogo")
        Counted(task.lake, athena, lambda *_a, **_f: None).update(
            "lago_clientes", key=["id"], mode=FULL, history=False, since=None
        )

    fed(task, messages_of(source, tmp_path, [CLIENTES]), origins)
    update()
    stopped = stopped_messages(source, tmp_path)
    fed(task, stopped, origins)
    if not together:
        update()
    fed(task, messages_of(source, tmp_path, [CLIENTES]), origins)
    update()
    assert steps and all(rows >= 25_000 for rows in steps), steps
    assert current(task, "lago_clientes", "id") == source.rows("clientes", "id")


# Criterion 7: the address guard of a connection through the internet.


def refused_round(task: Task, source: Source, host: str) -> str:
    credential = source.credential(host=host)
    spec = database_spec(task, source, {"kind": "DIRECT"}, credential, CLIENTES)
    assert task.run(spec) == 0
    assert not task.lake.table_exists(("bronze", "lago_clientes")) or not current(
        task, "lago_clientes", "id"
    )
    return failure_of(task)


@pytest.mark.parametrize(
    "host", ["127.0.0.1", "169.254.169.254", "10.0.0.5", "224.0.0.1", "239.1.1.1"]
)
def test_o_endereco_privado_e_recusado_na_tarefa(
    task: Task, make_source: Callable[[int], Source], host: str
) -> None:
    assert refused_round(task, make_source(1), host) == "COPY_SOURCE_ADDRESS_REFUSED"


def test_o_ipv6_e_recusado_na_tarefa(task: Task, make_source: Callable[[int], Source]) -> None:
    source = make_source(1)
    for host in ("::1", "2001:db8::1"):
        assert refused_round(task, source, host) == "COPY_SOURCE_ADDRESS_REFUSED"
    only_v6 = [(socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("2001:db8::1", 5432, 0, 0))]
    with pytest.raises(reach.Refused) as refused:
        reach.open_reach(
            {"kind": "DIRECT"},
            source.credential(host="so-ipv6.example.com"),
            Path(),
            resolve=lambda *_args, **_kwargs: only_v6,
        )
    assert refused.value.code == "COPY_SOURCE_ADDRESS_REFUSED"


def test_a_tarefa_conecta_no_ip_conferido(tmp_path: Path) -> None:
    answers = iter([[PUBLIC], ["127.0.0.1"], ["127.0.0.1"]])

    def resolver(host: str, port: int, **_asked: object) -> list[tuple[t.Any, ...]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in next(answers)]

    where = reach.open_reach(
        {"kind": "DIRECT"},
        {
            "host": "banco.example.com",
            "port": "5432",
            "database": "d",
            "user": "u",
            "password": "p",
        },
        tmp_path,
        resolve=resolver,
    )
    assert (where.host, where.hostaddr, where.port) == ("banco.example.com", PUBLIC, 5432)
    assert where.sslmode == "require"
    assert next(answers) == ["127.0.0.1"]


def test_o_tap_conecta_no_ip_conferido_e_nao_no_nome(
    task: Task, loopback_reach: Postgres, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A name that no one resolves still reaches the database: the tap is given the address the
    task checked, so libpq never asks the name again."""
    on = loopback_reach
    asked: list[str] = []

    def resolver(host: str, port: int, **_asked: object) -> list[tuple[t.Any, ...]]:
        asked.append(host)
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port))]

    monkeypatch.setattr(
        entry,
        "open_reach",
        lambda where, credential, folder: reach.open_reach(
            where, credential, folder, resolve=resolver
        ),
    )
    credential = {
        "host": "banco.nao-resolve.invalid",
        "port": "5432",
        "database": on.database,
        "user": on.user,
        "password": on.password,
    }
    source = Source("prova", on.user, on.password)
    spec = database_spec(task, source, {"kind": "DIRECT"}, credential, CLIENTES)
    assert task.run(spec) == 0
    assert result_of(task)["outcome"] == {"kind": "COMPLETE"}
    assert asked == ["banco.nao-resolve.invalid"]
    assert current(task, "lago_clientes", "id") == [(n,) for n in range(1, 31)]


# Criterion 8: the tap only reads, in its discovery and in its streams.


def test_a_conexao_do_tap_e_so_leitura(
    tmp_path: Path, make_source: Callable[[int], Source]
) -> None:
    source = make_source(3)
    source.query(f"GRANT INSERT ON prova.avulsa TO {source.user}")
    tap = tap_of(source, tmp_path)
    stream = next(iter(tap.streams.values()))
    for connector in (tap.tap_connector, t.cast("SQLStream", stream).connector):
        with (
            pytest.raises(sa.exc.DBAPIError, match="read-only"),
            connector._engine.connect() as db,
        ):
            db.execute(sa.text("INSERT INTO prova.avulsa VALUES ('x')"))


def _hang_up(listener: socket.socket) -> bool:
    listener.accept()[0].close()
    return True


# Criterion 9: nothing of the login in what the task prints, in a round, refused, or bridged.


def test_o_login_nao_aparece_na_saida(
    task: Task,
    bridge: Bridge,
    make_source: Callable[[int], Source],
    capfd: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = make_source(20)
    wrong = source.credential(password="outra-" + source.password)
    sent: list[str] = []
    for credential, status in (
        (bridge.credential(source), 200),
        (bridge.credential(source, password=wrong["password"]), 200),
        (bridge.credential(source), 403),
    ):
        bridge.status = status
        spec = database_spec(task, source, bridge.reach(), credential, CLIENTES)
        assert task.run(spec) == 0
        sent.append(json.dumps(result_of(task)))
    seen = "".join(capfd.readouterr()) + "".join(sent)
    for child in bridge.children():
        seen += child["stderr"]
        assert child["argv"][-2:] == ["--loglevel", "info"]
    secrets = [source.user, source.password, *LOGIN.values(), "10.255.255.1"]
    assert [each for each in secrets if each in seen] == []


# Criterion 10: each refusal has its own code.


def direct_round(task: Task, source: Source, loopback: Postgres, **change: str) -> str:
    credential = {
        "host": loopback.host,
        "port": "5432",
        "database": loopback.database,
        "user": loopback.user,
        "password": loopback.password,
        **change,
    }
    spec = database_spec(
        task, source, {"kind": "DIRECT"}, credential, ("clientes", "lago_clientes")
    )
    assert task.run(spec) == 0
    return failure_of(task)


def test_cada_recusa_do_banco_tem_o_seu_codigo(
    task: Task,
    loopback_reach: Postgres,
    monkeypatch: pytest.MonkeyPatch,
    postgres_without_tls: Callable[[], None],
) -> None:
    on = loopback_reach
    other = Source("prova", on.user, on.password)
    assert direct_round(task, other, on, password="errada") == "COPY_SOURCE_LOGIN_REFUSED"
    assert direct_round(task, other, on, database="nao_existe") == "COPY_SOURCE_REFUSED"
    with psycopg.connect(on.url(), sslmode="require", autocommit=True) as db:
        db.execute("CREATE ROLE sem_leitura LOGIN PASSWORD 'sem-leitura'")
    assert (
        direct_round(task, other, on, user="sem_leitura", password="sem-leitura")
        == "COPY_SOURCE_NOTHING_READABLE"
    )
    monkeypatch.setattr(reach, "DIRECT_PORT", free_port())
    assert direct_round(task, other, on) == "COPY_SOURCE_UNREACHABLE"
    with socket.socket() as silent:
        silent.bind(("127.0.0.1", 0))
        silent.listen()
        monkeypatch.setattr(reach, "DIRECT_PORT", silent.getsockname()[1])
        started = time.monotonic()
        assert direct_round(task, other, on) == "COPY_SOURCE_UNREACHABLE"
        assert time.monotonic() - started >= 5, "a database that never answers ends by the timeout"
    monkeypatch.setattr(reach, "DIRECT_PORT", on.port)
    postgres_without_tls()
    assert direct_round(task, other, on) == "COPY_SOURCE_TLS_REFUSED"


@pytest.mark.parametrize("status", [401, 403, 301, 302, 307])
def test_cada_recusa_da_ponte_tem_o_seu_codigo(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source], status: int
) -> None:
    source = make_source(1)
    bridge.status = status
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    assert failure_of(task) == "COPY_SOURCE_BRIDGE_REFUSED"
    assert len(bridge.asked) == 1
    assert bridge.children() == []


def test_a_ponte_desligada_e_o_banco_que_fecha(
    task: Task,
    bridge: Bridge,
    make_source: Callable[[int], Source],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = make_source(1)
    bridge.status = 530
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    assert failure_of(task) == "COPY_SOURCE_BRIDGE_OFFLINE"
    assert bridge.children() == []
    bridge.status = 200
    with socket.socket() as closing:
        closing.bind(("127.0.0.1", 0))
        closing.listen()
        threading.Thread(target=lambda: [_hang_up(closing) for _ in range(40)], daemon=True).start()
        monkeypatch.setenv("FAKE_CLOUDFLARED_UPSTREAM", f"127.0.0.1:{closing.getsockname()[1]}")
        assert (
            task.run(
                database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
            )
            == 0
        )
    assert failure_of(task) == "COPY_SOURCE_UNREACHABLE"


# Criterion 12: the contract of a database spec.


def test_o_spec_fora_do_contrato_e_recusado(
    task: Task, make_source: Callable[[int], Source]
) -> None:
    """The generated schema refuses on its own: the task keeps no second copy of its rules."""
    source = make_source(1)
    hostname = f"ponte-{uuid.uuid4()}.conexus.fun"
    bridged = source.credential(bridge_client_id="i", bridge_client_secret="s")

    def refused(
        where: dict[str, t.Any],
        credential: dict[str, str],
        dialect: str = "postgresql+psycopg",
        **change: t.Any,
    ) -> bool:
        spec = database_spec(task, source, where, credential, CLIENTES)
        spec["source"] = {"kind": "DATABASE", "dialect": dialect, "reach": where}  # type: ignore[typeddict-item]
        text = json.dumps({**spec, **change})
        by_schema = not SPEC_SCHEMA.is_valid(json.loads(text))
        try:
            parse_spec(text)
        except SpecInvalid:
            assert by_schema
            return True
        assert not by_schema
        return False

    assert not refused({"kind": "DIRECT"}, source.credential())
    assert not refused({"kind": "CLOUDFLARE", "hostname": hostname}, bridged)
    assert not refused({"kind": "DIRECT"}, source.credential(), tables=[], discover=True)
    assert not refused({"kind": "CLOUDFLARE", "hostname": hostname}, {**bridged, "port": "65535"})
    assert refused({"kind": "DIRECT"}, source.credential(), dialect="mysql")
    assert refused({"kind": "TUNNEL"}, source.credential())
    assert refused({"kind": "DIRECT"}, source.credential(port="1433"))
    assert refused({"kind": "DIRECT"}, source.credential(port="70000"))
    assert refused({"kind": "DIRECT"}, bridged)
    assert refused({"kind": "CLOUDFLARE"}, bridged)
    assert refused({"kind": "CLOUDFLARE", "hostname": "ponte-x.conexus.fun"}, bridged)
    assert refused({"kind": "CLOUDFLARE", "hostname": hostname}, source.credential())
    assert refused({"kind": "CLOUDFLARE", "hostname": hostname}, {**bridged, "port": "0"})
    assert refused({"kind": "CLOUDFLARE", "hostname": hostname}, {**bridged, "port": "65536"})
    assert refused({"kind": "CLOUDFLARE", "hostname": hostname}, {**bridged, "extra": "x"})
    assert refused({"kind": "DIRECT"}, source.credential(user=""))
    # Only a `ponte-` name is a bridge: the company's own hostnames are not.
    for other in (f"{uuid.uuid4()}.conexus.fun", f"hub-{uuid.uuid4()}.conexus.fun"):
        assert refused({"kind": "CLOUDFLARE", "hostname": other}, bridged)
    assert refused({"kind": "DIRECT"}, source.credential(), tables=[])
    assert refused({"kind": "DIRECT"}, source.credential(), tables=[], discover=False)


# Criterion 30: the round passes through the bridge.


def test_a_rodada_passa_pela_ponte(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    source = make_source(20)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    assert result_of(task)["outcome"] == {"kind": "COMPLETE"}
    [copied] = result_of(task)["tables"]
    assert {"name": "id", "type": "bigint"} in copied["columns"]
    assert not [each for each in copied["columns"] if each["name"].startswith("_")]
    [asked] = bridge.asked
    assert asked["headers"]["CF-Access-Client-Id"] == LOGIN["id"]
    assert asked["headers"]["CF-Access-Client-Secret"] == LOGIN["secret"]
    [child] = bridge.children()
    argv = child["argv"]
    assert argv[:2] == ["access", "tcp"]
    assert argv[argv.index("--hostname") + 1] == bridge.hostname
    assert argv[argv.index("--url") + 1].startswith("127.0.0.1:")
    assert not [value for value in LOGIN.values() if any(value in each for each in argv)]
    assert child["env"] == {
        "TUNNEL_SERVICE_TOKEN_ID": LOGIN["id"],
        "TUNNEL_SERVICE_TOKEN_SECRET": LOGIN["secret"],
    }
    assert asked["at"] < child["started"]
    assert child["connections"] > 0
    assert not _alive(child["pid"])


def _alive(pid: int) -> bool:
    for _ in range(40):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        time.sleep(0.05)
    return True


# Criterion 31: a drop in the middle of a table through the bridge.


def test_a_queda_da_ponte_nao_remove_nada(
    task: Task,
    bridge: Bridge,
    make_source: Callable[[int], Source],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = make_source(25_000)
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(spec) == 0
    source.query("DELETE FROM prova.clientes WHERE id > 20000")
    monkeypatch.setenv("FAKE_CLOUDFLARED_CUT", f"FROM prova.clientes:{CUT_AFTER}")
    before = len(task.athena.statements)
    again = database_spec(task, source, bridge.reach(), bridge.credential(source), CLIENTES)
    assert task.run(again) == 0
    assert failure_of(task) == "COPY_SOURCE_CONNECTION_DROPPED"
    assert result_of(task)["outcome"]["table"] == "lago_clientes"
    assert not [s for s in task.athena.statements[before:] if s.startswith('DELETE FROM "bronze"')]
    assert len(current(task, "lago_clientes", "id")) == 25_000
    assert not _alive(bridge.children()[-1]["pid"])


def test_a_sessao_do_tap_se_solta_sozinha(
    tmp_path: Path, make_source: Callable[[int], Source]
) -> None:
    tap = tap_of(make_source(1), tmp_path)
    with tap.tap_connector._engine.connect() as db:
        assert db.execute(sa.text("SHOW idle_in_transaction_session_timeout")).scalar() == "5min"


# Criterion 39: a table with no key is replaced whole by a round that ended.


def test_a_tabela_sem_chave_e_trocada_inteira(task: Task) -> None:
    lines = (RECORDINGS / "boa.singer.jsonl").read_text().splitlines()[1:]
    avulsa = [m for m in map(json.loads, lines) if m.get("stream") == "lago_avulsa"]
    state = {"type": "STATE", "value": {"bookmarks": {"lago_avulsa": {}}}}
    origins = {"lago_avulsa": "avulsa"}

    def round_of(*notes: str, ended: bool = True) -> list[dict[str, t.Any]]:
        version = int(time.time() * 1000)
        records = [{**avulsa[1], "record": {"nota": note}, "version": version} for note in notes]
        end = [{**avulsa[4], "version": version}] if ended else []
        return [avulsa[0], *records, *end, state]

    def apply(messages: list[dict[str, t.Any]]) -> list[str]:
        fed(task, messages, origins)
        athena_of(task).update("lago_avulsa", key=[], mode=FULL, history=False, since=None)
        return [note for (note,) in current(task, "lago_avulsa", "nota")]

    assert apply(round_of("primeira", "segunda", "segunda")) == ["primeira", "segunda", "segunda"]
    assert apply(round_of("terceira", "quarta")) == ["quarta", "terceira"]
    assert apply(round_of("quinta", "sexta", "setima", ended=False)) == ["quarta", "terceira"]
    assert apply(round_of("terceira", "quarta")) == ["quarta", "terceira"]


# Criterion 40: a direct connection requires TLS.


def test_a_conexao_direta_exige_tls(
    task: Task,
    loopback_reach: Postgres,
    postgres_without_tls: Callable[[], None],
) -> None:
    on = loopback_reach
    credential = {
        "host": on.host,
        "port": "5432",
        "database": on.database,
        "user": on.user,
        "password": on.password,
    }
    source = Source("prova", on.user, on.password)
    spec = database_spec(task, source, {"kind": "DIRECT"}, credential, CLIENTES)
    assert task.run(spec) == 0
    assert result_of(task)["outcome"] == {"kind": "COMPLETE"}
    held = current(task, "lago_clientes", "id", "nome")
    assert held == [(n, f"Cliente {n}") for n in range(1, 31)]
    postgres_without_tls()
    assert task.run(database_spec(task, source, {"kind": "DIRECT"}, credential, CLIENTES)) == 0
    assert failure_of(task) == "COPY_SOURCE_TLS_REFUSED"
    assert current(task, "lago_clientes", "id", "nome") == held


# Discovery: the tables the user can read, with their keys.


def test_a_descoberta_lista_as_tabelas(
    task: Task, bridge: Bridge, make_source: Callable[[int], Source]
) -> None:
    source = make_source(3)
    source.query('CREATE TABLE prova."Itens Pedido" (nota text)')
    source.query(f'GRANT SELECT ON prova."Itens Pedido" TO {source.user}')
    spec = database_spec(task, source, bridge.reach(), bridge.credential(source))
    spec = t.cast("Spec", {**spec, "discover": True})
    assert task.run(spec) == 0
    result = result_of(task)
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["tables"] == []

    def found(table: str, key: list[str], named: bool = True) -> dict[str, object]:
        listed = source.id(table) if named else None
        return {"schema": source.schema, "table": table, "source": listed, "key": key}

    assert sorted(result["discovered"], key=lambda each: each["table"]) == [
        found("Itens Pedido", [], named=False),
        found("avulsa", []),
        found("clientes", ["id"]),
        found("pedidos", ["cliente", "numero"]),
    ]
