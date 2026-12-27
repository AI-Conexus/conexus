from __future__ import annotations

import functools
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import typing as t
import urllib.parse
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path

import boto3
from botocore.exceptions import BotoCoreError, ClientError
from jsonschema import ValidationError
from pyiceberg.catalog import Catalog, load_catalog

from conexus_extraction.contract import (
    PROJECT,
    ChangedColumn,
    Complete,
    DatabaseSource,
    Discovered,
    Failed,
    Interrupted,
    Lake,
    Machine,
    PublishPlan,
    Result,
    Spec,
    SpecInvalid,
    SystemMessage,
    TableSize,
    TreatResult,
    checked,
    parse_publish_plan,
    parse_spec,
    parse_treat_spec,
    reply_address,
)
from conexus_extraction.copy.publish import publish
from conexus_extraction.copy.reach import Endpoint, Refused, open_reach
from conexus_extraction.copy.update import ColumnTypeChanged, Mode, Removal, UpdateCounts, Updater
from conexus_extraction.lake.athena import Athena, UpdateFailed
from conexus_extraction.machine import Meter
from conexus_extraction.progress import Beat, times_of
from conexus_extraction.treat.swap import Swap
from conexus_extraction.treat.treat import database_of, refused, treated, workgroup_of

MELTANO = str(Path(sys.executable).with_name("meltano"))
RUN_PARAMETER = "CONEXUS_RUN_PARAMETER"
TREAT_OBJECT = "CONEXUS_TREAT_OBJECT"
TARGET_REPORT = "target-report.json"
# The failures that hold one table and let the round update and publish the others.
HELD = {"COPY_SOURCE_EMPTIED", "COPY_COLUMN_TYPE_CHANGED"}

CatalogOf = Callable[[Lake], dict[str, str]]
PlanOf = Callable[[str], PublishPlan | None]
StillOpen = Callable[[], bool]


class Removes(t.TypedDict):
    """`table` is the lake name of the table the list removes from."""

    table: str
    key: list[str]


class Plan(t.TypedDict):
    key: list[str]
    mode: Mode
    history: bool
    removes: Removes | None


def log(event: str, **fields: str | int | None) -> None:
    print(json.dumps({"event": event, **fields}), file=sys.stderr, flush=True)


def _lake_answer(name: str | None, said: Mapping[str, str | bool]) -> SystemMessage:
    """What the lake answered, for the round's record: its error's name, the sentence only where
    `update.py` kept it, and where to look the whole answer up."""
    return {
        "status": None,
        "code": name and name[:64],
        "message": t.cast("str | None", said.get("message")),
        "reference": t.cast("str | None", said.get("query")),
    }


def s3_tables_catalog(lake: Lake) -> dict[str, str]:
    region = lake["region"]
    return {
        "type": "rest",
        "uri": f"https://s3tables.{region}.amazonaws.com/iceberg",
        "warehouse": lake["bucketArn"],
        "rest.sigv4-enabled": "true",
        "rest.signing-name": "s3tables",
        "rest.signing-region": region,
        "client.region": region,
    }


def _secret_file(work: Path, credential: Mapping[str, str]) -> Path:
    path = work / "secret.json"
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as file:
        json.dump(credential, file)
    return path


def _settings(prefix: str, values: Mapping[str, object]) -> dict[str, str]:
    return {
        f"{prefix}_{name.upper()}": value if isinstance(value, str) else json.dumps(value)
        for name, value in values.items()
        if value is not None
    }


class Stopping:
    def __init__(self) -> None:
        self.asked = False
        self._child: subprocess.Popen[bytes] | None = None

    def __call__(self, signum: int, _frame: object) -> None:
        self.asked = True
        if self._child is not None:
            self._child.send_signal(signum)

    def meltano(self, args: list[str], env: Mapping[str, str], **kwargs: t.Any) -> int:
        with subprocess.Popen([MELTANO, *args], cwd=PROJECT, env=env, **kwargs) as child:
            self._child = child
            try:
                return child.wait()
            finally:
                self._child = None


def _database_of(spec: Spec) -> DatabaseSource | None:
    source = spec.get("source")
    return source if source is not None and source["kind"] == "DATABASE" else None


