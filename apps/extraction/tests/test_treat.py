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

import pyarrow as pa
import pytest
from pyiceberg.catalog import load_catalog

from conexus_extraction import entry
from conexus_extraction.contract import Lake, Read, TreatModel, TreatSpec, TreatTest
from tests.athena_double import AthenaDouble, Refusal
from tests.conftest import COMPANY, REGION, STATE, Aws

BUCKET = "conexus-k3x9a0b1c2d3"
PEOPLE = (
    "select codparc as parceiro, nomeparc as nome, cast(limite as decimal(15,2)) as limite, "
    'dtcad as cadastrado_em from "current"."sankhya_parceiros"'
)
PER_DAY = (
    "select cadastrado_em, count(*) as parceiros, sum(limite) as limite "
    'from "tratado"."parceiros" group by 1'
)


OLD_PEOPLE: dict[str, list[t.Any]] = {
    "parceiro": [9],
    "nome": ["antigo"],
    "limite": [Decimal("1.00")],
    "cadastrado_em": [date(2026, 10, 1)],
}
SALES = 'select nunota, serie, tipmov, vlr, codparc from "current"."sankhya_vendas"'
# U1's planted rows: the keys (4, 1) and (5, 1) repeat, every partner exists.
SALES_ROWS: dict[str, list[t.Any]] = {
    "nunota": [1, 2, 3, 4, 5, 5, 4],
    "serie": [1, 1, 1, 1, 1, 1, 1],
    "tipmov": ["V", "V", "P", "V", "V", "V", "V"],
    "vlr": [10.0, 20.0, 30.0, 40.0, 50.0, 55.0, 45.0],
    "codparc": [1, 2, 3, 1, 1, 1, 1],
}
BY_TYPE = 'select tipmov, count(*) as notas from "tratado"."vendas" group by 1'
COUNTED = 'select \'\U0001f642\' as marca, count(*) as parceiros from "tratado"."parceiros"'


TAGS = "context.iam.principalTags"


def company_clause(company: str = COMPANY) -> str:
    """The Hub's `conditionOf(company, COMPANY)`, as `lake-grants.test.ts` writes it."""
    return f'{TAGS}.hasTag("conexus-empresa") && {TAGS}.getTag("conexus-empresa") == "{company}"'


COMPANY_MARK = company_clause()
PERSON_MARK = (
    f'{COMPANY_MARK} && {TAGS}.hasTag("conexus-leitor") && '
    f'{TAGS}.getTag("conexus-leitor") == "Pessoa000000000000000000000001"'
)
TEAM_MARK = f'{COMPANY_MARK} && {TAGS}.hasTag("conexus-g-Compras0000000000000000000001")'
MANAGERS_MARK = f'{COMPANY_MARK} && {TAGS}.hasTag("conexus-gestor")'
MARKS = (COMPANY_MARK, PERSON_MARK)


def model(
    layer: t.Literal["tratado", "negocio"],
    table: str,
    sql: str,
    after: tuple[str, ...] = (),
    tests: tuple[TreatTest, ...] = (),
    marks: tuple[str, ...] = (),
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
        "marks": list(marks),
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
        re.sub(r'"(tratado|negocio)"\."([a-z0-9_]+)"', r'"\1"."0n_\2"', statement)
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
    for space in ("raw", "current", "tratado", "negocio"):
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
    for name, rows in (("sankhya_parceiros", people), ("sankhya_notas", notes)):
        catalog.create_table(("current", name), schema=rows.schema).append(rows)
    aws.athena = AthenaDouble(catalog)
    return Treatment(aws, aws.athena)


def test_two_layers_are_built_beside_in_order_and_take_their_names(treat: Treatment) -> None:
    people = model("tratado", "parceiros", PEOPLE)
    per_day = model("negocio", "limite_por_dia", PER_DAY, after=(people["name"],))
    spec = treat.spec(per_day, people)

    assert treat.run(spec) == 0

    [result] = treat.aws.sent
    assert result == {
        "type": "TREAT_RESULT",
        "version": 1,
        "runId": spec["runId"],
        "attempt": 1,
        "outcome": {"kind": "COMPLETE"},
        "models": [
            {"name": per_day["name"], "status": "BUILT", "rows": 2, "tests": []},
            {"name": people["name"], "status": "BUILT", "rows": 3, "tests": []},
        ],
    }
    assert treat.statements() == recorded_model_statements("treat-first-build")
    assert treat.athena.workgroups == {f"{BUCKET}-tratamento"}

    assert treat.run(treat.spec(per_day, people)) == 0

    assert treat.athena.dropped == []
    assert treat.aws.sent[1]["models"] == result["models"]
    assert len(treat.rows("negocio", "limite_por_dia")) == 2
    assert (treat.tables("tratado"), treat.tables("negocio")) == ({"parceiros"}, {"limite_por_dia"})


def test_a_failure_in_the_middle_skips_what_reads_it_and_builds_the_rest(
    treat: Treatment,
) -> None:
    people = model("tratado", "parceiros", PEOPLE)
    ratio = model(
        "tratado",
        "falha",
        'select "nunota" as nota, "nunota" / "divisor" as razao from "current"."sankhya_notas"',
    )
    on_ratio = model(
        "negocio", "razao", 'select nota from "tratado"."falha"', after=(ratio["name"],)
    )
    per_day = model("negocio", "limite_por_dia", PER_DAY, after=(people["name"],))
    treat.athena.refusals["falha"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people, ratio, on_ratio, per_day)) == 0

    [result] = treat.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["models"] == [
        {"name": people["name"], "status": "BUILT", "rows": 3, "tests": []},
        {"name": ratio["name"], "status": "FAILED", "failure": "DIVISION_BY_ZERO", "line": None},
        {"name": on_ratio["name"], "status": "SKIPPED"},
        {"name": per_day["name"], "status": "BUILT", "rows": 2, "tests": []},
    ]
    assert "Division" not in json.dumps(result)


