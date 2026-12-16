"""The offline proof of #2277 U1: the draft tap (`tap.py`) over the synthetic Postgres that
`CONEXUS_TEST_DATABASE_URL` names, through our target and the Updater on a local catalog, one
line per proof. `--record` also writes the Singer messages of a good and a stopped round."""

from __future__ import annotations

import argparse
import contextlib
import io
import itertools
import json
import logging
import os
import socket
import subprocess
import sys
import tempfile
import typing as t
from collections.abc import Callable, Iterator, Sequence
from pathlib import Path

import psycopg
import sqlalchemy as sa
from pyiceberg.catalog import load_catalog

from conexus_extraction.contract import Spec
from conexus_extraction.entry import _chosen
from conexus_extraction.target import ROUND_PREFIX, TargetConexus
from conexus_extraction.update import Athena, Mode, Record, UpdateFailed, Updater
from lab.database.tap import DatabaseTap
from tests.athena_double import AthenaDouble

EXTRACTION = Path(__file__).parents[2]
RECORDINGS = EXTRACTION / "tests/recordings/database"
ASKED = {"clientes": "lago_clientes", "pedidos": "lago_pedidos"}
DRAFT = {"decimal_scale": True, "version_ms": True, "version_at_end": True}
Proof = tuple[bool, str]


def login() -> dict[str, t.Any]:
    held = psycopg.conninfo.conninfo_to_dict(os.environ["CONEXUS_TEST_DATABASE_URL"])
    return {
        "host": held["host"],
        "port": int(held.get("port") or 5432),
        "database": held["dbname"],
        "user": held["user"],
        "password": held["password"],
        "sslmode": "disable",
    }


def source(query: str) -> list[tuple[t.Any, ...]]:
    with psycopg.connect(os.environ["CONEXUS_TEST_DATABASE_URL"], autocommit=True) as db:
        cursor = db.execute(query)
        return cursor.fetchall() if cursor.description else []


def planned(asked: dict[str, str], **config: t.Any) -> tuple[dict[str, t.Any], t.Any]:
    """The discovered catalog renamed to the lake's names (F5), with the plan U2 derives (F2)."""
    catalog = json.loads(json.dumps(DatabaseTap(config={**login(), **config}).catalog_dict))
    for stream in catalog["streams"]:
        if stream["table_name"] in asked:
            stream["tap_stream_id"] = stream["stream"] = asked[stream["table_name"]]
            top = next(each["metadata"] for each in stream["metadata"] if each["breadcrumb"] == [])
            top["conexus-label"] = f"{top['schema-name']}.{stream['table_name']}"
            top["conexus-mode"], top["conexus-history"] = {"kind": "FULL"}, False
    spec = {"tables": [{"source": s, "name": n, "whole": True} for s, n in asked.items()]}
    return catalog, _chosen(catalog, t.cast("Spec", spec))


def tapped(asked: dict[str, str], **config: t.Any) -> list[str]:
    catalog, _ = planned(asked, **config)
    out = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
    with contextlib.redirect_stdout(out):
        DatabaseTap(config={**login(), **config}, catalog=catalog).sync_all()
    out.flush()
    return out.buffer.getvalue().decode().splitlines()


def of(lines: list[str], kind: str) -> list[dict[str, t.Any]]:
    return [m for m in map(json.loads, lines) if m["type"] == kind]


class LabTarget(TargetConexus):
    def confirm_run(self) -> None:
        return None


class DoubleClient:
    def __init__(self, double: AthenaDouble) -> None:
        self.double = double

    def __getattr__(self, api: str) -> Callable[..., t.Any]:
        name = "".join(part.title() for part in api.split("_"))
        return lambda **asked: json.loads(self.double.answer(f"AmazonAthena.{name}", asked)[1])


