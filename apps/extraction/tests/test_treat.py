from __future__ import annotations

import json
import os
import re
import signal
import typing as t
import uuid
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pyarrow as pa
import pytest
from pyiceberg.catalog import load_catalog

from conexus_extraction import entry
from conexus_extraction.contract import Lake, Read, TreatModel, TreatSpec, TreatTest
from conexus_extraction.lake.athena import Athena
from conexus_extraction.treat.treat import _measure
from tests.athena_double import AthenaDouble, Refusal
from tests.conftest import COMPANY, REGION, STATE, Aws

if t.TYPE_CHECKING:
    from dbt.artifacts.schemas.run import RunResult

BUCKET = "conexus-k3x9a0b1c2d3"
PEOPLE = (
    "select codparc as parceiro, nomeparc as nome, cast(limite as decimal(15,2)) as limite, "
    'dtcad as cadastrado_em from "bronze"."sankhya__parceiros"'
)
PER_DAY = (
    "select cadastrado_em, count(*) as parceiros, sum(limite) as limite "
    'from "silver"."parceiros" group by 1'
)


OLD_PEOPLE: dict[str, list[t.Any]] = {
    "parceiro": [9],
    "nome": ["antigo"],
    "limite": [Decimal("1.00")],
    "cadastrado_em": [date(2026, 10, 1)],
}
SALES = 'select nunota, serie, tipmov, vlr, codparc from "bronze"."sankhya__vendas"'
# U1's planted rows: the keys (4, 1) and (5, 1) repeat, every partner exists.
SALES_ROWS: dict[str, list[t.Any]] = {
    "nunota": [1, 2, 3, 4, 5, 5, 4],
    "serie": [1, 1, 1, 1, 1, 1, 1],
    "tipmov": ["V", "V", "P", "V", "V", "V", "V"],
    "vlr": [10.0, 20.0, 30.0, 40.0, 50.0, 55.0, 45.0],
    "codparc": [1, 2, 3, 1, 1, 1, 1],
}
BY_TYPE = 'select tipmov, count(*) as notas from "silver"."vendas" group by 1'
COUNTED = 'select \'\U0001f642\' as marca, count(*) as parceiros from "silver"."parceiros"'


def model(
    layer: t.Literal["silver", "gold"],
    table: str,
    sql: str,
    after: tuple[str, ...] = (),
    tests: tuple[TreatTest, ...] = (),
) -> TreatModel:
    """A model as the Hub sends it: each read of a model of `after` comes with its span."""
    reads: list[Read] = []
    for name in after:
        layer_of, table_of = name.split("__", 1)
        written = f'"{layer_of}"."{table_of}"'
        for found in re.finditer(re.escape(written), sql):
            start = len(sql[: found.start()].encode("utf-16-le")) // 2
            reads.append({"start": start, "end": start + len(written), "model": name})
    return {
        "name": f"{layer}__{table}",
        "layer": layer,
        "table": table,
        "sql": sql,
        "after": list(after),
        "tests": list(tests),
        "reads": reads,
    }


def recorded_statements(scenario: str) -> list[str]:
    recorded = (Path(__file__).parent / "recordings" / f"{scenario}.jsonl").read_text()
    return [
        json.loads(line["request"])["QueryString"]
        for line in map(json.loads, recorded.splitlines()[1:])
        if line["api"] == "StartQueryExecution"
    ]


def recorded_model_statements(scenario: str) -> list[str]:
    """T1's recorded statements, each table of a model under its candidate's name: U1 of #1673
    recorded dbt-athena sending the same statement with `alias='0n_<t>'` (treat-tests-held)."""
    return [
        re.sub(r'"(silver|gold)"\."([a-z0-9_]+)"', r'"\1"."0n_\2"', statement)
        for statement in recorded_statements(scenario)
        if "\ncreate table " in statement
    ]


def body(statement: str) -> str:
    """A statement without dbt's first line, which names the node by its generated id."""
    return statement.split("\n", 1)[1]


def counting_rows(statement: str) -> str:
    """U1 recorded dbt's default `fail_calc`, `count(*)`. A test whose query answers one row per
    bad value now sends the one that adds up each value's rows."""
    grouped = "count(*) as n_records" in statement
    composite = "group by nunota, serie having" in statement
    if not (grouped or composite):
        return statement
    rows = "case when count(*) > 0 then sum(n_records) else 0 end"
    return (
        statement.replace("count(*) as failures", f"{rows} as failures")
        .replace("count(*) != 0 as should", f"{rows} != 0 as should")
        .replace("select nunota, serie from", "select nunota, serie, count(*) as n_records from")
    )


