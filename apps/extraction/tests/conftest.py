from __future__ import annotations

import itertools
import json
import os
import re
import shutil
import signal
import socket
import stat
import subprocess
import sys
import threading
import time
import typing as t
import urllib.parse
import urllib.request
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psycopg
import pytest
from psycopg import sql
from pyiceberg.catalog import Catalog, load_catalog

from conexus_extraction import entry
from conexus_extraction.contract import Lake, Spec
from tests.athena_double import AthenaDouble, recorded_answer

REPO = Path(__file__).parents[3]
RECORDINGS = REPO / "apps/server/src/testing/recordings/aws"
TAP_DOUBLE = REPO / "apps/extraction/tap/src/test-double.ts"
REGION = "us-east-2"
COMPANY = "Aa0Bb1Cc2Dd3Ee4Ff5Gg6Hh7Ii8Jj9Kk"
FIXTURES = Path(__file__).parent / "fixtures"
STATE = f"conexus-estado-111122223333-{REGION}"
# The schema `ensureApp` gives an app's published data (U2).
SCHEMA = "dados_p1"
ORDERS = itertools.count(1_000, 1_000)
RENAME = re.compile(r"tables/arn:aws:s3tables:[^/]+/[^/]+/([a-z]+)/([0-9a-z_]+)/rename")


def recording(name: str) -> dict[str, t.Any]:
    return t.cast("dict[str, t.Any]", json.loads((RECORDINGS / f"{name}.json").read_text()))


def docker_stats(number: int) -> dict[str, t.Any]:
    """A body of Docker's `GET /containers/<id>/stats?stream=false`, recorded from a container run
    with `--cpus 1 --memory 2g` (ids replaced); the task's `/task/stats` repeats it by container."""
    return t.cast(
        "dict[str, t.Any]", json.loads((FIXTURES / f"docker-stats-{number}.json").read_text())
    )


def fargate(vcpu: int) -> tuple[dict[str, t.Any], list[dict[str, t.Any]]]:
    """The recorded `/task` and `/task/stats` bodies of a Fargate task of this size (cgroup v1)."""
    recorded = json.loads((FIXTURES / "fargate-metadata.json").read_text())
    reads = next(task["reads"] for task in recorded["tasks"] if task["vcpu"] == vcpu)
    task = next(read["body"] for read in reads if read["path"] == "/task")
    return task, [read["body"] for read in reads if read["path"] == "/task/stats"]