class Lake:
    def __init__(self, folder: str) -> None:
        self.folder = Path(folder)
        self.settings = {
            "type": "sql",
            "uri": f"sqlite:///{folder}/c.db",
            "warehouse": f"file://{folder}/w",
        }
        self.catalog = load_catalog("lake", **self.settings)
        for namespace in ("raw", "bronze"):
            self.catalog.create_namespace(namespace)
        self.orders = itertools.count(1_000, 1_000)
        # Each pending round an update applies: (order, its `complete`, its `read`, bronze rows).
        self.applied: list[tuple[int, int | None, int | None, int]] = []

    def feed(self, lines: list[str], asked: dict[str, str]) -> dict[str, t.Any]:
        report = self.folder / "report.json"
        report.unlink(missing_ok=True)
        tables = {
            n: {"origin": s, "label": s, "meanings": {}, "whole": True} for s, n in asked.items()
        }
        config = {
            "catalog": json.dumps(self.settings),
            "tables": tables,
            "run_parameter": "lab",
            "order": next(self.orders),
            "region": "us-east-2",
            "report_path": str(report),
            "add_record_metadata": True,
            "batch_size_rows": 250_000,
        }
        with contextlib.redirect_stdout(io.StringIO()):
            LabTarget(config=config).listen(io.StringIO("\n".join(lines) + "\n"))
        return t.cast("dict[str, t.Any]", json.loads(report.read_text()))

    def update(self, name: str, key: list[str]) -> None:
        athena = Athena(DoubleClient(AthenaDouble(self.catalog)), "lab", "lab")
        Counted(self, self.catalog, athena, lambda *_a, **_f: None).update(
            name, key=key, mode={"kind": "FULL"}, history=False, since=None
        )

    def rounds(self, name: str) -> dict[int, Record]:
        """The round records the target wrote into the raw table, by order."""
        held = self.catalog.load_table(("raw", name)).properties
        return {
            int(k.removeprefix(ROUND_PREFIX)): json.loads(v)
            for k, v in held.items()
            if k.startswith(ROUND_PREFIX)
        }

    def bronze(self, name: str, *columns: str) -> list[tuple[t.Any, ...]]:
        rows = self.catalog.load_table(("bronze", name)).scan().to_arrow().to_pylist()
        return sorted(tuple(row[c] for c in columns) for row in rows)

    def raw_type(self, name: str, column: str) -> str:
        return str(self.catalog.load_table(("raw", name)).schema().find_field(column).field_type)


class Counted(Updater):
    """The Updater as it is, counting `bronze` after each pending round it applies, so a proof sees
    every step and not only the end."""

    def __init__(self, lab: Lake, *args: t.Any) -> None:
        super().__init__(*args)
        self.lab = lab

    def _apply(
        self,
        table: str,
        order: int,
        record: Record,
        key: Sequence[str],
        columns: Sequence[str],
        mode: Mode,
        since: str | None,
        may_empty: bool,
    ) -> bool:
        kept = super()._apply(table, order, record, key, columns, mode, since, may_empty)
        rows = self.lab.catalog.load_table(("bronze", table)).scan().to_arrow().num_rows
        self.lab.applied.append((order, record["complete"], record.get("read"), rows))
        return kept


@contextlib.contextmanager
def lake() -> Iterator[Lake]:
    with tempfile.TemporaryDirectory(prefix="lab-banco-") as folder:
        yield Lake(folder)


def catalog_proof() -> Proof:
    raw = json.loads(json.dumps(DatabaseTap(config=login()).catalog_dict))
    spec = {"tables": [{"source": "clientes", "name": "lago_clientes", "whole": True}]}
    try:
        _chosen(raw, t.cast("Spec", spec))
        bare = "the SDK catalog passed as it is"
    except KeyError as absent:
        bare = f"the SDK catalog as it is: KeyError {absent}"
    catalog, (tables, plans, missing) = planned(ASKED)
    selected = sorted(
        s["tap_stream_id"]
        for s in catalog["streams"]
        if next(e for e in s["metadata"] if e["breadcrumb"] == [])["metadata"]["selected"]
    )
    keys = {name: plan["key"] for name, plan in plans.items()}
    ok = missing is None and selected == sorted(ASKED.values()) and set(tables) == set(selected)
    return ok, f"{bare}; derived: selected {selected}, keys {keys}, missing {missing}"