class Round:
    def __init__(
        self,
        spec: Spec,
        work: Path,
        base: Mapping[str, str],
        stopping: Stopping,
        reached: Endpoint | None = None,
    ) -> None:
        self.spec = spec
        self.meltano = stopping.meltano
        self.tap_result = work / "tap-result.json"
        self.report = work / TARGET_REPORT
        self.catalog = work / "catalog.json"
        secret = str(_secret_file(work, spec["credential"]))
        database = _database_of(spec)
        if database is not None and reached is not None:
            self.extractor, tap = (
                "tap-conexus-banco",
                {
                    "dialect": database["dialect"],
                    "host": reached.host,
                    "hostaddr": reached.hostaddr,
                    "port": reached.port,
                    "sslmode": reached.sslmode,
                    "secret_path": secret,
                    "result_path": str(self.tap_result),
                },
            )
        else:
            self.extractor, tap = (
                "tap-conexus",
                {
                    "connector": spec["connector"],
                    "account": spec["account"],
                    "secret_path": secret,
                    "result_path": str(self.tap_result),
                    "start_date": spec["startDate"],
                    "tables": spec["tables"],
                },
            )
        self.prefix = self.extractor.upper().replace("-", "_")
        self.env = {
            **base,
            "MELTANO_SYS_DIR_ROOT": str(work / "meltano"),
            "MELTANO_STATE_BACKEND_URI": (
                f"{base['CONEXUS_STATE_URI']}/{spec['companyId']}/{spec['connectionId']}"
            ),
            **_settings(self.prefix, tap),
        }

    def discovered(self) -> dict[str, t.Any] | None:
        with self.catalog.open("w") as out:
            code = self.meltano(["invoke", "--dump=catalog", self.extractor], self.env, stdout=out)
        return json.loads(self.catalog.read_text()) if code == 0 else None

    def run(self, catalog: dict[str, t.Any], target: Mapping[str, object]) -> int:
        self.catalog.write_text(json.dumps(catalog))
        env = {
            **self.env,
            f"{self.prefix}__CATALOG": str(self.catalog),
            **_settings("TARGET_CONEXUS", {**target, "report_path": str(self.report)}),
        }
        return self.meltano(["run", self.extractor, "target-conexus"], env)

    def tap_failure(self) -> Failed | None:
        if not self.tap_result.exists():
            return None
        failure = json.loads(self.tap_result.read_text())
        table = failure.get("table") or None
        return {
            "kind": "ERROR",
            "code": failure["code"],
            "table": table,
            "system": failure.get("system"),
        }

    def target_report(self) -> dict[str, t.Any]:
        if not self.report.exists():
            return {"tables": {}, "closed": False, "failed": None, "changed": {}, "ended": []}
        return t.cast("dict[str, t.Any]", json.loads(self.report.read_text()))


def _removes_of(listed: Mapping[str, t.Any] | None, asked: Mapping[str, t.Any]) -> Removes | None:
    """None for a table that is no removal list, or whose table is not in the round."""
    if listed is None or listed["source"] not in asked:
        return None
    return {"table": asked[listed["source"]]["name"], "key": listed["key"]}


NAME = r"[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)*"
LISTED = re.compile(f"({NAME})__({NAME})")


def _root_of(stream: Mapping[str, t.Any]) -> dict[str, t.Any]:
    return t.cast(
        "dict[str, t.Any]",
        next(entry["metadata"] for entry in stream["metadata"] if entry["breadcrumb"] == []),
    )


def _source_id(stream: Mapping[str, t.Any]) -> str | None:
    """`<schema>__<table>` when both names are plain (no `_` at the start, the end or doubled, so
    that `__` only separates) and the whole fits the id; a table that does not is listed with no id
    and marked by no one."""
    named = f"{_root_of(stream)['schema-name']}__{stream['table_name']}"
    return named if len(named) <= 60 and LISTED.fullmatch(named) else None