def docker_task(body: dict[str, t.Any]) -> dict[str, t.Any]:
    """Docker has no `/task`: the limits are those the recorded container ran with."""
    return {"Limits": {"CPU": 1, "Memory": body["memory_stats"]["limit"] // (1024 * 1024)}}


@dataclass
class Metadata:
    """The task's metadata endpoint, v4: `/task` and `/task/stats` as the task reads them."""

    url: str
    task: object = None
    stats: list[object] = field(default_factory=list)
    status: int = 200
    delay: float = 0.0
    asked: list[str] = field(default_factory=list)
    advancing: dict[str, t.Any] | None = None

    def serve(self, task: object, *stats: object) -> None:
        """Each `/task/stats` answer is the next body, the last one again after them."""
        self.task, self.stats = task, list(stats)

    def serve_docker(self, *stats: dict[str, t.Any]) -> None:
        self.serve(docker_task(stats[0]), *({body["id"]: body} for body in stats))

    def advance(self, body: dict[str, t.Any]) -> None:
        """A recorded container body whose `read` and CPU time move on 10 s at each answer."""
        self.task, self.advancing = docker_task(body), body

    def _advanced(self, count: int) -> object:
        assert self.advancing is not None
        body = json.loads(json.dumps(self.advancing))
        step = 10 * (count - 1)
        moment = datetime.fromisoformat(body["read"]) + timedelta(seconds=step)
        body["read"] = moment.isoformat()
        body["cpu_stats"]["cpu_usage"]["total_usage"] += step * 10**9
        return {body["id"]: body}


def _serve(server: ThreadingHTTPServer) -> None:
    # `shutdown()` waits for the next poll, and the default of 0.5 s is paid at every teardown.
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()


@pytest.fixture
def metadata(monkeypatch: pytest.MonkeyPatch) -> Iterator[Metadata]:
    state = Metadata(url="")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            state.asked.append(self.path)
            time.sleep(state.delay)
            if self.path == "/task":
                body: object = state.task
            else:
                served = len([path for path in state.asked if path == "/task/stats"])
                if state.advancing is not None:
                    body = state._advanced(served)
                else:
                    body = state.stats[min(served, len(state.stats)) - 1] if state.stats else None
            self.send_response(state.status)
            self.end_headers()
            self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())

        def log_message(self, *_: object) -> None:
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    _serve(server)
    state.url = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("ECS_CONTAINER_METADATA_URI_V4", state.url)
    yield state
    server.shutdown()


@dataclass
class Aws:
    parameters: dict[str, str] = field(default_factory=dict)
    sent: list[dict[str, t.Any]] = field(default_factory=list)
    gets: int = 0
    refuse_after_gets: int | None = None
    refusal: str = "get-parameter-apagado"
    athena: AthenaDouble | None = None
    objects: dict[str, str] = field(default_factory=dict)
    refuse_results: bool = False
    progress: list[str] = field(default_factory=list)
    refuse_progress: int = 0
    hang_progress: threading.Event | None = None

    def put(self, path: str, text: str) -> tuple[dict[str, t.Any], str]:
        if path.endswith("-progress.json"):
            return self._put_progress(path, text)
        if self.refuse_results and "/runs/" in path:
            # No refused PutObject is recorded: S3's measured error envelope stands in (T29).
            refused = recording("get-object-ausente")
            return refused, refused["body"]
        self.objects[path] = text
        if "/runs/" in path:
            self.sent.append(json.loads(text))
        return recording("put-object"), ""

    def _put_progress(self, path: str, text: str) -> tuple[dict[str, t.Any], str]:
        if self.hang_progress is not None:
            self.progress.append(text)
            self.hang_progress.wait(timeout=60)
        if self.refuse_progress:
            self.refuse_progress -= 1
            # As above: S3's measured error envelope stands in (T29).
            refused = recording("get-object-ausente")
            return refused, refused["body"]
        self.objects[path] = text
        if self.hang_progress is None:
            self.progress.append(text)
        return recording("put-object"), ""

    def object(self, path: str) -> tuple[dict[str, t.Any], str]:
        found = self.objects.get(path)
        if found is None:
            absent = recording("get-object-ausente")
            return absent, absent["body"]
        return recording("get-object"), found

    def answer(self, target: str, request: dict[str, t.Any]) -> tuple[dict[str, t.Any], str]:
        if target.startswith("AmazonAthena."):
            assert self.athena is not None
            return self.athena.answer(target, request)
        if target.startswith("AWSGlue."):
            assert self.athena is not None
            return self.athena.glue(target, request)
        if target == "AmazonSSM.GetParameter":
            self.gets += 1
            if self.refuse_after_gets is not None and self.gets > self.refuse_after_gets:
                refused = recording(self.refusal)
                return refused, refused["body"]
            value = self.parameters.get(request["Name"])
            if value is None:
                gone = recording("get-parameter-apagado")
                return gone, gone["body"]
            found = recording("get-parameter")
            body = json.loads(found["body"])
            body["Parameter"].update(Name=request["Name"], Value=value)
            return found, json.dumps(body)
        raise AssertionError(f"no recorded answer for {target}")


@pytest.fixture
def aws(monkeypatch: pytest.MonkeyPatch) -> Iterator[Aws]:
    state = Aws()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            at = urllib.parse.urlsplit(self.path)
            path = urllib.parse.unquote(at.path).lstrip("/")
            if path == "get-table":
                asked = urllib.parse.parse_qs(at.query)
                assert state.athena is not None
                self._send(*state.athena.get_table(asked["namespace"][0], asked["name"][0]))
                return
            self._send(*state.object(path))

        def do_PUT(self) -> None:
            path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path).lstrip("/")
            body = self.rfile.read(int(self.headers["Content-Length"])).decode()
            renamed = RENAME.fullmatch(path)
            if renamed is not None:
                assert state.athena is not None
                space, name = renamed.groups()
                asked = json.loads(body)
                self._send(
                    *state.athena.rename_table(
                        space, name, asked["newName"], asked.get("versionToken")
                    )
                )
                return
            self._send(*state.put(path, body))

        def do_POST(self) -> None:
            sent = self.rfile.read(int(self.headers["Content-Length"]))
            target = self.headers["X-Amz-Target"]
            if target is None:
                assert urllib.parse.parse_qs(sent.decode())["Action"] == ["GetCallerIdentity"]
                caller = recorded_answer("treat-first-build", "GetCallerIdentity")
                self._send(caller, caller["body"])
            else:
                self._send(*state.answer(target, json.loads(sent)))

        def _send(self, recorded: dict[str, t.Any], body: str) -> None:
            self.send_response(recorded["status"])
            self.send_header("Content-Type", recorded["contentType"])
            if "errorType" in recorded:
                self.send_header("x-amzn-ErrorType", recorded["errorType"])
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *_: object) -> None:
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    _serve(server)
    origin = f"http://127.0.0.1:{server.server_address[1]}"
    for name, value in {
        "AWS_ENDPOINT_URL_SSM": origin,
        "AWS_ENDPOINT_URL_ATHENA": origin,
        "AWS_ENDPOINT_URL_GLUE": origin,
        "AWS_ENDPOINT_URL_STS": origin,
        "AWS_ENDPOINT_URL_S3": origin,
        "AWS_ENDPOINT_URL_S3TABLES": origin,
        "AWS_ACCESS_KEY_ID": "AKIAINVENTED00000001",
        "AWS_SECRET_ACCESS_KEY": "invented",
        "AWS_REGION": REGION,
    }.items():
        monkeypatch.setenv(name, value)
    yield state
    server.shutdown()