def name_proof(lines: list[str]) -> Proof:
    names = {
        "SCHEMA": sorted({m["stream"] for m in of(lines, "SCHEMA")}),
        "RECORD": sorted({m["stream"] for m in of(lines, "RECORD")}),
        "STATE": sorted({k for m in of(lines, "STATE") for k in m["value"]["bookmarks"]}),
    }
    return all(found == sorted(ASKED.values()) for found in names.values()), str(names)


def stopped_lines(lines: list[str]) -> list[str]:
    """The round up to the first STATE in the middle of `clientes`, as a tap that dies there."""
    seen = False
    for at, message in enumerate(map(json.loads, lines)):
        seen = seen or (message.get("stream") == "lago_clientes" and message["type"] == "RECORD")
        if seen and message["type"] == "STATE":
            return lines[: at + 1]
    raise AssertionError("no STATE in the middle of clientes")


def end_proof(lines: list[str]) -> Proof:
    """A round stopped in the middle of `clientes` must not take a row out of `bronze`, at any step:
    applied at once (today's rule for a table its STATE ended) or with the next good round (F3)."""
    # A round of its own, so its version is newer than the good round's.
    stopped = stopped_lines(tapped(ASKED, **DRAFT))
    states = [m["value"]["bookmarks"].get("lago_clientes") for m in of(lines, "STATE")]
    kinds = [(m["type"], m.get("stream")) for m in map(json.loads, lines)]
    last = {s: max(i for i, k in enumerate(kinds) if k == ("RECORD", s)) for s in ASKED.values()}
    after = all(kinds.index(("ACTIVATE_VERSION", s)) > at for s, at in last.items())
    unannounced = not of(stopped, "ACTIVATE_VERSION")
    key = ["id"]
    truth = sorted(source("SELECT id, nome FROM prova.clientes"))
    steps, records, equal = {}, {}, {}
    for case in ("applied at once", "with the next good round"):
        with lake() as each:
            each.feed(lines, ASKED)
            each.update("lago_clientes", key)
            report = each.feed(stopped, ASKED)
            records[case] = each.rounds("lago_clientes")[2_000]
            if case == "applied at once":
                each.update("lago_clientes", key)
            each.feed(tapped(ASKED, **DRAFT), ASKED)
            each.update("lago_clientes", key)
            steps[case] = each.applied
            equal[case] = each.bronze("lago_clientes", "id", "nome") == truth
    ended = "lago_clientes" in report["ended"]
    ran = all([order for order, *_ in done] == [1_000, 2_000, 3_000] for done in steps.values())
    whole = ran and all(rows == len(truth) for done in steps.values() for *_, rows in done)
    counted = all(
        read == len(truth) for done in steps.values() for _, complete, read, _ in done if complete
    )
    unmarked = all(record["complete"] is None for record in records.values())
    ok = after and unannounced and unmarked and whole and counted and all(equal.values())
    return ok, (
        f"ACTIVATE_VERSION after the stream's last RECORD: {after}, in the stopped round: "
        f"{not unannounced}; bookmarks of clientes, each STATE: {states}; the stopped round "
        f"({report['tables']}) is ended by its STATE: {ended}, its round record "
        f"{records['applied at once']}; each pending round applied, (order, complete, read, "
        f"bronze rows): {steps}; bronze equal to the source at the end: {equal}"
    )


def reached(host: str, port: int) -> str | None:
    """Why a plain TCP connection to the address fails, by the socket error's class; None when it
    connects. libpq's own text for these follows the client's locale."""
    try:
        socket.create_connection((host, port), timeout=5).close()
    except OSError as failed:
        return type(failed).__name__
    return None


def code_of(cause: BaseException, config: dict[str, t.Any]) -> str:
    """The code U2 would give, from what psycopg raises: a connection failure has no SQLSTATE."""
    if isinstance(cause, psycopg.errors.ConnectionTimeout):
        return "COPY_SOURCE_UNREACHABLE"
    if reached(config["host"], config["port"]) is not None:
        return "COPY_SOURCE_UNREACHABLE"
    if "password authentication failed" in str(cause):
        return "COPY_SOURCE_LOGIN_REFUSED"
    if "does not support SSL" in str(cause):
        return "COPY_SOURCE_TLS_REFUSED"
    return "UNKNOWN"