@pytest.mark.parametrize(
    ("scenario", "failed", "code", "line"),
    [
        (
            "treat-cast-failed",
            model(
                "tratado",
                "conversao",
                'select cast("nomeparc" as integer) as numero from "current"."sankhya_parceiros"',
            ),
            "INVALID_CAST_ARGUMENT",
            None,
        ),
        (
            "treat-column-missing",
            model(
                "tratado",
                "sem_coluna",
                'select "coluna_que_nao_existe" from "current"."sankhya_parceiros"',
            ),
            "COLUMN_NOT_FOUND",
            1,
        ),
        (
            "treat-source-missing",
            model("tratado", "sem_origem", 'select codigo from "current"."tabela_que_nao_existe"'),
            "TABLE_NOT_FOUND",
            1,
        ),
        (
            "treat-syntax-error",
            model(
                "tratado",
                "sintaxe",
                'select codparc as segredo_do_sql from "current"."sankhya_parceiros" where where',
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
    ("at", "line"),
    [("coluna_que_nao_existe", 3), ("format='parquet'", None)],
)
def test_the_line_discounts_what_dbt_puts_before_the_sql(
    treat: Treatment, at: str, line: int | None
) -> None:
    people = model("tratado", "parceiros", PEOPLE)
    notes = model("tratado", "notas", 'select nunota from "current"."sankhya_notas"')
    lines = model(
        "negocio",
        "linhas",
        '\nselect parceiro,\n  coluna_que_nao_existe\nfrom "tratado"."parceiros"',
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
    people = model("tratado", "parceiros", PEOPLE)
    per_day = model("negocio", "limite_por_dia", PER_DAY, after=(people["name"],))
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
    "control": 'select count(*) from "current"."sankhya_parceiros" {{ env_var("HOME") }}',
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
    reader = model("negocio", "limite_por_dia", PER_DAY, after=after)
    read: Read = {"start": start, "end": end, "model": "tratado__parceiros"}
    return [{**reader, "reads": [*reader["reads"], read]}, model("tratado", "parceiros", PEOPLE)]


@pytest.mark.parametrize(
    ("change", "variables"),
    [
        ({"models": [model("tratado", "parceiros", 'select {{ env_var("HOME") }}')]}, {}),
        ({"companyId": "outra"}, {}),
        ({"select": ["tratado__que_nao_veio"]}, {}),
        (
            {"models": [model("tratado", "parceiros", PEOPLE, after=("tratado__que_nao_veio",))]},
            {},
        ),
        ({"models": [model("tratado", "parceiros", PEOPLE)] * 2}, {}),
        ({}, {entry.RUN_PARAMETER: "/conexus/copia/x/y"}),
        ({"models": [model("tratado", "parceiros", PEOPLE, tests=(MATCH_TEMPLATE,))]}, {}),
        ({"models": read_outside(len(PER_DAY) + 1, ("tratado__parceiros",), len(PER_DAY))}, {}),
        ({"models": read_outside(4, ())}, {}),
        ({"models": read_outside(len(PER_DAY), ("tratado__parceiros",), start=1)}, {}),
        ({"models": [model("tratado", "parceiros", PEOPLE, tests=(ENV_VALUE,))]}, {}),
        # Criterion 18: the schema's shape check, then the company check of `entry.py`.
        ({"models": [model("tratado", "parceiros", PEOPLE, marks=("true",))]}, {}),
        (
            {
                "models": [
                    model(
                        "tratado", "parceiros", PEOPLE, marks=(company_clause("OutraEmpresa001"),)
                    )
                ]
            },
            {},
        ),
        (
            {"models": [model("tratado", "parceiros", PEOPLE, marks=(COMPANY_MARK + " || true",))]},
            {},
        ),
        (
            {
                "models": [
                    model(
                        "tratado",
                        "parceiros",
                        PEOPLE,
                        marks=(COMPANY_MARK, company_clause("OutraEmpresa001") + " && x"),
                    )
                ]
            },
            {},
        ),
        # Only the shapes `conditionOf` writes for a table's reader: nothing after them, no other
        # clause, and never the managers' (they stand on the areas).
        *[
            ({"models": [model("tratado", "parceiros", PEOPLE, marks=(mark,))]}, {})
            for mark in (
                f"{COMPANY_MARK} && x || true",
                f"{COMPANY_MARK} && x",
                f"{TEAM_MARK} || true",
                f"{PERSON_MARK} || true",
                f'{TEAM_MARK[:-2]}") || true || ("")',
                MANAGERS_MARK,
            )
        ],
    ],
)
def test_a_refused_specification_runs_nothing_and_is_answered(
    treat: Treatment, change: dict[str, object], variables: dict[str, str]
) -> None:
    spec = {**treat.spec(model("tratado", "parceiros", PEOPLE)), **change}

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
    people = model("tratado", "parceiros", PEOPLE)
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

    assert treat.run(treat.spec(model("tratado", "parceiros", PEOPLE))) == 1

    assert treat.aws.sent == []


def test_with_no_address_to_answer_the_task_only_fails(
    treat: Treatment, monkeypatch: pytest.MonkeyPatch
) -> None:
    spec = treat.spec(model("tratado", "parceiros", PEOPLE))

    assert treat.run({**spec, "resultObject": None}) == 1
    treat.aws.objects.clear()
    monkeypatch.delenv(entry.RUN_PARAMETER, raising=False)
    unread = {**os.environ, entry.TREAT_OBJECT: f"s3://{STATE}/tratamento/nada.json"}
    assert entry.run(unread, no_copy_catalog) == 1
    assert entry.run(dict(os.environ), no_copy_catalog) == 1

    assert treat.aws.sent == []
    assert treat.athena.statements == []


def test_a_build_dbt_cannot_start_ends_the_run_in_engine_failed(treat: Treatment) -> None:
    first = model("negocio", "um", "select 1 as um", after=("negocio__dois",))
    second = model("negocio", "dois", "select 2 as dois", after=("negocio__um",))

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
        to={"layer": "tratado", "table": "parceiros", "column": "parceiro"},
    ),
    check("UNIQUE", "chave", columns=["nunota", "serie"]),
    check(
        "MATCH",
        "soma",
        measure={"kind": "SUM", "column": "vlr"},
        control='select sum(vlr) from "current"."sankhya_vendas"',
    ),
)


def test_with_passing_tests_the_new_table_takes_the_name_and_nothing_is_left_beside(
    treat: Treatment,
) -> None:
    """Criterion 7, "troca"."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, tests=PEOPLE_TESTS)

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": people["name"],
            "status": "BUILT",
            "rows": 3,
            "tests": [
                {"id": "parceiro_existe", "outcome": "PASS"},
                {"id": "chave", "outcome": "PASS"},
            ],
        }
    ]
    assert [row["parceiro"] for row in treat.rows("tratado", "parceiros")] == [1, 2, 3]
    assert treat.tables("tratado") == {"parceiros"}


def test_a_model_with_no_tests_swaps(treat: Treatment) -> None:
    """Criterion 13, "sem testes"."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE)

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {"name": people["name"], "status": "BUILT", "rows": 3, "tests": []}
    ]
    assert len(treat.rows("tratado", "parceiros")) == 3
    assert treat.tables("tratado") == {"parceiros"}


def test_a_failing_blocking_test_holds_the_table_and_skips_what_reads_it(
    treat: Treatment,
) -> None:
    """Criterion 8, "trava"; criterion 2 by U1's recording of the same tests."""
    treat.table("current", "sankhya_vendas", SALES_ROWS)
    treat.table("tratado", "parceiros", {**OLD_PEOPLE, "parceiro": [1]})
    treat.table("tratado", "vendas", {"nunota": [7], "serie": [1]})
    treat.table("negocio", "0n_por_tipo", {"tipmov": ["velho"], "notas": [5]})
    sales = model("tratado", "vendas", SALES, tests=SALES_TESTS)
    by_type = model("negocio", "por_tipo", BY_TYPE, after=(sales["name"],))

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
    assert treat.rows("tratado", "vendas") == [{"nunota": 7, "serie": 1}]
    assert treat.tables("tratado") == {"vendas", "parceiros"}
    assert treat.tables("negocio") == set()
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
    treat.table("current", "sankhya_vendas", planted)
    treat.table("tratado", "vendas", {"nunota": [7], "serie": [1]})
    tests = (
        check("ACCEPTED_VALUES", "tipo", "WARN", column="tipmov", values=["V", "P", "O'Brien"]),
        check("NOT_NULL", "sem_coluna", level, column="coluna_que_nao_existe"),
    )
    sales = model("tratado", "vendas", SALES, tests=tests)

    assert treat.run(treat.spec(sales)) == 0

    [result] = treat.aws.sent
    ran = [
        {"id": "tipo", "outcome": "FAIL", "failures": 2},
        {"id": "sem_coluna", "outcome": "ERROR"},
    ]
    if status == "BUILT":
        assert result["models"] == [
            {"name": sales["name"], "status": "BUILT", "rows": 7, "tests": ran}
        ]
        assert len(treat.rows("tratado", "vendas")) == 7
    else:
        assert result["models"] == [{"name": sales["name"], "status": "HELD", "tests": ran}]
        assert treat.rows("tratado", "vendas") == [{"nunota": 7, "serie": 1}]
    assert treat.tables("tratado") == {"vendas"}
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
    treat.table("current", "sankhya_vendas", planted)
    tests = (
        check("UNIQUE", "uma_coluna", "WARN", columns=["nunota"]),
        check("UNIQUE", "duas_colunas", "WARN", columns=["nunota", "serie"]),
        check("ACCEPTED_VALUES", "tipo", "WARN", column="tipmov", values=["V", "P"]),
    )

    assert treat.run(treat.spec(model("tratado", "vendas", SALES, tests=tests))) == 0

    assert treat.aws.sent[0]["models"][0]["tests"] == [
        {"id": "uma_coluna", "outcome": "FAIL", "failures": 5},
        {"id": "duas_colunas", "outcome": "FAIL", "failures": 5},
        {"id": "tipo", "outcome": "FAIL", "failures": 4},
    ]


def test_the_child_reads_its_parents_new_table_in_the_same_run(treat: Treatment) -> None:
    """Criterion 10, "o filho lê o pai novo"."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, tests=PEOPLE_TESTS)
    counted = model("negocio", "contagem", COUNTED, after=(people["name"],))

    assert treat.run(treat.spec(people, counted)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["BUILT", "BUILT"]
    assert treat.rows("negocio", "contagem") == [{"marca": "\U0001f642", "parceiros": 3}]

    treat.athena.catalog.drop_table(("tratado", "parceiros"))
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    assert treat.run(treat.spec(people, counted, select=(counted["name"],))) == 0

    assert treat.aws.sent[1]["models"] == [
        {"name": counted["name"], "status": "BUILT", "rows": 1, "tests": []}
    ]
    assert treat.rows("negocio", "contagem") == [{"marca": "\U0001f642", "parceiros": 1}]


def test_a_child_of_a_parent_whose_swap_failed_is_skipped_and_leaves_no_candidate(
    treat: Treatment,
) -> None:
    """Criteria 10 and 11, "troca pela metade"."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    treat.table("negocio", "contagem", {"marca": ["antes"], "parceiros": [1]})
    people = model("tratado", "parceiros", PEOPLE)
    counted = model("negocio", "contagem", COUNTED, after=(people["name"],))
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
    assert treat.rows("tratado", "parceiros")[0]["nome"] == "antigo"
    assert treat.rows("negocio", "contagem") == [{"marca": "antes", "parceiros": 1}]
    assert (treat.tables("tratado"), treat.tables("negocio")) == ({"parceiros"}, {"contagem"})


def test_a_refused_drop_after_a_good_swap_is_built_and_the_next_run_drops_it(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    """Criterion 11, "troca pela metade"."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE)
    treat.athena.refuse = lambda sql: sql.startswith("DROP TABLE IF EXISTS `0v_")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "BUILT"
    assert '"event": "TREAT_SWAP_DROP_FAILED"' in capfd.readouterr().err
    assert treat.tables("tratado") == {"parceiros", "0v_parceiros"}

    treat.athena.refuse = lambda _sql: False
    held = model("tratado", "parceiros", PEOPLE, tests=(check("NOT_NULL", "x", column="nada"),))
    assert treat.run(treat.spec(held)) == 0

    assert treat.aws.sent[1]["models"][0]["status"] == "HELD"
    assert treat.tables("tratado") == {"parceiros"}
    assert len(treat.rows("tratado", "parceiros")) == 3


def test_a_table_left_aside_by_a_task_that_died_between_renames_comes_back_first(
    treat: Treatment,
) -> None:
    """Criterion 11, "troca pela metade"."""
    treat.table("tratado", "0v_parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE)
    treat.athena.refusals["parceiros"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "FAILED"
    assert treat.rows("tratado", "parceiros")[0]["nome"] == "antigo"
    assert treat.tables("tratado") == {"parceiros"}


def test_model_and_test_results_are_told_apart_by_kind_and_owner_not_by_name(
    treat: Treatment,
) -> None:
    """Criterion 11, "nomes parecidos"."""
    treat.table("current", "sankhya_vendas", SALES_ROWS)
    notes = model("tratado", "notas", SALES, tests=(check("NOT_NULL", "nota", column="nunota"),))
    items = model(
        "tratado",
        "notas_itens",
        SALES,
        tests=(check("UNIQUE", "chave", columns=["nunota", "serie"]),),
    )
    named_like_a_test = model("tratado", "notas_itens__chave", SALES)

    assert treat.run(treat.spec(notes, items, named_like_a_test)) == 0

    assert treat.aws.sent[0]["models"] == [
        {
            "name": notes["name"],
            "status": "BUILT",
            "rows": 7,
            "tests": [{"id": "nota", "outcome": "PASS"}],
        },
        {
            "name": items["name"],
            "status": "HELD",
            "tests": [{"id": "chave", "outcome": "FAIL", "failures": 4}],
        },
        {"name": named_like_a_test["name"], "status": "BUILT", "rows": 7, "tests": []},
    ]


def test_the_swap_renames_the_version_it_read_and_a_stale_one_is_refused(treat: Treatment) -> None:
    """Criterion 7: both renames carry the token `GetTable` answered (the optimistic lock)."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE)

    assert treat.run(treat.spec(people)) == 0

    token = treat.athena.token()
    assert treat.athena.renames == [
        ("parceiros", "0v_parceiros", token),
        ("0n_parceiros", "parceiros", token),
    ]
    assert (
        treat.athena.rename_table("tratado", "parceiros", "0v_x", "outra-versao")[0]["status"]
        == 409
    )


def test_a_second_rename_whose_reply_was_lost_is_a_swap_that_happened(treat: Treatment) -> None:
    """Criterion 11: the replay finds the candidate gone and the new table standing."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE)
    treat.athena.lose_reply.add(("0n_parceiros", "parceiros"))

    assert treat.run(treat.spec(people)) == 0

    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["BUILT"]
    assert treat.rows("tratado", "parceiros")[0]["nome"] != "antigo"
    assert treat.tables("tratado") == {"parceiros"}


def entries_of(treat: Treatment) -> list[list[tuple[str, str]]]:
    """Each grant sent: the conditions, with the table they stand on."""
    return [
        [
            (
                f"{entry['Resource']['Table']['DatabaseName']}.{entry['Resource']['Table']['Name']}",
                entry["Condition"]["Expression"],
            )
            for entry in grant.entries
        ]
        for grant in treat.aws.grants
    ]


def test_the_marks_go_on_the_new_table_after_its_rename_and_before_the_old_one_is_dropped(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    """Criterion 16: one `BatchGrantPermissions` with both marks, in the recorded shape."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, marks=MARKS)

    assert treat.run(treat.spec(people)) == 0

    [grant] = treat.aws.grants
    assert (grant.renames, grant.drops) == (2, 0)
    assert entries_of(treat) == [[("tratado.parceiros", mark) for mark in MARKS]]
    [first, _] = grant.entries
    assert first["Principal"] == {"DataLakePrincipalIdentifier": "111122223333:IAMPrincipals"}
    assert first["Resource"]["Table"]["CatalogId"] == f"111122223333:s3tablescatalog/{BUCKET}"
    assert first["Permissions"] == ["SELECT", "DESCRIBE"]
    assert treat.athena.dropped == []
    assert [end["status"] for end in treat.aws.sent[0]["models"]] == ["BUILT"]
    assert treat.tables("tratado") == {"parceiros"}
    applied = [
        json.loads(line)
        for line in capfd.readouterr().err.splitlines()
        if '"event": "TREAT_MARKS_APPLIED"' in line
    ]
    assert [(line["table"], line["count"]) for line in applied] == [("tratado.parceiros", 2)]


def test_a_model_with_no_marks_asks_no_grant(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    treat.table("tratado", "parceiros", OLD_PEOPLE)

    assert treat.run(treat.spec(model("tratado", "parceiros", PEOPLE))) == 0

    assert treat.aws.grants == []
    assert "TREAT_MARKS_APPLIED" not in capfd.readouterr().err


def test_the_first_build_of_a_table_is_marked_too(treat: Treatment) -> None:
    assert treat.run(treat.spec(model("tratado", "parceiros", PEOPLE, marks=MARKS))) == 0

    [grant] = treat.aws.grants
    assert (grant.renames, grant.drops) == (1, 0)


def test_the_marks_go_back_on_the_old_table_when_the_second_rename_fails(treat: Treatment) -> None:
    """Criterion 16, `_back`: the rename back erases the grants as the first did."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, marks=MARKS)
    treat.athena.refuse_rename.add(("0n_parceiros", "parceiros"))

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"][0]["status"] == "FAILED"
    [grant] = treat.aws.grants
    assert grant.renames == 3
    assert entries_of(treat) == [[("tratado.parceiros", mark) for mark in MARKS]]
    assert treat.rows("tratado", "parceiros")[0]["nome"] == "antigo"


def test_a_table_the_dead_task_left_aside_comes_back_with_its_marks(treat: Treatment) -> None:
    """Criterion 16, `recovered`."""
    treat.table("tratado", "0v_parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, marks=MARKS)
    treat.athena.refusals["parceiros"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people)) == 0

    [grant] = treat.aws.grants
    assert grant.renames == 1
    assert entries_of(treat) == [[("tratado.parceiros", mark) for mark in MARKS]]


def test_a_dropped_leftover_beside_a_standing_table_asks_no_grant(treat: Treatment) -> None:
    treat.table("tratado", "0v_parceiros", OLD_PEOPLE)
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    people = model("tratado", "parceiros", PEOPLE, marks=MARKS)
    treat.athena.refusals["parceiros"] = Refusal("treat-ctas-failed")

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.grants == []
    assert treat.tables("tratado") == {"parceiros"}


def test_a_refused_grant_does_not_fail_the_swap_and_the_old_table_is_dropped(
    treat: Treatment, capfd: pytest.CaptureFixture[str]
) -> None:
    """Criterion 17: Lake Formation's refusal comes inside an HTTP 200; the reconcile makes it."""
    treat.table("tratado", "parceiros", OLD_PEOPLE)
    treat.aws.refuse_grants = True
    people = model("tratado", "parceiros", PEOPLE, marks=MARKS)

    assert treat.run(treat.spec(people)) == 0

    assert treat.aws.sent[0]["models"] == [
        {"name": people["name"], "status": "BUILT", "rows": 3, "tests": []}
    ]
    assert treat.tables("tratado") == {"parceiros"}
    err = capfd.readouterr().err
    assert '"event": "TREAT_MARKS_FAILED"' in err
    assert '"error": "AccessDeniedException"' in err
    assert "Insufficient Glue permissions" not in err


def test_more_marks_than_a_batch_hold_go_in_batches_of_twenty(treat: Treatment) -> None:
    marks = tuple(f'{COMPANY_MARK} && {TAGS}.hasTag("conexus-g-{n}")' for n in range(45))

    assert treat.run(treat.spec(model("tratado", "parceiros", PEOPLE, marks=marks))) == 0

    assert [len(grant.entries) for grant in treat.aws.grants] == [20, 20, 5]
    sent = [
        entry["Condition"]["Expression"] for grant in treat.aws.grants for entry in grant.entries
    ]
    assert sent == list(marks)
