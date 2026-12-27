from __future__ import annotations

import functools
import json
import re
import typing as t
from collections.abc import Callable
from pathlib import Path

from botocore.exceptions import BotoCoreError, ClientError

from conexus_extraction.contract import (
    Complete,
    Match,
    ModelEnd,
    ReplyAddress,
    RunMeasure,
    TestEnd,
    TreatError,
    TreatModel,
    TreatResult,
    TreatSpec,
    TreatTest,
    Unique,
    checked_treat,
)
from conexus_extraction.lake.athena import Athena, UpdateFailed, size_of
from conexus_extraction.treat.swap import FAILURES, Swap, SwapFailed, candidate

if t.TYPE_CHECKING:
    from dbt.artifacts.schemas.run import RunResult
    from dbt.cli.main import dbtRunnerResult

CATALOG = "lago"
PROJECT_NAME = "conexus_tratamento"
# The lines dbt-athena 1.11.2 sends to Athena before a model's first line of SQL: its comment, the
# seven of `create table ... as` and the one the `config` call leaves; each `depends_on` adds one.
LINES_BEFORE_THE_SQL = 9
ATHENA_CODE = re.compile(r"([A-Z][A-Z_]{2,63}):")
ATHENA_LINE = re.compile(r"line (\d+):\d+")
ENGINE_FAILED: t.Final = "TREAT_ENGINE_FAILED"
SWAP_FAILED: t.Final = "TREAT_SWAP_FAILED"
SEVERITY = {"BLOCK": "error", "WARN": "warn"}
# dbt's `warn` is a failing test of severity warn; a test that did not run proves nothing (F6).
OUTCOMES: dict[str, t.Literal["PASS", "FAIL"]] = {"pass": "PASS", "fail": "FAIL", "warn": "FAIL"}
# A test's `failures` is the rows that fail. dbt counts the rows its query answers, and a uniqueness
# query or `accepted_values` answers one per bad value, with that value's rows in `n_records`. The
# `case` is dbt's: a bare `sum` of no rows is null, which it refuses (docs, `fail_calc`).
ROWS_OF_EACH_VALUE = "case when count(*) > 0 then sum(n_records) else 0 end"
ONE_ROW_PER_VALUE = frozenset({"unique", "accepted_values"})
# The areas are the lake recipe's, and the treatment role may create none: dbt must not try.
MACROS = {
    "generate_schema_name": (
        "{% macro generate_schema_name(custom_schema_name, node) -%}\n"
        "  {{ custom_schema_name | trim }}\n"
        "{%- endmacro %}\n"
    ),
    "athena__create_schema": ("{% macro athena__create_schema(relation) -%}\n{%- endmacro %}\n"),
}

Log = Callable[..., None]
Verdict = t.Literal["SWAP", "HELD", "SKIPPED", "FAILED"]


def database_of(bucket: str) -> str:
    return f"s3tablescatalog/{bucket}"


def workgroup_of(bucket: str) -> str:
    return f"{bucket}-tratamento"


def _settings(region: str, bucket: str) -> dict[str, object]:
    """JSON, which dbt reads as YAML, so no value needs quoting."""
    database = database_of(bucket)
    profile = {
        "type": "athena",
        "region_name": region,
        "database": database,
        "schema": "silver",
        "work_group": workgroup_of(bucket),
        "threads": 1,
    }
    catalog = {
        "name": CATALOG,
        "type": "s3_tables",
        "table_format": "iceberg",
        "config": {"athena": {"catalog_database": database, "file_format": "parquet"}},
    }
    return {
        "dbt_project.yml": {
            "name": PROJECT_NAME,
            "version": "1.0",
            "profile": "conexus",
            "model-paths": ["models"],
            "macro-paths": ["macros"],
            "flags": {"use_catalogs_v2": True},
        },
        "catalogs.yml": {"catalogs": [catalog]},
        "profiles.yml": {"conexus": {"target": "prod", "outputs": {"prod": profile}}},
    }