@dataclass
class Treatment:
    aws: Aws
    athena: AthenaDouble

    def spec(self, *models: TreatModel, select: tuple[str, ...] | None = None) -> TreatSpec:
        run = str(uuid.uuid4())
        return {
            "version": 1,
            "runId": run,
            "attempt": 1,
            "companyId": COMPANY,
            "lake": {
                "bucketArn": f"arn:aws:s3tables:{REGION}:111122223333:bucket/{BUCKET}",
                "region": REGION,
            },
            "resultObject": f"s3://{STATE}/{COMPANY}/runs/{run}.json",
            "models": list(models),
            "select": list(select or (each["name"] for each in models)),
        }

    def run(self, spec: object, **variables: str) -> int:
        key = f"tratamento/{COMPANY}/{uuid.uuid4()}-1.json"
        self.aws.objects[f"{STATE}/{key}"] = json.dumps(spec)
        environ = {name: v for name, v in os.environ.items() if name != entry.RUN_PARAMETER}
        environ = {**environ, entry.TREAT_OBJECT: f"s3://{STATE}/{key}", **variables}
        return entry.run(environ, no_copy_catalog)

    def statements(self) -> list[str]:
        return [sql for sql in self.athena.statements if "\ncreate table " in sql]

    def rows(self, space: str, table: str) -> list[dict[str, object]]:
        loaded = self.athena.catalog.load_table((space, table))
        return list(loaded.scan().to_arrow().to_pylist())

    def table(self, space: str, name: str, columns: dict[str, list[t.Any]]) -> None:
        rows = pa.table(columns)
        self.athena.catalog.create_table((space, name), schema=rows.schema).append(rows)

    def tables(self, space: str) -> set[str]:
        return {name for _, name in self.athena.catalog.list_tables(space)}

    def tests_sent(self) -> list[str]:
        return [body(sql) for sql in self.athena.statements if "dbt_internal_test" in sql]


def no_copy_catalog(lake: Lake) -> dict[str, str]:
    raise AssertionError("a treatment run opens no copy catalog")


@pytest.fixture
def treat(aws: Aws, tmp_path: Path) -> Treatment:
    catalog = load_catalog(
        "lake",
        type="sql",
        uri=f"sqlite:///{tmp_path}/catalog.db",
        warehouse=f"file://{tmp_path}/warehouse",
    )
    for space in ("raw", "bronze", "silver", "gold"):
        catalog.create_namespace(space)
    people = pa.table(
        {
            "codparc": [1, 2, 3],
            "nomeparc": ["alfa peça 1", "beta peça 2", "gama peça 3"],
            "limite": [Decimal("10.00"), Decimal("20.50"), Decimal("30.25")],
            "dtcad": [date(2026, 11, 1), date(2026, 11, 1), date(2026, 11, 2)],
        }
    )
    notes = pa.table({"nunota": [1, 2], "divisor": [1, 0]})
    for name, rows in (("sankhya__parceiros", people), ("sankhya__notas", notes)):
        catalog.create_table(("bronze", name), schema=rows.schema).append(rows)
    aws.athena = AthenaDouble(catalog)
    return Treatment(aws, aws.athena)


def test_two_layers_are_built_beside_in_order_and_take_their_names(treat: Treatment) -> None:
    people = model("silver", "parceiros", PEOPLE)
    per_day = model("gold", "limite_por_dia", PER_DAY, after=(people["name"],))
    spec = treat.spec(per_day, people)

    assert treat.run(spec) == 0

    [result] = treat.aws.sent
    assert result.pop("measure")["scannedBytes"] > 0
    assert result == {
        "type": "TREAT_RESULT",
        "version": 1,
        "runId": spec["runId"],
        "attempt": 1,
        "outcome": {"kind": "COMPLETE"},
        "models": [
            {
                "name": per_day["name"],
                "status": "BUILT",
                "rows": 2,
                "bytes": published_size(treat, "gold", "limite_por_dia"),
                "tests": [],
            },
            {
                "name": people["name"],
                "status": "BUILT",
                "rows": 3,
                "bytes": published_size(treat, "silver", "parceiros"),
                "tests": [],
            },
        ],
    }
    assert treat.statements() == recorded_model_statements("treat-first-build")
    assert treat.athena.workgroups == {f"{BUCKET}-tratamento"}

    assert treat.run(treat.spec(per_day, people)) == 0

    assert treat.athena.dropped == []
    assert treat.aws.sent[1]["models"] == result["models"]
    assert len(treat.rows("gold", "limite_por_dia")) == 2
    assert (treat.tables("silver"), treat.tables("gold")) == ({"parceiros"}, {"limite_por_dia"})


def test_a_failure_in_the_middle_skips_what_reads_it_and_builds_the_rest(
    treat: Treatment,
) -> None:
    people = model("silver", "parceiros", PEOPLE)
    ratio = model(
        "silver",
        "falha",
        'select "nunota" as nota, "nunota" / "divisor" as razao from "bronze"."sankhya__notas"',
    )
    on_ratio = model("gold", "razao", 'select nota from "silver"."falha"', after=(ratio["name"],))
    per_day = model("gold", "limite_por_dia", PER_DAY, after=(people["name"],))
    treat.athena.refusals["falha"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people, ratio, on_ratio, per_day)) == 0

    [result] = treat.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["models"] == [
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "bytes": published_size(treat, "silver", "parceiros"),
            "tests": [],
        },
        {"name": ratio["name"], "status": "FAILED", "failure": "DIVISION_BY_ZERO", "line": None},
        {"name": on_ratio["name"], "status": "SKIPPED"},
        {
            "name": per_day["name"],
            "status": "BUILT",
            "rows": 2,
            "bytes": published_size(treat, "gold", "limite_por_dia"),
            "tests": [],
        },
    ]
    assert "Division" not in json.dumps(result)