def _chosen_database(
    catalog: dict[str, t.Any], spec: Spec
) -> tuple[dict[str, object], dict[str, Plan], str | None]:
    """A database table is read whole each round, named by what the person marked: the stream is
    renamed to the lake's name, so the STATE and the target agree on it, and its key is the
    database's own."""
    asked = {table["source"]: table for table in spec["tables"]}
    named = [(_source_id(stream), stream) for stream in catalog["streams"]]
    found = {source for source, _ in named}
    missing = next(
        (table["name"] for table in spec["tables"] if table["source"] not in found), None
    )
    tables: dict[str, object] = {}
    plans: dict[str, Plan] = {}
    for source, stream in named:
        top = _root_of(stream)
        top["selected"] = source in asked
        if source is not None and source in asked:
            name = asked[source]["name"]
            stream["tap_stream_id"] = stream["stream"] = name
            label = f"{top['schema-name']}.{stream['table_name']}"
            tables[name] = {"origin": source, "label": label, "meanings": {}, "whole": True}
            plans[name] = {
                "key": stream["key_properties"],
                "mode": {"kind": "FULL"},
                "history": False,
                "removes": None,
            }
    return tables, plans, missing


def _chosen(
    catalog: dict[str, t.Any], spec: Spec
) -> tuple[dict[str, object], dict[str, Plan], str | None]:
    if _database_of(spec) is not None:
        return _chosen_database(catalog, spec)
    asked = {table["source"]: table for table in spec["tables"]}
    found = {stream["table_name"]: stream for stream in catalog["streams"]}
    missing = next(
        (table["name"] for table in spec["tables"] if table["source"] not in found),
        None,
    )
    tables: dict[str, object] = {}
    plans: dict[str, Plan] = {}
    for source, stream in found.items():
        top = next(entry["metadata"] for entry in stream["metadata"] if entry["breadcrumb"] == [])
        top["selected"] = source in asked
        if source in asked:
            tables[asked[source]["name"]] = {
                "origin": source,
                "label": top["conexus-label"],
                "meanings": top.get("conexus-meanings") or {},
                "whole": asked[source]["whole"] or top["conexus-mode"]["kind"] == "FULL",
            }
            plans[asked[source]["name"]] = {
                "key": stream["key_properties"],
                "mode": top["conexus-mode"],
                "history": top["conexus-history"],
                "removes": _removes_of(top.get("conexus-removes"), asked),
            }
    return tables, plans, missing


def _bytes_of(applied: Mapping[str, UpdateCounts], name: str) -> TableSize:
    """The size only of a table the round applied: for the others the Hub keeps what it has."""
    return {"bytes": applied[name].bytes} if name in applied and not applied[name].kept else {}


def _columns_of(spec: Spec, report: Mapping[str, t.Any], name: str) -> dict[str, t.Any]:
    """A database has no dictionary the Hub asks, so its round says each table's columns."""
    columns = report.get("columns", {}).get(name)
    return {} if columns is None or _database_of(spec) is None else {"columns": columns}


def _result(
    spec: Spec,
    outcome: Complete | Failed | Interrupted,
    report: Mapping[str, t.Any],
    updated: Mapping[str, UpdateCounts] | None = None,
    listed: list[Discovered] | None = None,
) -> Result:
    counts = report["tables"]
    times = report.get("times", {})
    applied = updated or {}
    return checked(
        t.cast(
            "Result",
            {
                "type": "RESULT",
                "version": 1,
                "runId": spec["runId"],
                "attempt": spec["attempt"],
                "outcome": outcome,
                **({} if listed is None else {"discovered": listed}),
                "tables": [
                    {
                        "name": asked["name"],
                        "read": counts.get(asked["name"], {}).get("read", 0),
                        "written": counts.get(asked["name"], {}).get("written", 0),
                        "rounded": counts.get(asked["name"], {}).get("rounded", 0),
                        "rows": applied[asked["name"]].rows if asked["name"] in applied else None,
                        **_bytes_of(applied, asked["name"]),
                        "whole": applied[asked["name"]].whole
                        if asked["name"] in applied
                        else asked["whole"],
                        "applied": asked["name"] in applied and not applied[asked["name"]].kept,
                        "totals": applied[asked["name"]].totals
                        if asked["name"] in applied
                        else None,
                        **times_of(times, asked["name"]),
                        **_columns_of(spec, report, asked["name"]),
                    }
                    for asked in spec["tables"]
                ],
            },
        ),
    )