def _spliced(model: TreatModel, rebuilt: t.Mapping[str, TreatModel]) -> str:
    """Each read of a model rebuilt in the run names its candidate; the spans are the Hub
    parser's positions, which equal UTF-16 units for every SQL the Hub accepts."""
    units = model["sql"].encode("utf-16-le")
    parts, at = [], 0
    for read in sorted(model["reads"], key=lambda read: read["start"]):
        parent = rebuilt.get(read["model"])
        if parent is not None:
            parts += [units[2 * at : 2 * read["start"]].decode("utf-16-le")]
            parts += [f'"{parent["layer"]}"."{candidate(parent["table"])}"']
            at = read["end"]
    return "".join([*parts, units[2 * at :].decode("utf-16-le")])


def _model_file(model: TreatModel, rebuilt: t.Mapping[str, TreatModel]) -> str:
    config = (
        f"{{{{ config(materialized='table', catalog_name='{CATALOG}', "
        f"schema='{model['layer']}', alias='{candidate(model['table'])}') }}}}"
    )
    depends = [f"-- depends_on: {{{{ ref('{name}') }}}}" for name in model["after"]]
    return "\n".join([config, *depends, _spliced(model, rebuilt)]) + "\n"


def _rebuilt(spec: TreatSpec) -> dict[str, TreatModel]:
    models = {model["name"]: model for model in spec["models"]}
    return {name: models[name] for name in spec["select"]}


def _rebuilt_at(layer: str, table: str, rebuilt: t.Mapping[str, TreatModel]) -> str | None:
    for name, model in rebuilt.items():
        if (model["layer"], model["table"]) == (layer, table):
            return name
    return None


def _target(layer: str, table: str, rebuilt: t.Mapping[str, TreatModel]) -> str:
    """The table a relationship checks against: the one the run builds, by `ref` so dbt tests
    after building it, or else the published one."""
    name = _rebuilt_at(layer, table, rebuilt)
    return f'"{layer}"."{table}"' if name is None else f"ref('{name}')"


def _generic(
    test: TreatTest, rebuilt: t.Mapping[str, TreatModel]
) -> tuple[str, str, dict[str, object]] | None:
    """dbt's own test, its column and its arguments (`generic_test_sql/*.sql`, dbt-core 1.12.7)."""
    if test["kind"] == "NOT_NULL":
        return "not_null", test["column"], {}
    if test["kind"] == "UNIQUE" and len(test["columns"]) == 1:
        return "unique", test["columns"][0], {}
    if test["kind"] == "ACCEPTED_VALUES":
        quoted = [value.replace("'", "''") for value in test["values"]]
        return "accepted_values", test["column"], {"values": quoted}
    if test["kind"] == "RELATIONSHIP":
        to = test["to"]
        target = _target(to["layer"], to["table"], rebuilt)
        return "relationships", test["column"], {"to": target, "field": to["column"]}
    return None


def _singular(test: Unique | Match, model: str) -> str:
    """A multi-column `UNIQUE`, one row per repeated key, or a `MATCH`; the `ref` ties the test
    to its model and reads the candidate."""
    config = f"severity='{SEVERITY[test['level']]}'"
    built = f"{{{{ ref('{model}') }}}}"
    if test["kind"] == "UNIQUE":
        config += f", fail_calc='{ROWS_OF_EACH_VALUE}'"
        key = ", ".join(test["columns"])
        query = (
            f"select {key}, count(*) as n_records from {built} group by {key} having count(*) > 1"
        )
    else:
        measure = test["measure"]
        counted = "count(*)" if measure["kind"] == "COUNT" else f'sum("{measure["column"]}")'
        query = (
            f"select 1 as failures from (select {counted} as measure from {built}) m\n"
            f"where m.measure is distinct from (\n{test['control']}\n)"
        )
    return f"{{{{ config({config}) }}}}\n{query}\n"