@dataclass(frozen=True)
class Double:
    origin: str
    credential: dict[str, str]


@pytest.fixture
def double() -> Iterator[Double]:
    served = subprocess.Popen(
        ["node", str(TAP_DOUBLE), "serve"], stdout=subprocess.PIPE, text=True, cwd=REPO
    )
    assert served.stdout is not None
    line = json.loads(served.stdout.readline())
    yield Double(origin=line["origin"], credential=line["credential"])
    served.send_signal(signal.SIGTERM)
    served.wait(timeout=10)


def _program(path: Path, text: str) -> None:
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)


@dataclass(frozen=True)
class Task:
    aws: Aws
    double: Double
    dumps: Path
    plugins: Path
    lake: Catalog
    catalog: dict[str, str]
    athena: AthenaDouble
    state: Path

    def spec(
        self,
        *tables: tuple[str, str],
        start_date: str | None = None,
        whole: bool = True,
        connection: str | None = None,
    ) -> Spec:
        run = str(uuid.uuid4())
        return {
            "version": 1,
            "runId": run,
            "attempt": 1,
            "order": next(ORDERS),
            "companyId": COMPANY,
            "connector": "sankhya",
            "connectionId": connection or str(uuid.uuid4()),
            "account": None,
            "startDate": start_date,
            "credential": self.double.credential,
            "tables": [{"source": s, "name": n, "whole": whole} for s, n in tables],
            "lake": {
                "bucketArn": f"arn:aws:s3tables:{REGION}:111122223333:bucket/x",
                "region": REGION,
            },
            "resultObject": f"s3://{STATE}/{COMPANY}/runs/{run}.json",
            "publish": None,
        }

    def run(self, spec: Spec) -> int:
        parameter = f"/conexus/copia/{COMPANY}/{spec['runId']}"
        self.aws.parameters[parameter] = json.dumps(spec)
        os.environ["CONEXUS_RUN_PARAMETER"] = parameter
        return entry.run(os.environ, self.catalog_of)

    def catalog_of(self, lake: Lake) -> dict[str, str]:
        return self.catalog

    def source(self, spec: Spec) -> dict[str, list[dict[str, t.Any]]]:
        work = self.dumps / "source"
        work.mkdir(exist_ok=True)
        config = work / "config.json"
        secret = work / "secret.json"
        secret.write_text(json.dumps(self.double.credential))
        config.write_text(
            json.dumps(
                {
                    "connector": "sankhya",
                    "secret_path": str(secret),
                    "result_path": str(work / "result.json"),
                    "tables": spec["tables"],
                }
            )
        )
        tap = ["node", str(TAP_DOUBLE), "--origin", self.double.origin, "--config", str(config)]
        found = json.loads(subprocess.check_output([*tap, "--discover"], cwd=REPO))
        asked = {table["source"] for table in spec["tables"]}
        for stream in found["streams"]:
            for entry_ in stream["metadata"]:
                if entry_["breadcrumb"] == []:
                    entry_["metadata"]["selected"] = stream["table_name"] in asked
        catalog = work / "catalog.json"
        catalog.write_text(json.dumps(found))
        lines = subprocess.check_output([*tap, "--catalog", str(catalog)], cwd=REPO, text=True)
        rows: dict[str, list[dict[str, t.Any]]] = {}
        for line in lines.splitlines():
            message = json.loads(line, parse_float=Decimal)
            if message["type"] == "RECORD":
                rows.setdefault(message["stream"], []).append(message["record"])
        return rows

    def target_config(self, origins: dict[str, str], **extra: object) -> tuple[Path, Path]:
        """An open round's parameter and the files of a target run outside Meltano; `whole` says
        the round reads its tables whole."""
        whole = bool(extra.pop("whole", False))
        parameter = f"/conexus/copia/{COMPANY}/{uuid.uuid4()}"
        self.aws.parameters[parameter] = "{}"
        report = self.dumps / "report.json"
        config = self.dumps / "target.json"
        tables = {
            s: {"origin": o, "label": o, "meanings": {}, "whole": whole} for s, o in origins.items()
        }
        config.write_text(
            json.dumps(
                {
                    "catalog": json.dumps(self.catalog),
                    "tables": tables,
                    "run_parameter": parameter,
                    "order": next(ORDERS),
                    "region": REGION,
                    "report_path": str(report),
                    "add_record_metadata": True,
                    **extra,
                }
            )
        )
        report.unlink(missing_ok=True)
        return config, report

    def feed(
        self, name: str, origins: dict[str, str], *, batch_size_rows: int | None = None
    ) -> dict[str, t.Any]:
        lines = (Path(__file__).parent / "recordings" / name).read_text().splitlines()[1:]
        return self.feed_lines(lines, origins, batch_size_rows=batch_size_rows)

    def feed_lines(
        self,
        lines: list[str],
        origins: dict[str, str],
        *,
        batch_size_rows: int | None = None,
        whole: bool = False,
    ) -> dict[str, t.Any]:
        size = {} if batch_size_rows is None else {"batch_size_rows": batch_size_rows}
        config, report = self.target_config(origins, whole=whole, **size)
        target = Path(sys.executable).with_name("target-conexus")
        subprocess.run(
            [str(target), "--config", str(config)], input="\n".join(lines), text=True, check=False
        )
        # A round with no row writes no report.
        if not report.exists():
            return {"tables": {}, "failed": None}
        return t.cast("dict[str, t.Any]", json.loads(report.read_text()))

    def change(self, path: str, body: dict[str, t.Any] | None = None) -> dict[str, t.Any]:
        request = urllib.request.Request(
            f"{self.double.origin}/__teste/{path}",
            data=None if body is None else json.dumps(body).encode(),
            method="POST",
        )
        return t.cast("dict[str, t.Any]", json.loads(urllib.request.urlopen(request).read()))

    def seen(self, name: str) -> str:
        return (self.dumps / name).read_text()