@pytest.mark.parametrize(
    ("scenario", "failed", "code", "line"),
    [
        (
            "treat-cast-failed",
            model(
                "silver",
                "conversao",
                'select cast("nomeparc" as integer) as numero from "bronze"."sankhya__parceiros"',
            ),
            "INVALID_CAST_ARGUMENT",
            None,
        ),
        (
            "treat-column-missing",
            model(
                "silver",
                "sem_coluna",
                'select "coluna_que_nao_existe" from "bronze"."sankhya__parceiros"',
            ),
            "COLUMN_NOT_FOUND",
            1,
        ),
        (
            "treat-source-missing",
            model("silver", "sem_origem", 'select codigo from "bronze"."tabela_que_nao_existe"'),
            "TABLE_NOT_FOUND",
            1,
        ),
        (
            "treat-syntax-error",
            model(
                "silver",
                "sintaxe",
                'select codparc as segredo_do_sql from "bronze"."sankhya__parceiros" where where',
            ),
            "TREAT_ENGINE_FAILED",
            1,
        ),
    ],
)
def test_each_recorded_failure_gives_athenas_type_and_the_line_of_the_persons_sql(
    treat: Treatment, scenario: str, failed: TreatModel, code: str, line: int | None
) -> None:
    treat.athena.refusals[failed["table"]] = Refusal(scenario)

    assert treat.run(treat.spec(failed)) == 0

    [result] = treat.aws.sent
    assert result["models"] == [
        {"name": failed["name"], "status": "FAILED", "failure": code, "line": line}
    ]
    assert treat.statements() == recorded_model_statements(scenario)


@pytest.mark.parametrize(
    ("scenario", "athenas_words", "code", "line"),
    [
        ("treat-cast-failed", "delta peca 208", "INVALID_CAST_ARGUMENT", None),
        ("treat-syntax-error", "mismatched input", "TREAT_ENGINE_FAILED", 1),
    ],
)
def test_the_task_log_gives_the_code_and_line_and_never_athenas_words(
    treat: Treatment,
    capfd: pytest.CaptureFixture[str],
    scenario: str,
    athenas_words: str,
    code: str,
    line: int | None,
) -> None:
    """Security S41: Athena's sentence can quote a cell or the person's SQL."""
    failed = model("silver", "conversao", 'select cast("nomeparc" as integer) from "bronze"."t"')
    treat.athena.refusals["conversao"] = Refusal(scenario)
    spec = treat.spec(failed)

    assert treat.run(spec) == 0

    printed = capfd.readouterr()
    assert athenas_words not in printed.out + printed.err
    assert {
        "event": "TREAT_MODEL_FAILED",
        "runId": spec["runId"],
        "model": failed["name"],
        "code": code,
        "line": line,
    } in [json.loads(each) for each in printed.err.splitlines()]


@pytest.mark.parametrize(
    ("at", "line"),
    [("coluna_que_nao_existe", 3), ("format='parquet'", None)],
)
def test_the_line_discounts_what_dbt_puts_before_the_sql(
    treat: Treatment, at: str, line: int | None
) -> None:
    people = model("silver", "parceiros", PEOPLE)
    notes = model("silver", "notas", 'select nunota from "bronze"."sankhya__notas"')
    lines = model(
        "gold",
        "linhas",
        '\nselect parceiro,\n  coluna_que_nao_existe\nfrom "silver"."parceiros"',
        after=(people["name"], notes["name"]),
    )
    treat.athena.refusals["linhas"] = Refusal("treat-column-missing", line_of=at)

    assert treat.run(treat.spec(people, notes, lines)) == 0

    [result] = treat.aws.sent
    assert result["models"][2] == {
        "name": lines["name"],
        "status": "FAILED",
        "failure": "COLUMN_NOT_FOUND",
        "line": line,
    }


def test_a_missing_area_gives_no_athena_type(treat: Treatment) -> None:
    people = model("silver", "parceiros", PEOPLE)
    per_day = model("gold", "limite_por_dia", PER_DAY, after=(people["name"],))
    treat.athena.refusals["limite_por_dia"] = Refusal("treat-area-absent")

    assert treat.run(treat.spec(people, per_day)) == 0

    assert treat.aws.sent[0]["models"][1] == {
        "name": per_day["name"],
        "status": "FAILED",
        "failure": "TREAT_ENGINE_FAILED",
        "line": None,
    }
    assert treat.statements() == recorded_model_statements("treat-area-absent")


MATCH_TEMPLATE: TreatTest = {
    "id": "conferencia",
    "level": "BLOCK",
    "kind": "MATCH",
    "measure": {"kind": "COUNT"},
    "control": 'select count(*) from "bronze"."sankhya__parceiros" {{ env_var("HOME") }}',
}


ENV_VALUE: TreatTest = {
    "id": "tipo",
    "level": "WARN",
    "kind": "ACCEPTED_VALUES",
    "column": "nome",
    "values": ["env_var('AWS_SECRET_ACCESS_KEY')"],
}