def _schema_file(
    models: list[TreatModel], rebuilt: t.Mapping[str, TreatModel]
) -> dict[str, object]:
    """JSON, which dbt reads as YAML: each generic test named `<model>__<id>`."""
    described = []
    for model in models:
        columns: dict[str, list[object]] = {}
        for test in model["tests"]:
            generic = _generic(test, rebuilt)
            if generic is not None:
                kind, column, arguments = generic
                named = {"name": f"{model['name']}__{test['id']}"}
                config = {"severity": SEVERITY[test["level"]]}
                if kind in ONE_ROW_PER_VALUE:
                    config["fail_calc"] = ROWS_OF_EACH_VALUE
                given = {"arguments": arguments} if arguments else {}
                columns.setdefault(column, []).append({kind: {**named, **given, "config": config}})
        listed = [{"name": name, "data_tests": tests} for name, tests in columns.items()]
        described.append({"name": model["name"], "columns": listed})
    return {"version": 2, "models": described}


def _write_project(spec: TreatSpec, project: Path) -> None:
    bucket = spec["lake"]["bucketArn"].rsplit("/", 1)[-1]
    for name, content in _settings(spec["lake"]["region"], bucket).items():
        (project / name).write_text(json.dumps(content))
    (project / "macros").mkdir()
    for name, text in MACROS.items():
        (project / "macros" / f"{name}.sql").write_text(text)
    rebuilt = _rebuilt(spec)
    (project / "tests").mkdir()
    for model in spec["models"]:
        folder = project / "models" / model["layer"]
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{model['name']}.sql").write_text(_model_file(model, rebuilt))
        for test in model["tests"]:
            if _generic(test, rebuilt) is None and (
                test["kind"] == "UNIQUE" or test["kind"] == "MATCH"
            ):
                singular = project / "tests" / f"{model['name']}__{test['id']}.sql"
                singular.write_text(_singular(test, model["name"]))
    for layer in ("silver", "gold"):
        layered = [model for model in spec["models"] if model["layer"] == layer]
        if layered:
            (project / "models" / layer / "schema.yml").write_text(
                json.dumps(_schema_file(layered, rebuilt))
            )


def _failure_of(message: str, model: TreatModel) -> tuple[str, int | None]:
    # dbt names the model on the first line and gives the engine's words on the second; Athena's
    # refusal of a statement it never runs is one line.
    lines = message.split("\n")
    said = lines[min(1, len(lines) - 1)].strip()
    code = ATHENA_CODE.match(said)
    at = ATHENA_LINE.search(said)
    line = None
    if at is not None:
        own = int(at.group(1)) - LINES_BEFORE_THE_SQL - len(model["after"])
        if 1 <= own <= len(model["sql"].split("\n")):
            line = own
    return ENGINE_FAILED if code is None else code.group(1), line


def _built(spec: TreatSpec, project: Path) -> dbtRunnerResult:
    # dbt takes about a second to import, which a copy run must not pay.
    from dbt.cli.main import dbtRunner

    folders = ["--project-dir", str(project), "--profiles-dir", str(project)]
    outputs = ["--target-path", str(project / "target"), "--log-path", str(project / "logs")]
    # dbt prints Athena's error sentence, which can quote a cell (security S41): the task's log
    # holds only the task's own lines.
    quiet = ["--no-send-anonymous-usage-stats", "--no-version-check", "--log-level", "none"]
    return dbtRunner().invoke([*quiet, "build", "--select", *spec["select"], *folders, *outputs])


def _rows(athena: Athena, model: TreatModel) -> int:
    return athena.number(f'SELECT count(*) FROM "{model["layer"]}"."{model["table"]}"')


def _checked_against(model: TreatModel, rebuilt: t.Mapping[str, TreatModel]) -> set[str]:
    """The models of the run that a blocking relationship of this one checks against. A warning
    blocks nothing, as in dbt."""
    targets = {
        _rebuilt_at(test["to"]["layer"], test["to"]["table"], rebuilt)
        for test in model["tests"]
        if test["kind"] == "RELATIONSHIP" and test["level"] == "BLOCK"
    }
    return {name for name in targets if name is not None}