def _measured(result: Result, machine: Machine | None) -> Result:
    try:
        return checked(t.cast("Result", {**result, "machine": machine}))
    except ValidationError:
        log("MACHINE_INVALID", runId=result["runId"])
        return t.cast("Result", {**result, "machine": None})


def _interrupted_if_closed(
    spec: Spec, report: Mapping[str, t.Any], still_open: StillOpen
) -> Result | None:
    if still_open():
        return None
    log("RUN_CLOSED", runId=spec["runId"])
    return _result(spec, {"kind": "INTERRUPTED"}, report)


def _tables_safe_to_apply(
    spec: Spec, report: Mapping[str, t.Any], failed: Failed | None
) -> list[str]:
    names = [asked["name"] for asked in spec["tables"]]
    return names if failed is None else [name for name in names if name in report["ended"]]


def _changed(name: str, column: ChangedColumn) -> Failed:
    return {
        "kind": "ERROR",
        "code": "COPY_COLUMN_TYPE_CHANGED",
        "table": name,
        "system": None,
        "column": column,
    }


def _refused(spec: Spec, report: Mapping[str, t.Any]) -> Failed | None:
    """The first table of the round whose column the writer refused."""
    changed = report.get("changed", {})
    name = next((asked["name"] for asked in spec["tables"] if asked["name"] in changed), None)
    return None if name is None else _changed(name, changed[name])


def _update_unless_interrupted(
    spec: Spec,
    updater: Updater,
    plans: Mapping[str, Plan],
    guard: tuple[Stopping, StillOpen],
    safe: Sequence[str],
    beat: Beat,
) -> tuple[dict[str, UpdateCounts], Failed | None] | None:
    stopping, still_open = guard
    counts: dict[str, UpdateCounts] = {}
    emptied: Failed | None = None
    changed: Failed | None = None
    removals: dict[str, list[Removal]] = {}
    # The removal lists go first, so a table gets the lists this round already applied.
    for asked in sorted(spec["tables"], key=lambda each: plans[each["name"]]["removes"] is None):
        if asked["name"] not in safe:
            continue
        if stopping.asked or not still_open():
            return None
        plan = plans[asked["name"]]
        beat.updating(asked["name"])
        try:
            counts[asked["name"]] = updater.update(
                asked["name"],
                key=plan["key"],
                mode=plan["mode"],
                history=plan["history"],
                since=spec["startDate"],
                may_empty=asked.get("mayEmpty", False),
                removals=removals.get(asked["name"], []),
            )
        except ColumnTypeChanged as refused:
            beat.failed(asked["name"])
            log("COLUMN_TYPE_CHANGED", runId=spec["runId"], table=asked["name"])
            changed = changed or _changed(asked["name"], refused.column)
            continue
        except UpdateFailed as failed:
            beat.failed(asked["name"])
            log(
                "UPDATE_FAILED",
                runId=spec["runId"],
                table=asked["name"],
                athena=failed.code,
                cause=failed.cause,
                **failed.said,
            )
            return counts, {
                "kind": "ERROR",
                "code": "COPY_LAKE_WRITE_FAILED",
                "table": asked["name"],
                "system": _lake_answer(failed.cause, failed.said),
            }
        removes = plan["removes"]
        if removes is not None:
            removals.setdefault(removes["table"], []).append(Removal(asked["name"], removes["key"]))
        if asked["name"] in removals:
            log(
                "ROWS_REMOVED",
                runId=spec["runId"],
                table=asked["name"],
                rows=counts[asked["name"]].removed,
            )
        if counts[asked["name"]].kept:
            beat.failed(asked["name"])
            log("SOURCE_EMPTIED", runId=spec["runId"], table=asked["name"])
            emptied = emptied or {
                "kind": "ERROR",
                "code": "COPY_SOURCE_EMPTIED",
                "table": asked["name"],
                "system": None,
            }
    return counts, changed or emptied