@contextlib.contextmanager
def refusing() -> Iterator[int]:
    """A loopback port bound with no listener: the kernel answers a connection with a reset. A
    port nothing holds may instead drop the packets, as on WSL, and then times out."""
    with socket.socket() as held:
        held.bind(("127.0.0.1", 0))
        yield held.getsockname()[1]


def error_proof() -> Proof:
    with refusing() as port:
        return error_cases(port)


def error_cases(refused: int) -> Proof:
    cases: dict[str, tuple[dict[str, t.Any], str]] = {
        "wrong password": ({"password": "errada-inventada"}, "COPY_SOURCE_LOGIN_REFUSED"),
        "refused port": ({"host": "127.0.0.1", "port": refused}, "COPY_SOURCE_UNREACHABLE"),
        "no answer": ({"host": "192.0.2.1"}, "COPY_SOURCE_UNREACHABLE"),
        "TLS refused": ({"sslmode": "require"}, "COPY_SOURCE_TLS_REFUSED"),
    }
    probe = reached("127.0.0.1", refused)
    said, right = [f"a socket to the refused port: {probe}"], probe == "ConnectionRefusedError"
    for case, (change, expected) in cases.items():
        config = {**login(), **change}
        try:
            _ = DatabaseTap(config=config).catalog_dict
        except sa.exc.OperationalError as error:
            cause = error.__cause__ or error
        else:
            said.append(f"{case}: connected")
            right = False
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".json") as file:
            json.dump(config, file)
            file.flush()
            run = subprocess.run(
                [sys.executable, "-m", "lab.database.tap", "--config", file.name, "--discover"],
                capture_output=True,
                text=True,
                cwd=EXTRACTION,
                check=False,
            )
        leaks = [n for n in ("host", "user", "password") if str(config[n]) in run.stderr]
        code = code_of(cause, config)
        right = right and code == expected
        said.append(
            f"{case}: sqlalchemy OperationalError <- {type(cause).__module__}."
            f"{type(cause).__name__}, sqlstate {getattr(cause, 'sqlstate', None)}, "
            f"'{str(cause).splitlines()[0]}', read as {code}; the CLI exits {run.returncode}, "
            f"its stderr shows the {leaks}"
        )
    return right, "; ".join(said)


def repeat_proof() -> Proof:
    with lake() as each:
        for _ in range(2):
            each.feed(tapped(ASKED, **DRAFT), ASKED)
            for name, key in (("lago_clientes", ["id"]), ("lago_pedidos", ["cliente", "numero"])):
                each.update(name, key)
        clientes = each.bronze("lago_clientes", "id", "nome")
        pedidos = each.bronze("lago_pedidos", "cliente", "numero", "valor")
        lone = {"avulsa": "lago_avulsa"}
        each.feed(tapped(lone, **DRAFT), lone)
        try:
            each.update("lago_avulsa", [])
            avulsa = f"applied, bronze {each.bronze('lago_avulsa', 'nota')}"
        except UpdateFailed as failed:
            avulsa = f"UpdateFailed({failed.code}, {failed.cause})"
    same = clientes == sorted(source("SELECT id, nome FROM prova.clientes")) and pedidos == sorted(
        source("SELECT cliente, numero, valor FROM prova.pedidos")
    )
    return same, (
        f"two rounds: bronze clientes {len(clientes)}, pedidos {len(pedidos)} rows, equal to the "
        f"source: {same}; avulsa (no key, key []): {avulsa}"
    )