def _alone(model: TreatModel, node: RunResult | None, tests: list[TestEnd]) -> Verdict:
    """What the model's own build and tests say, before what it depends on."""
    if node is None or node.status == "skipped":
        return "SKIPPED"
    if node.status != "success":
        return "FAILED"
    level = {test["id"]: test["level"] for test in model["tests"]}
    if any(end["outcome"] != "PASS" and level[end["id"]] == "BLOCK" for end in tests):
        return "HELD"
    return "SWAP"


def _decided(
    rebuilt: t.Mapping[str, TreatModel], verdicts: t.Mapping[str, Verdict]
) -> dict[str, Verdict]:
    """The one rule of the swap: a model built, no blocking test that failed or did not run,
    every model it reads in this run swapped, and every model of this run that it is checked
    against swapped too. One that reads an unswapped model is skipped; one that was tested
    against it is held. Settled to a fixed point, so tables that relate to each other swap
    together or not at all."""
    decided = dict(verdicts)
    changed = True
    while changed:
        changed = False
        for name, verdict in decided.items():
            model = rebuilt[name]
            reads = (parent for parent in model["after"] if parent in rebuilt)
            if verdict != "SKIPPED" and any(decided[parent] != "SWAP" for parent in reads):
                decided[name], changed = "SKIPPED", True
            elif verdict == "SWAP" and any(
                decided[target] != "SWAP" for target in _checked_against(model, rebuilt)
            ):
                decided[name], changed = "HELD", True
    return decided


def _end(
    model: TreatModel,
    decided: Verdict,
    node: RunResult | None,
    tests: list[TestEnd],
    lake: tuple[Athena, Swap],
    log: Log,
) -> ModelEnd:
    athena, swap = lake
    name, layer, table = model["name"], model["layer"], model["table"]
    if decided != "SWAP":
        swap.discarded(layer, table, log)
    if decided == "SKIPPED":
        return {"name": name, "status": "SKIPPED"}
    if decided == "HELD":
        failed = ",".join(end["id"] for end in tests if end["outcome"] != "PASS")
        log("TREAT_HELD", model=name, tests=failed)
        return {"name": name, "status": "HELD", "tests": tests}
    if decided == "FAILED":
        assert node is not None
        code, line = _failure_of(node.message or "", model)
        log("TREAT_MODEL_FAILED", model=name, code=code, line=line)
        return {"name": name, "status": "FAILED", "failure": code, "line": line}
    try:
        swap.swapped(layer, table, log)
    except SwapFailed as error:
        log("TREAT_SWAP_FAILED", model=name, error=str(error))
        swap.discarded(layer, table, log)
        return {"name": name, "status": "FAILED", "failure": SWAP_FAILED, "line": None}
    log("TREAT_SWAPPED", model=name)
    try:
        rows = _rows(athena, model)
    except (UpdateFailed, BotoCoreError, ClientError) as error:
        log("TREAT_COUNT_FAILED", model=name, error=type(error).__name__)
        return {"name": name, "status": "FAILED", "failure": ENGINE_FAILED, "line": None}
    return {
        "name": name,
        "status": "BUILT",
        "rows": rows,
        "bytes": size_of(athena, layer, table, log),
        "tests": tests,
    }


def _test_end(test: TreatTest, node: RunResult | None) -> TestEnd:
    outcome = None if node is None else OUTCOMES.get(str(node.status))
    if outcome == "PASS":
        return {"id": test["id"], "outcome": "PASS"}
    if outcome == "FAIL" and node is not None and node.failures:
        return {"id": test["id"], "outcome": "FAIL", "failures": node.failures}
    return {"id": test["id"], "outcome": "ERROR"}


def _owner(node: RunResult) -> str | None:
    """The model a test checks: dbt attaches a generic test to it, and a singular one depends on
    it alone through its `ref` (`artifacts/resources/v1/generic_test.py:30`)."""
    attached = getattr(node.node, "attached_node", None)
    if attached:
        return str(attached)
    nodes: list[str] = getattr(node.node.depends_on, "nodes", [])
    return nodes[0] if len(nodes) == 1 else None