def _published(
    spec: Spec,
    plans: Mapping[str, Plan],
    lake: Catalog,
    plan_of: PlanOf,
    guard: tuple[Stopping, StillOpen],
    kept: set[str],
) -> Failed | Interrupted | None:
    """The apps' tables from the tip the update left, stamped with when the round began."""
    publishing = spec["publish"]
    if publishing is None:
        return None
    plan = plan_of(publishing["plan"])
    if plan is None:
        return {"kind": "ERROR", "code": "COPY_PUBLISH_FAILED", "table": None, "system": None}
    stopping, still_open = guard
    keys = {name: plan_["key"] for name, plan_ in plans.items()}
    began = datetime.fromtimestamp(spec["order"] / 1000, UTC)
    # A kept table is not published again: the apps' age of it stays the age of its rows.
    fresh: PublishPlan = {"tables": [each for each in plan["tables"] if each["lake"] not in kept]}
    if not fresh["tables"]:
        return None
    return publish(
        publishing["database"],
        fresh,
        lake,
        keys,
        began,
        log,
        stopped=lambda: stopping.asked or not still_open(),
    )


def copied(
    spec: Spec,
    work: Path,
    base: Mapping[str, str],
    lake: tuple[CatalogOf, Athena, PlanOf],
    guard: tuple[Stopping, StillOpen],
    beat: Beat,
) -> Result | None:
    """The reach opens once, here, before the first `meltano`, and stays until the round ends: its
    `cloudflared` is the task's child and goes with it, on an error too."""
    database = _database_of(spec)
    reached: Endpoint | None = None
    if database is not None:
        try:
            reached = open_reach(database["reach"], spec["credential"], work)
        except Refused as refused:
            log("REACH_REFUSED", runId=spec["runId"], code=refused.code)
            failed: Failed = {"kind": "ERROR", "code": refused.code, "table": None, "system": None}
            return _result(spec, failed, {"tables": {}})
    try:
        return _copied(spec, work, base, lake, guard, beat, reached)
    finally:
        if reached is not None:
            reached.close()


def _listed(spec: Spec, catalog: Mapping[str, t.Any], report: Mapping[str, t.Any]) -> Result:
    tables: list[Discovered] = [
        {
            "schema": _root_of(stream)["schema-name"],
            "table": stream["table_name"],
            "source": _source_id(stream),
            "key": stream["key_properties"],
        }
        for stream in catalog["streams"]
    ]
    return _result(spec, {"kind": "COMPLETE"}, report, listed=tables)