def read_outside(end: int, after: tuple[str, ...], start: int = 0) -> list[TreatModel]:
    """A read past the end of the SQL, one of a model the reader does not name in `after`, or one
    that covers the reader's own read."""
    reader = model("gold", "limite_por_dia", PER_DAY, after=after)
    read: Read = {"start": start, "end": end, "model": "silver__parceiros"}
    return [{**reader, "reads": [*reader["reads"], read]}, model("silver", "parceiros", PEOPLE)]


@pytest.mark.parametrize(
    ("change", "variables"),
    [
        ({"models": [model("silver", "parceiros", 'select {{ env_var("HOME") }}')]}, {}),
        ({"companyId": "outra"}, {}),
        ({"select": ["silver__que_nao_veio"]}, {}),
        (
            {"models": [model("silver", "parceiros", PEOPLE, after=("silver__que_nao_veio",))]},
            {},
        ),
        ({"models": [model("silver", "parceiros", PEOPLE)] * 2}, {}),
        ({}, {entry.RUN_PARAMETER: "/conexus/copia/x/y"}),
        ({"models": [model("silver", "parceiros", PEOPLE, tests=(MATCH_TEMPLATE,))]}, {}),
        ({"models": read_outside(len(PER_DAY) + 1, ("silver__parceiros",), len(PER_DAY))}, {}),
        ({"models": read_outside(4, ())}, {}),
        ({"models": read_outside(len(PER_DAY), ("silver__parceiros",), start=1)}, {}),
        ({"models": [model("silver", "parceiros", PEOPLE, tests=(ENV_VALUE,))]}, {}),
    ],
)
def test_a_refused_specification_runs_nothing_and_is_answered(
    treat: Treatment, change: dict[str, object], variables: dict[str, str]
) -> None:
    spec = {**treat.spec(model("silver", "parceiros", PEOPLE)), **change}

    assert treat.run(spec, **variables) == 0

    assert treat.aws.sent == [
        {
            "type": "TREAT_RESULT",
            "version": 1,
            "runId": spec["runId"],
            "attempt": 1,
            "outcome": {"kind": "ERROR", "code": "TREAT_SPEC_INVALID"},
            "models": [],
        }
    ]
    assert treat.athena.statements == []


def test_a_model_whose_rows_cannot_be_counted_is_not_reported_built(treat: Treatment) -> None:
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.refuse = lambda sql: sql.startswith("SELECT count(*)")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {"name": people["name"], "status": "FAILED", "failure": "TREAT_ENGINE_FAILED", "line": None}
    ]


def test_a_task_asked_to_stop_during_the_build_sends_no_result(treat: Treatment) -> None:
    def stop(_sql: str) -> bool:
        os.kill(os.getpid(), signal.SIGTERM)
        return False

    treat.athena.refuse = stop

    assert treat.run(treat.spec(model("silver", "parceiros", PEOPLE))) == 1

    assert treat.aws.sent == []


def test_with_no_address_to_answer_the_task_only_fails(
    treat: Treatment, monkeypatch: pytest.MonkeyPatch
) -> None:
    spec = treat.spec(model("silver", "parceiros", PEOPLE))

    assert treat.run({**spec, "resultObject": None}) == 1
    treat.aws.objects.clear()
    monkeypatch.delenv(entry.RUN_PARAMETER, raising=False)
    unread = {**os.environ, entry.TREAT_OBJECT: f"s3://{STATE}/tratamento/nada.json"}
    assert entry.run(unread, no_copy_catalog) == 1
    assert entry.run(dict(os.environ), no_copy_catalog) == 1

    assert treat.aws.sent == []
    assert treat.athena.statements == []


def test_a_build_dbt_cannot_start_ends_the_run_in_engine_failed(treat: Treatment) -> None:
    first = model("gold", "um", "select 1 as um", after=("gold__dois",))
    second = model("gold", "dois", "select 2 as dois", after=("gold__um",))

    assert treat.run(treat.spec(first, second)) == 0

    assert treat.aws.sent[0]["outcome"] == {"kind": "ERROR", "code": "TREAT_ENGINE_FAILED"}
    assert treat.aws.sent[0]["models"] == []


def check(
    kind: str, id_: str, level: t.Literal["BLOCK", "WARN"] = "BLOCK", **rest: t.Any
) -> TreatTest:
    return t.cast("TreatTest", {"id": id_, "level": level, "kind": kind, **rest})


PEOPLE_TESTS = (
    check("NOT_NULL", "parceiro_existe", column="parceiro"),
    check("UNIQUE", "chave", columns=["parceiro"]),
)
# U1's tests on its parent table, over the same planted rows.
SALES_TESTS = (
    check("NOT_NULL", "nota", column="nunota"),
    check("ACCEPTED_VALUES", "tipo", column="tipmov", values=["V", "P"]),
    check(
        "RELATIONSHIP",
        "parceiro",
        "WARN",
        column="codparc",
        to={"layer": "silver", "table": "parceiros", "column": "parceiro"},
    ),
    check("UNIQUE", "chave", columns=["nunota", "serie"]),
    check(
        "MATCH",
        "soma",
        measure={"kind": "SUM", "column": "vlr"},
        control='select sum(vlr) from "bronze"."sankhya__vendas"',
    ),
)