def decimal_proof() -> Proof:
    lone = {"pedidos": "lago_pedidos"}
    expected = sum(1 for (x,) in source("SELECT taxa FROM prova.pedidos") if x != round(x, 9))
    said, found = [], {}
    for case, config in {
        "SDK": {},
        "SDK use_singer_decimal": {"use_singer_decimal": True},
        "draft": {"decimal_scale": True},
    }.items():
        lines = tapped(lone, **config)
        [schema] = of(lines, "SCHEMA")
        first = next(m for m in map(json.loads, lines) if m["type"] == "RECORD")["record"]
        with lake() as each:
            report = each.feed(lines, lone)
            types = {c: each.raw_type("lago_pedidos", c) for c in ("valor", "taxa")}
        rounded = report["tables"]["lago_pedidos"]["rounded"]
        found[case] = (types, rounded)
        props = {c: schema["schema"]["properties"][c] for c in ("valor", "taxa")}
        said.append(f"{case}: SCHEMA {props}, first row {first}, raw {types}, rounded {rounded}")
    ok = found["draft"] == ({"valor": "decimal(18, 4)", "taxa": "decimal(38, 9)"}, expected)
    return ok, f"cells with a tenth place: {expected}; " + "; ".join(said)


def version_proof() -> Proof:
    lone = {"pedidos": "lago_pedidos"}
    gone, said = {}, []
    for case, config in {"SDK, seconds": {"decimal_scale": True}, "draft, ms": DRAFT}.items():
        for _ in range(5):
            first = tapped(lone, **config)
            source("DELETE FROM prova.pedidos WHERE cliente = 1 AND numero = 1")
            second = tapped(lone, **config)
            truth = sorted(source("SELECT cliente, numero FROM prova.pedidos"))
            source("INSERT INTO prova.pedidos VALUES (1, 1, 101.1234, 0.2857142857)")
            versions = [of(r, "ACTIVATE_VERSION")[0]["version"] for r in (first, second)]
            if case == "draft, ms" or versions[0] == versions[1]:
                break
        with lake() as each:
            for lines in (first, second):
                each.feed(lines, lone)
            each.update("lago_pedidos", ["cliente", "numero"])
            rows = sorted(each.bronze("lago_pedidos", "cliente", "numero"))
            gone[case] = (1, 1) not in rows and rows == truth
        said.append(
            f"{case}: versions {versions}, the deleted row left bronze and bronze equals the "
            f"source: {gone[case]}"
        )
    return not gone["SDK, seconds"] and gone["draft, ms"], "; ".join(said)


def record(good: list[str], stopped: list[str]) -> None:
    RECORDINGS.mkdir(exist_ok=True)
    for name, lines, what in (
        ("boa", good, "a good round of prova.pedidos and prova.avulsa"),
        ("parada", stopped, "a round stopped after the first STATE in the middle of clientes"),
    ):
        header = {
            "library": "singer-sdk 0.54.9 SQLTap, sqlalchemy 2.0.58 postgresql+psycopg 3.3.9",
            "version": "apps/extraction/lab/database/tap.py "
            "(the draft, decimal_scale, version_ms, version_at_end)",
            "source": f"U1 of #2277: {what}, Postgres 18.6, invented rows (seed.sql)",
            "recordedAt": "2026-12-16",
        }
        text = "\n".join([json.dumps(header), *lines]) + "\n"
        (RECORDINGS / f"{name}.singer.jsonl").write_text(text)


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m lab.database")
    parser.add_argument("--record", action="store_true")
    args = parser.parse_args()
    logging.disable(logging.WARNING)
    # The target makes an SSM client the lab never calls: no account's login is read.
    os.environ.update(AWS_ACCESS_KEY_ID="AKIAINVENTED00000001", AWS_SECRET_ACCESS_KEY="invented")
    source((Path(__file__).parent / "seed.sql").read_text())
    good = tapped(ASKED, **DRAFT)
    proofs: dict[str, Callable[[], Proof]] = {
        "1 catalog": catalog_proof,
        "2 stream name": lambda: name_proof(good),
        "3 end and completeness": lambda: end_proof(good),
        "4 error": error_proof,
        "5 repetition": repeat_proof,
        "6 decimal": decimal_proof,
        "7 version": version_proof,
    }
    for name, proof in proofs.items():
        ok, evidence = proof()
        print(f"PROOF {name}: {'PASSED' if ok else 'FAILED'}. {evidence}", flush=True)
    if args.record:
        small = {"pedidos": "lago_pedidos", "avulsa": "lago_avulsa"}
        lone = {"clientes": "lago_clientes"}
        record(tapped(small, **DRAFT), stopped_lines(tapped(lone, **DRAFT, state_every=50)))


main()