@pytest.fixture
def task(aws: Aws, double: Double, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Task:
    dumps = tmp_path / "dumps"
    plugins = tmp_path / "bin"
    dumps.mkdir()
    plugins.mkdir()
    target = Path(sys.executable).with_name("target-conexus")
    _program(
        plugins / "tap-conexus",
        "\n".join(
            [
                "#!/bin/sh",
                f'env >> "{dumps}/tap.env"',
                f'{{ tr -d "\\n" < "$2"; echo; }} >> "{dumps}/tap.config"',
                f'stat -c %a "$TAP_CONEXUS_SECRET_PATH" >> "{dumps}/secret.mode"',
                f'node "{TAP_DOUBLE}" --origin "{double.origin}" "$@"',
                "code=$?",
                f'cp "$TAP_CONEXUS_RESULT_PATH" "{dumps}/tap.result" 2>/dev/null',
                "exit $code",
            ]
        ),
    )
    _program(
        plugins / "target-conexus",
        f'#!/bin/sh\nenv >> "{dumps}/target.env"\ncp "$2" "{dumps}/target.config"\n'
        f'exec "{target}" "$@"\n',
    )
    monkeypatch.setenv("PATH", f"{plugins}:{os.environ['PATH']}")
    catalog = {
        "client.region": REGION,
        "type": "sql",
        "uri": f"sqlite:///{tmp_path}/catalog.db",
        "warehouse": f"file://{tmp_path}/warehouse",
    }
    lake = load_catalog("lake", **catalog)
    for namespace in ("raw", "bronze"):
        lake.create_namespace(namespace)
    aws.athena = AthenaDouble(lake)
    state = tmp_path / "state"
    monkeypatch.setenv("CONEXUS_STATE_URI", f"file://{state}")
    return Task(
        aws=aws,
        double=double,
        dumps=dumps,
        plugins=plugins,
        lake=lake,
        catalog=catalog,
        athena=aws.athena,
        state=state,
    )


@dataclass(frozen=True)
class Company:
    """A company's database as `ensureApp` leaves it (U2): the schema, the publisher, the reader."""

    owner: str
    publisher: str
    reader: str

    def rows(self, query: str, url: str | None = None) -> list[tuple[t.Any, ...]]:
        with psycopg.connect(url or self.reader) as connection:
            return connection.execute(query).fetchall()


def _as(url: str, login: str, password: str, database: str) -> str:
    """The address as the Hub writes it in the round's parameter: a URL."""
    at = urllib.parse.urlsplit(url)
    return f"postgresql://{login}:{password}@{at.hostname}:{at.port}/{database}"


@pytest.fixture
def company() -> Iterator[Company]:
    owner_url = os.environ["CONEXUS_TEST_DATABASE_URL"]
    suffix = uuid.uuid4().hex[:12]
    database, publisher, reader = (f"{kind}_{suffix}" for kind in ("pub", "publica", "le"))
    with psycopg.connect(owner_url, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
        for login in (publisher, reader):
            admin.execute(
                sql.SQL("CREATE ROLE {} LOGIN PASSWORD 'segredo'").format(sql.Identifier(login))
            )
    owner = psycopg.conninfo.make_conninfo(owner_url, dbname=database)
    with psycopg.connect(owner, autocommit=True) as connection:
        for statement in (
            "GRANT {publisher} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE",
            "REVOKE TEMPORARY ON DATABASE {database} FROM PUBLIC",
            "GRANT TEMPORARY ON DATABASE {database} TO {publisher}",
            "CREATE SCHEMA {schema}",
            "GRANT USAGE, CREATE ON SCHEMA {schema} TO {publisher}",
            "GRANT USAGE ON SCHEMA {schema} TO {reader}",
            "SET ROLE {publisher}",
            "ALTER DEFAULT PRIVILEGES IN SCHEMA {schema} GRANT SELECT ON TABLES TO {reader}",
            "RESET ROLE",
        ):
            connection.execute(
                sql.SQL(statement).format(
                    publisher=sql.Identifier(publisher),
                    reader=sql.Identifier(reader),
                    database=sql.Identifier(database),
                    schema=sql.Identifier(SCHEMA),
                )
            )
    yield Company(
        owner=owner,
        publisher=_as(owner_url, publisher, "segredo", database),
        reader=_as(owner_url, reader, "segredo", database),
    )
    with psycopg.connect(owner_url, autocommit=True) as admin:
        # Without FORCE: DROP DATABASE ends an autovacuum worker by itself, and FORCE refuses
        # with 42501 because the owner holds no privileges of that worker.
        admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(database)))
        for login in (publisher, reader):
            admin.execute(sql.SQL("DROP ROLE {}").format(sql.Identifier(login)))