def test_with_passing_tests_the_new_table_takes_the_name_and_nothing_is_left_beside(
    treat: Treatment,
) -> None:
    """Criterion 7, "troca"."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE, tests=PEOPLE_TESTS)

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "bytes": published_size(treat, "silver", "parceiros"),
            "tests": [
                {"id": "parceiro_existe", "outcome": "PASS"},
                {"id": "chave", "outcome": "PASS"},
            ],
        }
    ]
    assert [row["parceiro"] for row in treat.rows("silver", "parceiros")] == [1, 2, 3]
    assert treat.tables("silver") == {"parceiros"}


def test_a_model_with_no_tests_swaps(treat: Treatment) -> None:
    """Criterion 13, "sem testes"."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE)

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "bytes": published_size(treat, "silver", "parceiros"),
            "tests": [],
        }
    ]
    assert len(treat.rows("silver", "parceiros")) == 3
    assert treat.tables("silver") == {"parceiros"}


def test_a_failing_blocking_test_holds_the_table_and_skips_what_reads_it(
    treat: Treatment,
) -> None:
    """Criterion 8, "trava"; criterion 2 by U1's recording of the same tests."""
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    treat.table("silver", "parceiros", {**OLD_PEOPLE, "parceiro": [1]})
    treat.table("silver", "vendas", {"nunota": [7], "serie": [1]})
    treat.table("gold", "0n_por_tipo", {"tipmov": ["velho"], "notas": [5]})
    sales = model("silver", "vendas", SALES, tests=SALES_TESTS)
    by_type = model("gold", "por_tipo", BY_TYPE, after=(sales["name"],))

    assert treat.run(treat.spec(sales, by_type)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": sales["name"],
            "status": "HELD",
            "tests": [
                {"id": "nota", "outcome": "PASS"},
                {"id": "tipo", "outcome": "PASS"},
                {"id": "parceiro", "outcome": "FAIL", "failures": 2},
                {"id": "chave", "outcome": "FAIL", "failures": 4},
                {"id": "soma", "outcome": "PASS"},
            ],
        },
        {"name": by_type["name"], "status": "SKIPPED"},
    ]
    assert treat.rows("silver", "vendas") == [{"nunota": 7, "serie": 1}]
    assert treat.tables("silver") == {"vendas", "parceiros"}
    assert treat.tables("gold") == set()
    recorded = recorded_statements("treat-tests-held")
    assert treat.statements() == [sql for sql in recorded if "\ncreate table " in sql]
    tested = {counting_rows(body(sql)) for sql in recorded if "dbt_internal_test" in sql}
    assert len(tested) == 4
    assert tested <= set(treat.tests_sent())


@pytest.mark.parametrize(("level", "status"), [("WARN", "BUILT"), ("BLOCK", "HELD")])
def test_a_failing_warning_swaps_and_a_test_that_cannot_run_decides_at_its_level(
    treat: Treatment, level: t.Literal["BLOCK", "WARN"], status: str
) -> None:
    """Criterion 9, "avisa"; criterion 12, "só contagens"."""
    planted = {**SALES_ROWS, "tipmov": ["V", "segredo_x", "P", "segredo_x", "V", "V", "V"]}
    treat.table("bronze", "sankhya__vendas", planted)
    treat.table("silver", "vendas", {"nunota": [7], "serie": [1]})
    tests = (
        check("ACCEPTED_VALUES", "tipo", "WARN", column="tipmov", values=["V", "P", "O'Brien"]),
        check("NOT_NULL", "sem_coluna", level, column="coluna_que_nao_existe"),
    )
    sales = model("silver", "vendas", SALES, tests=tests)

    assert treat.run(treat.spec(sales)) == 0

    [result] = treat.aws.sent
    ran = [
        {"id": "tipo", "outcome": "FAIL", "failures": 2},
        {"id": "sem_coluna", "outcome": "ERROR"},
    ]
    if status == "BUILT":
        assert result["models"] == [
            {
                "name": sales["name"],
                "status": "BUILT",
                "rows": 7,
                "bytes": published_size(treat, "silver", "vendas"),
                "tests": ran,
            }
        ]
        assert len(treat.rows("silver", "vendas")) == 7
    else:
        assert result["models"] == [{"name": sales["name"], "status": "HELD", "tests": ran}]
        assert treat.rows("silver", "vendas") == [{"nunota": 7, "serie": 1}]
    assert treat.tables("silver") == {"vendas"}
    sent = json.dumps(result)
    assert "segredo" not in sent
    assert "coluna_que_nao_existe" not in sent
    assert "cannot" not in sent.lower()