def _copied(
    spec: Spec,
    work: Path,
    base: Mapping[str, str],
    lake: tuple[CatalogOf, Athena, PlanOf],
    guard: tuple[Stopping, StillOpen],
    beat: Beat,
    reached: Endpoint | None,
) -> Result | None:
    catalog_of, athena, plan_of = lake
    stopping, still_open = guard
    try:
        round_ = Round(spec, work, base, stopping, reached)
    except OSError:
        log("SECRET_NOT_WRITTEN", runId=spec["runId"])
        return None
    discovered = round_.discovered()
    if discovered is None:
        failure = round_.tap_failure()
        if failure is None:
            return _interrupted_if_closed(spec, round_.target_report(), still_open)
        return _result(spec, failure, round_.target_report())
    if spec.get("discover") is True:
        return _listed(spec, discovered, round_.target_report())
    tables, plans, missing = _chosen(discovered, spec)
    if missing is not None:
        unreadable: Failed = {
            "kind": "ERROR",
            "code": "COPY_SOURCE_UNREADABLE",
            "table": missing,
            "system": None,
        }
        return _result(spec, unreadable, round_.target_report())
    catalog = catalog_of(spec["lake"])
    target = {
        "catalog": catalog,
        "tables": tables,
        "run_parameter": base[RUN_PARAMETER],
        "order": spec["order"],
        "region": base["AWS_REGION"],
    }
    code = round_.run(discovered, target)
    report = round_.target_report()
    if stopping.asked or report["closed"]:
        return _interrupted_if_closed(spec, report, still_open)
    failure = round_.tap_failure()
    if failure is None and report["failed"] is not None:
        # Here and not in the target, whose lines Meltano wraps in its own.
        log("WRITE_FAILED", runId=spec["runId"], **report["failed"])
        failure = {
            "kind": "ERROR",
            "code": "COPY_LAKE_WRITE_FAILED",
            "table": report["failed"]["table"],
            "system": _lake_answer(report["failed"].get("cause"), {}),
        }
    if failure is None and code != 0:
        log("RUN_UNEXPLAINED", runId=spec["runId"], meltano=code)
        return None
    if failure is not None and failure["table"] is not None:
        beat.failed(failure["table"])
    refused = _refused(spec, report)
    for name in report.get("changed", {}):
        beat.failed(name)
    held = set(report.get("changed", {}))
    safe = [name for name in _tables_safe_to_apply(spec, report, failure) if name not in held]
    lake_catalog = load_catalog("lake", **catalog)
    updater = Updater(lake_catalog, athena, log)
    updated = _update_unless_interrupted(spec, updater, plans, guard, safe, beat)
    if updated is None:
        return _interrupted_if_closed(spec, report, still_open)
    counts, failed = updated
    waiting = failed if failed is not None and failed["code"] in HELD else None
    lost = None if waiting is not None else failed
    published: Failed | None = None
    # A table held, for coming back empty or for a column that changed type, leaves the others good
    # to publish.
    if failure is None and lost is None:
        kept = held | {name for name, update in counts.items() if update.kept}
        if waiting is not None and waiting["code"] == "COPY_COLUMN_TYPE_CHANGED":
            kept.add(t.cast("str", waiting["table"]))
        delivered = _published(spec, plans, lake_catalog, plan_of, guard, kept)
        if delivered is not None and delivered["kind"] == "INTERRUPTED":
            return _interrupted_if_closed(spec, report, still_open)
        published = delivered
    return _result(spec, _outcome(failure, lost, refused or waiting, published), report, counts)


def _outcome(
    failure: Failed | None, lost: Failed | None, waiting: Failed | None, published: Failed | None
) -> Complete | Failed:
    """The one failure the round says, by what it asks next. The tap's or the writer's failure,
    then a table the lake did not update: the Hub tries both again, and the other tables were not
    all updated. Then a table that waits for a person (a column that changed type, a table that came
    back empty), whose button only this code shows; the next round delivers to the apps again. Then
    the delivery to the apps."""
    return failure or lost or waiting or published or {"kind": "COMPLETE"}


def run(environ: Mapping[str, str], catalog_of: CatalogOf) -> int:
    stopping = Stopping()
    previous = signal.signal(signal.SIGTERM, stopping)
    try:
        if TREAT_OBJECT in environ:
            return _treatment(environ, stopping)
        if RUN_PARAMETER in environ:
            return _round(environ, catalog_of, stopping)
        log("TREAT_SPEC_INVALID", field="(variable)")
        return 1
    finally:
        signal.signal(signal.SIGTERM, previous)


def _put(aws: boto3.session.Session, address: str, result: Result | TreatResult) -> int:
    where = urllib.parse.urlsplit(address)
    try:
        aws.client("s3").put_object(
            Bucket=where.netloc,
            Key=where.path.lstrip("/"),
            Body=json.dumps(result),
            ContentType="application/json",
        )
    except (BotoCoreError, ClientError) as error:
        log("RESULT_NOT_WRITTEN", runId=result["runId"], error=type(error).__name__)
        return 1
    log("RESULT_WRITTEN", runId=result["runId"], outcome=result["outcome"]["kind"])
    return 0