def _in_order(rebuilt: t.Mapping[str, TreatModel]) -> list[str]:
    """The run's models, each after the ones it reads or is checked against."""
    order: list[str] = []
    seen: set[str] = set()

    def visit(name: str) -> None:
        if name in seen:
            return
        seen.add(name)
        model = rebuilt[name]
        for parent in [*model["after"], *sorted(_checked_against(model, rebuilt))]:
            if parent in rebuilt:
                visit(parent)
        order.append(name)

    for name in rebuilt:
        visit(name)
    return order


def _measure(nodes: t.Iterable[RunResult], athena: Athena) -> RunMeasure:
    """What the run read and how long the engine took: dbt's own figures for each model and test
    (`adapter_response.data_scanned_in_bytes`, `execution_time`), plus the statements the task
    ran itself, as Athena said of them."""
    scanned = athena.scanned_bytes
    milliseconds = athena.engine_ms
    for node in nodes:
        scanned += node.adapter_response.get("data_scanned_in_bytes") or 0
        milliseconds += round(node.execution_time * 1000)
    return {"scannedBytes": scanned, "engineMs": milliseconds}


def _result(
    address: ReplyAddress | TreatSpec,
    outcome: Complete | TreatError,
    models: list[ModelEnd],
    measure: RunMeasure | None = None,
) -> TreatResult:
    result: TreatResult = {
        "type": "TREAT_RESULT",
        "version": 1,
        "runId": address["runId"],
        "attempt": address["attempt"],
        "outcome": outcome,
        "models": models,
    }
    if measure is not None:
        result["measure"] = measure
    return checked_treat(result)


def refused(address: ReplyAddress) -> TreatResult:
    return _result(address, {"kind": "ERROR", "code": "TREAT_SPEC_INVALID"}, [])


def treated(spec: TreatSpec, project: Path, lake: tuple[Athena, Swap], log: Log) -> TreatResult:
    from dbt.artifacts.resources.types import NodeType
    from dbt.artifacts.schemas.run import RunExecutionResult

    log = functools.partial(log, runId=spec["runId"])
    models = {model["name"]: model for model in spec["models"]}
    for name in spec["select"]:
        try:
            lake[1].recovered(models[name]["layer"], models[name]["table"])
        except FAILURES as error:
            log("TREAT_SWAP_RECOVERY_FAILED", model=name, error=type(error).__name__)
    _write_project(spec, project)
    done = _built(spec, project)
    if not isinstance(done.result, RunExecutionResult):
        log("TREAT_ENGINE_FAILED", error=type(done.exception).__name__)
        return _result(spec, {"kind": "ERROR", "code": ENGINE_FAILED}, [])
    built = {
        node.node.unique_id: node
        for node in done.result.results
        if node.node.resource_type == NodeType.Model
    }
    checked: dict[tuple[str, str], RunResult] = {}
    for node in done.result.results:
        owner = _owner(node) if node.node.resource_type == NodeType.Test else None
        if owner in built:
            checked[built[owner].node.name, node.node.name] = node
    ran = {node.node.name: node for node in built.values()}
    rebuilt = _rebuilt(spec)
    tests = {
        name: [
            _test_end(test, checked.get((name, f"{name}__{test['id']}"))) for test in model["tests"]
        ]
        for name, model in rebuilt.items()
    }
    alone = {name: _alone(model, ran.get(name), tests[name]) for name, model in rebuilt.items()}
    decided = _decided(rebuilt, alone)
    ends: dict[str, ModelEnd] = {}
    for name in _in_order(rebuilt):
        ends[name] = _end(rebuilt[name], decided[name], ran.get(name), tests[name], lake, log)
        if decided[name] == "SWAP" and ends[name]["status"] != "BUILT":
            decided = _decided(rebuilt, {**decided, name: "FAILED"})
    return _result(
        spec,
        {"kind": "COMPLETE"},
        [ends[name] for name in spec["select"]],
        _measure(done.result.results, lake[0]),
    )