def test_the_count_of_a_failing_test_is_the_rows_that_fail_not_the_bad_values(
    treat: Treatment,
) -> None:
    """Criterion 27 counts rows: here two keys repeat over five rows, and two values outside the
    accepted ones fill four."""
    planted = {
        **SALES_ROWS,
        "nunota": [1, 2, 2, 2, 3, 3, 4],
        "tipmov": ["V", "X", "X", "X", "Y", "P", "V"],
    }
    treat.table("bronze", "sankhya__vendas", planted)
    tests = (
        check("UNIQUE", "uma_coluna", "WARN", columns=["nunota"]),
        check("UNIQUE", "duas_colunas", "WARN", columns=["nunota", "serie"]),
        check("ACCEPTED_VALUES", "tipo", "WARN", column="tipmov", values=["V", "P"]),
    )

    assert treat.run(treat.spec(model("silver", "vendas", SALES, tests=tests))) == 0

    assert treat.aws.sent[0]["models"][0]["tests"] == [
        {"id": "uma_coluna", "outcome": "FAIL", "failures": 5},
        {"id": "duas_colunas", "outcome": "FAIL", "failures": 5},
        {"id": "tipo", "outcome": "FAIL", "failures": 4},
    ]


def test_the_child_reads_its_parents_new_table_in_the_same_run(treat: Treatment) -> None:
    """Criterion 10, "o filho lê o pai novo"."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE, tests=PEOPLE_TESTS)
    counted = model("gold", "contagem", COUNTED, after=(people["name"],))

    assert treat.run(treat.spec(people, counted)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["BUILT", "BUILT"]
    assert treat.rows("gold", "contagem") == [{"marca": "\U0001f642", "parceiros": 3}]

    treat.athena.catalog.drop_table(("silver", "parceiros"))
    treat.table("silver", "parceiros", OLD_PEOPLE)
    assert treat.run(treat.spec(people, counted, select=(counted["name"],))) == 0

    assert treat.aws.sent[1]["models"] == [
        {
            "name": counted["name"],
            "status": "BUILT",
            "rows": 1,
            "bytes": published_size(treat, "gold", "contagem"),
            "tests": [],
        }
    ]
    assert treat.rows("gold", "contagem") == [{"marca": "\U0001f642", "parceiros": 1}]


@pytest.mark.parametrize(
    ("level", "partners", "ended"),
    [
        ("WARN", SALES_ROWS["codparc"], {"outcome": "PASS"}),
        ("BLOCK", SALES_ROWS["codparc"], {"outcome": "PASS"}),
        ("WARN", [1, 2, 3, 9, 9, 1, 1], {"outcome": "FAIL", "failures": 2}),
    ],
)
def test_on_a_first_treatment_a_relationship_reads_the_table_the_run_builds(
    treat: Treatment,
    level: t.Literal["BLOCK", "WARN"],
    partners: list[int],
    ended: dict[str, object],
) -> None:
    treat.table("bronze", "sankhya__vendas", {**SALES_ROWS, "codparc": partners})
    to = {"layer": "silver", "table": "parceiros", "column": "parceiro"}
    related = check("RELATIONSHIP", "parceiro", level, column="codparc", to=to)
    sales = model("silver", "vendas", SALES, tests=(related,))
    people = model("silver", "parceiros", PEOPLE)

    assert treat.run(treat.spec(sales, people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": sales["name"],
            "status": "BUILT",
            "rows": 7,
            "bytes": published_size(treat, "silver", "vendas"),
            "tests": [{"id": "parceiro", **ended}],
        },
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "bytes": published_size(treat, "silver", "parceiros"),
            "tests": [],
        },
    ]


def test_a_relationship_to_a_model_the_run_does_not_build_reads_the_published_table(
    treat: Treatment,
) -> None:
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    treat.table("silver", "parceiros", OLD_PEOPLE)
    to = {"layer": "silver", "table": "parceiros", "column": "parceiro"}
    related = check("RELATIONSHIP", "parceiro", "WARN", column="codparc", to=to)
    sales = model("silver", "vendas", SALES, tests=(related,))
    people = model("silver", "parceiros", PEOPLE)

    assert treat.run(treat.spec(sales, people, select=(sales["name"],))) == 0

    assert treat.aws.sent[0]["models"][0]["tests"] == [
        {"id": "parceiro", "outcome": "FAIL", "failures": 7}
    ]


def test_a_child_of_a_parent_whose_swap_failed_is_skipped_and_leaves_no_candidate(
    treat: Treatment,
) -> None:
    """Criteria 10 and 11, "troca pela metade"."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    treat.table("gold", "contagem", {"marca": ["antes"], "parceiros": [1]})
    people = model("silver", "parceiros", PEOPLE)
    counted = model("gold", "contagem", COUNTED, after=(people["name"],))
    treat.athena.refuse_rename.add(("0n_parceiros", "parceiros"))

    assert treat.run(treat.spec(counted, people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {"name": counted["name"], "status": "SKIPPED"},
        {
            "name": people["name"],
            "status": "FAILED",
            "failure": "TREAT_SWAP_FAILED",
            "line": None,
        },
    ]
    assert treat.rows("silver", "parceiros")[0]["nome"] == "antigo"
    assert treat.rows("gold", "contagem") == [{"marca": "antes", "parceiros": 1}]
    assert (treat.tables("silver"), treat.tables("gold")) == ({"parceiros"}, {"contagem"})


def related_to(
    table: str, column: str, of: str, level: t.Literal["BLOCK", "WARN"] = "BLOCK"
) -> TreatTest:
    to = {"layer": "silver", "table": table, "column": column}
    return check("RELATIONSHIP", f"existe_em_{table}", level, column=of, to=to)


REFUSED_NAMES = check("ACCEPTED_VALUES", "nomes", column="nome", values=["ninguem"])


@pytest.mark.parametrize("published", [True, False], ids=["published", "first_treatment"])
@pytest.mark.parametrize(("level", "child"), [("BLOCK", "HELD"), ("WARN", "BUILT")])
def test_a_child_is_published_only_with_the_parent_its_blocking_relationship_checks(
    treat: Treatment, published: bool, level: t.Literal["BLOCK", "WARN"], child: str
) -> None:
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    if published:
        treat.table("silver", "parceiros", OLD_PEOPLE)
        treat.table("silver", "vendas", {"nunota": [7], "serie": [1]})
    related = related_to("parceiros", "parceiro", "codparc", level)
    sales = model("silver", "vendas", SALES, tests=(related,))
    people = model("silver", "parceiros", PEOPLE, tests=(REFUSED_NAMES,))

    assert treat.run(treat.spec(sales, people)) == 0

    [first, second] = treat.aws.sent[0]["models"]
    assert (first["status"], second["status"]) == (child, "HELD")
    assert first["tests"] == [{"id": related["id"], "outcome": "PASS"}]
    if child == "BUILT":
        assert len(treat.rows("silver", "vendas")) == 7
    elif published:
        assert treat.rows("silver", "vendas") == [{"nunota": 7, "serie": 1}]
        assert treat.tables("silver") == {"vendas", "parceiros"}
    else:
        assert treat.tables("silver") == set()


def test_what_waits_for_a_held_parent_holds_what_relates_to_it_and_skips_what_reads_it(
    treat: Treatment,
) -> None:
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    sales = model(
        "silver", "vendas", SALES, tests=(related_to("parceiros", "parceiro", "codparc"),)
    )
    people = model("silver", "parceiros", PEOPLE, tests=(REFUSED_NAMES,))
    codes = model(
        "gold",
        "codigos",
        'select codparc as codigo from "bronze"."sankhya__parceiros"',
        tests=(related_to("vendas", "codparc", "codigo"),),
    )
    by_type = model("gold", "por_tipo", BY_TYPE, after=(sales["name"],))

    assert treat.run(treat.spec(codes, by_type, sales, people)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == [
        "HELD",
        "SKIPPED",
        "HELD",
        "HELD",
    ]
    assert (treat.tables("silver"), treat.tables("gold")) == (set(), set())


def test_a_child_waits_for_a_parent_whose_swap_failed(treat: Treatment) -> None:
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    treat.table("silver", "parceiros", OLD_PEOPLE)
    sales = model(
        "silver", "vendas", SALES, tests=(related_to("parceiros", "parceiro", "codparc"),)
    )
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.refuse_rename.add(("0n_parceiros", "parceiros"))

    assert treat.run(treat.spec(sales, people)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["HELD", "FAILED"]
    assert treat.tables("silver") == {"parceiros"}


@pytest.mark.parametrize("order", [(0, 1), (1, 0)])
@pytest.mark.parametrize(
    ("tests", "ended"), [((REFUSED_NAMES,), "HELD"), ((), "BUILT")], ids=["one_fails", "both_pass"]
)
def test_tables_that_relate_to_each_other_are_published_together_or_not_at_all(
    treat: Treatment, order: tuple[int, int], tests: tuple[TreatTest, ...], ended: str
) -> None:
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    sales = model(
        "silver", "vendas", SALES, tests=(related_to("parceiros", "parceiro", "codparc"),)
    )
    people = model(
        "silver",
        "parceiros",
        PEOPLE,
        tests=(related_to("vendas", "codparc", "parceiro"), *tests),
    )
    models = (sales, people)

    assert treat.run(treat.spec(models[order[0]], models[order[1]])) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == [ended, ended]


def test_a_table_that_relates_to_itself_waits_for_no_other(treat: Treatment) -> None:
    itself = related_to("parceiros", "parceiro", "parceiro")
    people = model("silver", "parceiros", PEOPLE, tests=(itself,))

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "BUILT"


def test_a_refused_drop_after_a_good_swap_is_built_and_the_next_run_drops_it(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    """Criterion 11, "troca pela metade"."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.refuse = lambda sql: sql.startswith("DROP TABLE IF EXISTS `0v_")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "BUILT"
    assert '"event": "TREAT_SWAP_DROP_FAILED"' in capfd.readouterr().err
    assert treat.tables("silver") == {"parceiros", "0v_parceiros"}

    treat.athena.refuse = lambda _sql: False
    held = model("silver", "parceiros", PEOPLE, tests=(check("NOT_NULL", "x", column="nada"),))
    assert treat.run(treat.spec(held)) == 0

    assert treat.aws.sent[1]["models"][0]["status"] == "HELD"
    assert treat.tables("silver") == {"parceiros"}
    assert len(treat.rows("silver", "parceiros")) == 3


def test_a_table_left_aside_by_a_task_that_died_between_renames_comes_back_first(
    treat: Treatment,
) -> None:
    """Criterion 11, "troca pela metade"."""
    treat.table("silver", "0v_parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.refusals["parceiros"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "FAILED"
    assert treat.rows("silver", "parceiros")[0]["nome"] == "antigo"
    assert treat.tables("silver") == {"parceiros"}


def test_model_and_test_results_are_told_apart_by_kind_and_owner_not_by_name(
    treat: Treatment,
) -> None:
    """Criterion 11, "nomes parecidos"."""
    treat.table("bronze", "sankhya__vendas", SALES_ROWS)
    notes = model("silver", "notas", SALES, tests=(check("NOT_NULL", "nota", column="nunota"),))
    items = model(
        "silver",
        "notas_itens",
        SALES,
        tests=(check("UNIQUE", "chave", columns=["nunota", "serie"]),),
    )
    named_like_a_test = model("silver", "notas_itens__chave", SALES)

    assert treat.run(treat.spec(notes, items, named_like_a_test)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": notes["name"],
            "status": "BUILT",
            "rows": 7,
            "bytes": published_size(treat, "silver", "notas"),
            "tests": [{"id": "nota", "outcome": "PASS"}],
        },
        {
            "name": items["name"],
            "status": "HELD",
            "tests": [{"id": "chave", "outcome": "FAIL", "failures": 4}],
        },
        {
            "name": named_like_a_test["name"],
            "status": "BUILT",
            "rows": 7,
            "bytes": published_size(treat, "silver", "notas_itens__chave"),
            "tests": [],
        },
    ]


def test_the_swap_renames_the_version_it_read_and_a_stale_one_is_refused(treat: Treatment) -> None:
    """Criterion 7: both renames carry the token `GetTable` answered (the optimistic lock)."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE)

    assert treat.run(treat.spec(people)) == 0

    token = treat.athena.token()
    assert treat.athena.renames == [
        ("parceiros", "0v_parceiros", token),
        ("0n_parceiros", "parceiros", token),
    ]
    assert (
        treat.athena.rename_table("silver", "parceiros", "0v_x", "outra-versao")[0]["status"] == 409
    )


def test_a_second_rename_whose_reply_was_lost_is_a_swap_that_happened(treat: Treatment) -> None:
    """Criterion 11: the replay finds the candidate gone and the new table standing."""
    treat.table("silver", "parceiros", OLD_PEOPLE)
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.lose_reply.add(("0n_parceiros", "parceiros"))

    assert treat.run(treat.spec(people)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["BUILT"]
    assert treat.rows("silver", "parceiros")[0]["nome"] != "antigo"
    assert treat.tables("silver") == {"parceiros"}


def published_size(treat: Treatment, layer: str, table: str) -> int:
    snapshot = treat.athena.catalog.load_table((layer, table)).current_snapshot()
    assert snapshot is not None and snapshot.summary is not None
    size = snapshot.summary["total-files-size"]
    assert size is not None
    return int(size)


def test_the_size_of_each_built_table(treat: Treatment) -> None:
    people = model("silver", "parceiros", PEOPLE)
    per_day = model("gold", "limite_por_dia", PER_DAY, after=(people["name"],))

    assert treat.run(treat.spec(per_day, people)) == 0

    [result] = treat.aws.sent
    assert result["models"] == [
        {
            "name": per_day["name"],
            "status": "BUILT",
            "rows": 2,
            "bytes": published_size(treat, "gold", "limite_por_dia"),
            "tests": [],
        },
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "bytes": published_size(treat, "silver", "parceiros"),
            "tests": [],
        },
    ]


def test_the_run_says_what_it_read_and_the_engine_time(treat: Treatment) -> None:
    assert treat.run(treat.spec(model("silver", "parceiros", PEOPLE))) == 0

    [result] = treat.aws.sent
    assert result["measure"]["scannedBytes"] >= 0
    assert result["measure"]["engineMs"] > 0


def test_the_measure_sums_what_dbt_and_the_task_read() -> None:
    node = SimpleNamespace(adapter_response={"data_scanned_in_bytes": 10}, execution_time=1.5)
    test = SimpleNamespace(adapter_response={}, execution_time=0.25)
    athena = SimpleNamespace(scanned_bytes=5, engine_ms=100)

    measure = _measure(t.cast("list[RunResult]", [node, test]), t.cast("Athena", athena))

    assert measure == {"scannedBytes": 15, "engineMs": 1850}


def test_size_unread_keeps_the_model_built(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    people = model("silver", "parceiros", PEOPLE)
    treat.athena.refuse = lambda sql: "$snapshots" in sql

    assert treat.run(treat.spec(people)) == 0

    [result] = treat.aws.sent
    assert result["models"] == [
        {"name": people["name"], "status": "BUILT", "rows": 3, "bytes": None, "tests": []}
    ]
    printed = capfd.readouterr()
    lines = [json.loads(each) for each in printed.err.splitlines() if each.startswith("{")]
    unread = [line for line in lines if line.get("event") == "LAKE_SIZE_UNREAD"]
    assert len(unread) == 1
    assert unread[0]["area"] == "silver"
    assert unread[0]["table"] == "parceiros"
    assert "error" in unread[0]