def _treatment(environ: Mapping[str, str], stopping: Stopping) -> int:
    aws = boto3.session.Session(region_name=environ["AWS_REGION"])
    address = urllib.parse.urlsplit(environ[TREAT_OBJECT])
    try:
        held = aws.client("s3").get_object(Bucket=address.netloc, Key=address.path.lstrip("/"))
        text = held["Body"].read().decode()
    except (BotoCoreError, ClientError) as error:
        log("TREAT_SPEC_UNREAD", error=type(error).__name__)
        return 1
    try:
        if RUN_PARAMETER in environ:
            raise SpecInvalid("(variable)")
        spec = parse_treat_spec(text)
    except SpecInvalid as invalid:
        log("TREAT_SPEC_INVALID", field=str(invalid))
        answerable = reply_address(text)
        return (
            1 if answerable is None else _put(aws, answerable["resultObject"], refused(answerable))
        )
    bucket = spec["lake"]["bucketArn"].rsplit("/", 1)[-1]
    athena = Athena(aws.client("athena"), workgroup_of(bucket), database_of(bucket))
    swap = Swap(aws.client("s3tables"), athena, spec["lake"]["bucketArn"])
    with tempfile.TemporaryDirectory(prefix="tratamento-") as work:
        result = treated(spec, Path(work), (athena, swap), log)
    if stopping.asked:
        log("RUN_STOPPED", runId=spec["runId"])
        return 1
    return _put(aws, spec["resultObject"], result)


def _plan(aws: boto3.session.Session, address: str) -> PublishPlan | None:
    where = urllib.parse.urlsplit(address)
    try:
        held = aws.client("s3").get_object(Bucket=where.netloc, Key=where.path.lstrip("/"))
        return parse_publish_plan(held["Body"].read().decode())
    except (BotoCoreError, ClientError) as error:
        log("PUBLISH_PLAN_UNREAD", error=type(error).__name__)
    except SpecInvalid as invalid:
        log("PUBLISH_PLAN_UNREAD", field=str(invalid))
    return None


def _progress_put(aws: boto3.session.Session, result_object: str) -> Callable[[str], None]:
    """The round's progress goes beside its result, so the task's spec needs no new field."""
    where = urllib.parse.urlsplit(result_object)
    key = where.path.lstrip("/").removesuffix(".json") + "-progress.json"
    # Made here: a session makes clients on one thread only, and the beat is another.
    s3 = aws.client("s3")

    def put(body: str) -> None:
        s3.put_object(Bucket=where.netloc, Key=key, Body=body, ContentType="application/json")

    return put


def _open(ssm: t.Any, parameter: str) -> bool:
    try:
        ssm.get_parameter(Name=parameter)
    except ssm.exceptions.ParameterNotFound:
        return False
    return True


def _round(environ: Mapping[str, str], catalog_of: CatalogOf, stopping: Stopping) -> int:
    parameter, region = environ[RUN_PARAMETER], environ["AWS_REGION"]
    aws = boto3.session.Session(region_name=region)
    ssm = aws.client("ssm")
    try:
        answer = ssm.get_parameter(Name=parameter, WithDecryption=True)
    except ssm.exceptions.ParameterNotFound:
        log("RUN_CLOSED", parameter=parameter)
        return 1
    try:
        spec = parse_spec(answer["Parameter"]["Value"])
    except SpecInvalid as invalid:
        log("SPEC_INVALID", field=str(invalid))
        return 1
    meter = Meter.start(environ, log)
    try:
        with tempfile.TemporaryDirectory(prefix="copia-") as work:
            lake = spec["lake"]["bucketArn"].rsplit("/", 1)[-1]
            athena = Athena(aws.client("athena"), lake, f"s3tablescatalog/{lake}")
            # Stopped before the folder goes: a beat without the report would say all is queued.
            beat = Beat(
                [table["name"] for table in spec["tables"]],
                Path(work) / TARGET_REPORT,
                _progress_put(aws, spec["resultObject"]),
                functools.partial(log, runId=spec["runId"]),
            )
            try:
                result = copied(
                    spec,
                    Path(work),
                    environ,
                    (catalog_of, athena, lambda address: _plan(aws, address)),
                    (stopping, lambda: _open(ssm, parameter)),
                    beat,
                )
            finally:
                beat.stop()
    finally:
        machine = meter.stop()
    if result is None:
        if stopping.asked:
            log("RUN_STOPPED", runId=spec["runId"])
        return 1
    return _put(aws, spec["resultObject"], _measured(result, machine))


def main() -> int:
    return run(os.environ, s3_tables_catalog)


if __name__ == "__main__":
    sys.exit(main())