@dataclass(frozen=True)
class Postgres:
    """A synthetic PostgreSQL the test started, as a company's database that wants TLS."""

    host: str
    port: int
    database: str
    user: str
    password: str
    folder: Path
    bin: Path

    def url(self) -> str:
        return f"postgresql://{self.user}:{self.password}@{self.host}:{self.port}/{self.database}"

    def ctl(self, *args: str) -> None:
        subprocess.run(
            [str(self.bin / "pg_ctl"), "-D", str(self.folder / "data"), *args], check=True
        )


def _postgres_bin() -> Path:
    found = sorted(Path("/usr/lib/postgresql").glob("*/bin"), reverse=True)
    if found:
        return found[0]
    on_path = shutil.which("initdb")
    if on_path is None:
        pytest.fail(
            "PostgreSQL's initdb and pg_ctl are on neither /usr/lib/postgresql/*/bin nor the PATH: "
            "the runner image ubuntu-24.04 has them. The TLS test does not skip."
        )
    return Path(on_path).parent


def certificate(folder: Path) -> tuple[Path, Path]:
    """A self-signed certificate for `localhost`, with its key at mode 0600."""
    cert, key = folder / "server.crt", folder / "server.key"
    subprocess.run(
        [
            *["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
            *["-subj", "/CN=localhost", "-keyout", str(key), "-out", str(cert)],
        ],
        check=True,
        capture_output=True,
    )
    key.chmod(0o600)
    return cert, key


def free_port() -> int:
    with socket.socket() as held:
        held.bind(("127.0.0.1", 0))
        return int(held.getsockname()[1])


@pytest.fixture(scope="session")
def postgres_tls(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Postgres]:
    """A PostgreSQL with `ssl=on` and a certificate made here: the runner has the server, not a
    service that takes a command. The TLS settings go in `postgresql.conf`."""
    folder = tmp_path_factory.mktemp("postgres_tls")
    bin_ = _postgres_bin()
    cert, key = certificate(folder)
    (folder / "senha").write_text("senha-inventada-tls")
    subprocess.run(
        [
            *[str(bin_ / "initdb"), "-D", str(folder / "data"), "-U", "fonte"],
            *["--pwfile", str(folder / "senha"), "--auth-host=scram-sha-256", "--auth-local=trust"],
        ],
        check=True,
        capture_output=True,
    )
    port = free_port()
    with (folder / "data" / "postgresql.conf").open("a") as conf:
        conf.write(
            f"listen_addresses = '127.0.0.1'\nport = {port}\nunix_socket_directories = '{folder}'\n"
            f"ssl = on\nssl_cert_file = '{cert}'\nssl_key_file = '{key}'\nfsync = off\n"
        )
    served = Postgres("localhost", port, "postgres", "fonte", "senha-inventada-tls", folder, bin_)
    served.ctl("-w", "-l", str(folder / "log"), "start")
    with psycopg.connect(served.url(), sslmode="require", autocommit=True) as db:
        db.execute("CREATE SCHEMA prova")
        db.execute("CREATE TABLE prova.clientes (id integer PRIMARY KEY, nome text NOT NULL)")
        db.execute(
            "INSERT INTO prova.clientes SELECT n, 'Cliente ' || n FROM generate_series(1, 30) n"
        )
    yield served
    served.ctl("-m", "immediate", "stop")


@pytest.fixture
def postgres_without_tls(postgres_tls: Postgres) -> Iterator[Callable[[], None]]:
    """Turns the same server to `ssl=off`, which a reload applies, and puts it back on the way."""

    def off() -> None:
        with psycopg.connect(postgres_tls.url(), sslmode="require", autocommit=True) as db:
            db.execute("ALTER SYSTEM SET ssl = off")
        postgres_tls.ctl("reload")
        time.sleep(0.5)

    yield off
    with psycopg.connect(postgres_tls.url(), sslmode="prefer", autocommit=True) as db:
        db.execute("ALTER SYSTEM RESET ssl")
    postgres_tls.ctl("reload")
    time.sleep(0.5)


@pytest.fixture
def loopback_reach(monkeypatch: pytest.MonkeyPatch, postgres_tls: Postgres) -> Postgres:
    """The seam of the test of a direct connection: the address guard accepts `127.0.0.1`, the only
    address the one server has, and the rest goes through the production guard; the port is the
    server's. The round, the checked address and the TLS mode are the production ones."""
    from conexus_extraction.copy import reach

    guard = reach.is_public_address
    monkeypatch.setattr(reach, "is_public_address", lambda ip: ip == "127.0.0.1" or guard(ip))
    monkeypatch.setattr(reach, "DIRECT_PORT", postgres_tls.port)
    return postgres_tls
