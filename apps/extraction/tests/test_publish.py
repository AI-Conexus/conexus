from __future__ import annotations

import threading
import typing as t
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import psycopg
import pyarrow as pa
import pytest
from psycopg import sql
from pyiceberg.catalog import Catalog, load_catalog
from pyiceberg.exceptions import ServerError
from pyiceberg.table import Table
from pyiceberg.types import DecimalType

from conexus_extraction.contract import Failed, Interrupted, PublishPlan, PublishTable
from conexus_extraction.copy import publish as publishing
from conexus_extraction.copy.publish import publish
from conexus_extraction.lake.layers import CURRENT
from tests.conftest import SCHEMA, Company

AT = datetime(2026, 11, 30, 3, 0, tzinfo=UTC)
NOTAS = pa.schema(
    [
        pa.field("nunota", pa.int64()),
        pa.field("ativo", pa.bool_()),
        pa.field("vlrnota", pa.decimal128(12, 2)),
        pa.field("anexo", pa.binary()),
        pa.field("dtneg", pa.date32()),
        pa.field("dhalter", pa.timestamp("us")),
        pa.field("obs", pa.string()),
    ]
)
ALL = ["ativo", "vlrnota", "anexo", "dtneg", "dhalter", "obs"]


@dataclass
class Logged:
    lines: list[tuple[str, dict[str, t.Any]]] = field(default_factory=list)

    def __call__(self, event: str, **fields: t.Any) -> None:
        self.lines.append((event, fields))

    def of(self, event: str) -> list[dict[str, t.Any]]:
        return [fields for name, fields in self.lines if name == event]


@pytest.fixture
def lake(tmp_path: Path) -> Catalog:
    catalog = load_catalog(
        "lake", type="sql", uri=f"sqlite:///{tmp_path}/catalog.db", warehouse=f"file://{tmp_path}"
    )
    catalog.create_namespace(CURRENT)
    return catalog


def _nota(number: int, **change: t.Any) -> dict[str, t.Any]:
    row = {
        "nunota": number,
        "ativo": number % 2 == 0,
        "vlrnota": Decimal(number) / 100,
        "anexo": bytes([number % 256, 0]),
        "dtneg": date(2026, 1 + number % 12, 1),
        "dhalter": datetime(2026, 1 + number % 12, 1, 12, number % 60, 0, 123456),
        "obs": f"nota {number}",
    }
    return {**row, **change}


def _lake(lake: Catalog, rows: list[dict[str, t.Any]], schema: pa.Schema = NOTAS) -> Table:
    table = lake.create_table((CURRENT, "sankhya__notas"), schema=schema)
    table.append(pa.Table.from_pylist(rows, schema))
    return table


def _now(table: Table, rows: list[dict[str, t.Any]]) -> None:
    table.overwrite(pa.Table.from_pylist(rows, table.schema().as_arrow()))


def _plan(
    columns: list[str] = ALL,
    since: dict[str, str] | None = None,
    alias: str = "notas",
    schema: str = SCHEMA,
) -> PublishPlan:
    table: PublishTable = {
        "lake": "sankhya__notas",
        "schema": schema,
        "table": alias,
        "shadow": f"{alias}__cx",
        "columns": columns,
        "since": t.cast("t.Any", since),
    }
    return {"tables": [table]}


def _published(
    company: Company, lake: Catalog, plan: PublishPlan, log: Logged | None = None, **more: t.Any
) -> Failed | Interrupted | None:
    keys = {"sankhya__notas": ["nunota"], **more.pop("keys", {})}
    return publish(company.publisher, plan, lake, keys, AT, log or Logged(), **more)


def _app(company: Company, columns: str = "*", table: str = "notas") -> list[tuple[t.Any, ...]]:
    return company.rows(f"SELECT {columns} FROM {SCHEMA}.{table} ORDER BY nunota")


def test_a_primeira_publicacao_cria_a_tabela_pelo_tipo_do_lago(
    company: Company, lake: Catalog
) -> None:
    _lake(lake, [_nota(1), _nota(2, obs=None)])
    assert _published(company, lake, _plan()) is None
    types = company.rows(
        "SELECT attname, format_type(atttypid, atttypmod) FROM pg_attribute"
        f" WHERE attrelid = '{SCHEMA}.notas'::regclass AND attnum > 0 ORDER BY attnum"
    )
    assert types == [
        ("nunota", "bigint"),
        ("ativo", "boolean"),
        ("vlrnota", "numeric(12,2)"),
        ("anexo", "bytea"),
        ("dtneg", "date"),
        ("dhalter", "timestamp without time zone"),
        ("obs", "text"),
    ]
    key = company.rows(
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
        f" WHERE conrelid = '{SCHEMA}.notas'::regclass AND contype = 'p'"
    )
    assert key == [("PRIMARY KEY (nunota)",)]
    first = _nota(1)
    assert _app(company)[0] == (1, *(first[name] for name in ALL))
    assert _app(company, "obs")[1] == (None,)
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == [
        ("2026-11-30T03:00:00+00:00",)
    ], "the data says when it is from: the round that published it"


@pytest.mark.parametrize("column", ["dtneg", "dhalter"])
def test_a_tabela_do_app_fica_igual_a_janela_do_lago(
    company: Company, lake: Catalog, column: str
) -> None:
    window = {"column": column, "from": "2026-03-01"}
    table = _lake(lake, [_nota(n) for n in range(1, 13)])
    assert _published(company, lake, _plan(since=window)) is None
    assert [row[0] for row in _app(company, "nunota")] == list(range(2, 12))
    rows = [_nota(n) for n in range(1, 13) if n != 5]
    rows[2] = _nota(3, obs="mudou")
    _now(
        table,
        [*rows, _nota(15), _nota(14, dtneg=date(2025, 12, 1), dhalter=datetime(2025, 12, 31, 23))],
    )
    log = Logged()
    assert _published(company, lake, _plan(since=window), log) is None
    expected = [r for r in [*rows, _nota(15)] if r["dtneg"] >= date(2026, 3, 1)]
    assert _app(company) == [tuple(r[name] for name in ["nunota", *ALL]) for r in expected]
    assert log.of("PUBLISHED") == [
        {
            "table": "sankhya__notas",
            "schema": SCHEMA,
            "inserted": 1,
            "updated": 1,
            "deleted": 1,
            "stripped": 0,
        }
    ]


def test_o_app_que_chega_depois_recebe_tudo(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(n) for n in range(1, 6)])
    assert _published(company, lake, _plan(["obs"])) is None
    assert _published(company, lake, _plan(["obs"], alias="pedidos")) is None
    assert _app(company, table="pedidos") == _app(company)
    assert len(_app(company, table="pedidos")) == 5


def test_sem_mudanca_nada_escrito(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(n) for n in range(1, 6)])
    assert _published(company, lake, _plan()) is None
    before = company.rows(f"SELECT nunota, xmin::text FROM {SCHEMA}.notas ORDER BY 1")
    log = Logged()
    later = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)
    assert (
        publish(company.publisher, _plan(), lake, {"sankhya__notas": ["nunota"]}, later, log)
        is None
    )
    assert company.rows(f"SELECT nunota, xmin::text FROM {SCHEMA}.notas ORDER BY 1") == before
    assert [(f["inserted"], f["updated"], f["deleted"]) for f in log.of("PUBLISHED")] == [(0, 0, 0)]
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == [
        ("2026-12-01T03:00:00+00:00",)
    ], "the data is from this round, though no row changed"


def test_a_linha_mexida_a_mao_volta(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(n) for n in range(1, 4)])
    assert _published(company, lake, _plan()) is None
    before = _app(company)
    with psycopg.connect(company.publisher) as hand:
        hand.execute(f"UPDATE {SCHEMA}.notas SET obs = 'à mão' WHERE nunota = 2")
        hand.execute(f"DELETE FROM {SCHEMA}.notas WHERE nunota = 3")
        hand.execute(f"INSERT INTO {SCHEMA}.notas (nunota) VALUES (99)")
    assert _published(company, lake, _plan()) is None
    assert _app(company) == before


def _watched(company: Company, stop: threading.Event, seen: list[tuple[int, int]]) -> None:
    with psycopg.connect(company.reader, autocommit=True) as reader:
        while not stop.is_set():
            try:
                row = reader.execute(
                    f"SELECT count(*), coalesce(sum(length(obs)), 0) FROM {SCHEMA}.notas"
                ).fetchone()
            except psycopg.errors.UndefinedTable:
                continue
            assert row is not None
            seen.append((row[0], row[1]))


def test_o_leitor_ve_antes_ou_depois_nunca_no_meio(company: Company, lake: Catalog) -> None:
    rows = [_nota(n) for n in range(1, 20_001)]
    table = _lake(lake, rows)
    assert _published(company, lake, _plan(["obs"])) is None
    stop, seen = threading.Event(), list[tuple[int, int]]()
    reader = threading.Thread(target=_watched, args=(company, stop, seen))
    reader.start()
    try:
        _now(table, [{**row, "obs": f"nova {row['nunota']}"} for row in rows[:15_000]])
        assert _published(company, lake, _plan(["obs"])) is None
        _now(table, [{**row, "obs": "x"} for row in rows[:10_000]])
        assert _published(company, lake, _plan(["obs", "dtneg"])) is None, "by the shadow"
    finally:
        stop.set()
        reader.join()
    old = (20_000, sum(len(r["obs"]) for r in rows))
    middle = (15_000, sum(len(f"nova {r['nunota']}") for r in rows[:15_000]))
    new = (10_000, 10_000)
    assert set(seen) <= {old, middle, new}, set(seen) - {old, middle, new}
    assert new in seen


def test_mudanca_de_forma_por_sombra_e_troca(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(n) for n in range(1, 4)])
    assert _published(company, lake, _plan(["obs"])) is None
    log = Logged()
    assert _published(company, lake, _plan(["obs", "vlrnota"]), log) is None
    assert _app(company, "nunota, obs, vlrnota")[0] == (1, "nota 1", Decimal("0.01"))
    assert [f.get("swaps") for f in log.of("PUBLISHED")] == [1]
    tables = company.rows(f"SELECT tablename FROM pg_tables WHERE schemaname = '{SCHEMA}'")
    assert tables == [("notas",)]
    assert company.rows(
        "SELECT relname FROM pg_class WHERE relkind = 'i'"
        f" AND relnamespace = '{SCHEMA}'::regnamespace"
    ) == [("notas_pkey",)]
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == [
        ("2026-11-30T03:00:00+00:00",)
    ], "the swapped table says when it is from"
    assert _published(company, lake, _plan(["obs"])) is None, "and back, with the index renamed"


def test_as_mesmas_colunas_em_outra_ordem_nao_vao_pela_sombra(
    company: Company, lake: Catalog
) -> None:
    _lake(lake, [_nota(1)])
    assert _published(company, lake, _plan(["obs", "vlrnota"])) is None
    log = Logged()
    assert _published(company, lake, _plan(["vlrnota", "obs"]), log) is None
    assert [f.get("swaps") for f in log.of("PUBLISHED")] == [None]


def test_o_tipo_que_alarga_no_lago_vai_pela_sombra(company: Company, lake: Catalog) -> None:
    narrow = pa.schema([pa.field("nunota", pa.int64()), pa.field("vlrnota", pa.decimal128(12, 2))])
    table = _lake(lake, [{"nunota": 1, "vlrnota": Decimal("1.50")}], narrow)
    assert _published(company, lake, _plan(["vlrnota"])) is None
    with table.update_schema() as evolving:
        evolving.update_column("vlrnota", field_type=DecimalType(18, 2))
    assert _published(company, lake, _plan(["vlrnota"])) is None
    assert company.rows(
        f"SELECT format_type(atttypid, atttypmod) FROM pg_attribute"
        f" WHERE attrelid = '{SCHEMA}.notas'::regclass AND attname = 'vlrnota'"
    ) == [("numeric(18,2)",)]


def test_a_coluna_trocada_no_lago_vai_pela_sombra_com_o_tipo_novo(
    company: Company, lake: Catalog
) -> None:
    before = pa.schema([pa.field("nunota", pa.int64()), pa.field("vlrnota", pa.decimal128(12, 2))])
    table = _lake(lake, [{"nunota": 1, "vlrnota": Decimal("1.50")}], before)
    assert _published(company, lake, _plan(["vlrnota"])) is None
    with table.update_schema() as evolving:
        evolving.delete_column("vlrnota")
    with table.update_schema() as evolving:
        evolving.add_column("vlrnota", DecimalType(12, 4))
    _now(table, [{"nunota": 1, "vlrnota": Decimal("1.5025")}])
    assert _published(company, lake, _plan(["vlrnota"])) is None
    assert company.rows(
        f"SELECT format_type(atttypid, atttypmod) FROM pg_attribute"
        f" WHERE attrelid = '{SCHEMA}.notas'::regclass AND attname = 'vlrnota'"
    ) == [("numeric(12,4)",)]
    assert _app(company, "vlrnota") == [(Decimal("1.5025"),)]


def test_a_sombra_esquecida_sai(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(1)])
    with psycopg.connect(company.publisher) as fallen:
        fallen.execute(f"CREATE TABLE {SCHEMA}.notas__cx (nunota bigint)")
    assert _published(company, lake, _plan(["obs"])) is None
    tables = company.rows(f"SELECT tablename FROM pg_tables WHERE schemaname = '{SCHEMA}'")
    assert tables == [("notas",)]


def test_a_troca_com_leitor_longo_aberto(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(n) for n in range(1, 4)])
    assert _published(company, lake, _plan(["obs"])) is None
    pauses: list[float] = []
    log = Logged()
    with psycopg.connect(company.reader) as long:
        long.execute(f"SELECT count(*) FROM {SCHEMA}.notas")
        failed = _published(company, lake, _plan(["obs", "dtneg"]), log, sleep=pauses.append)
        with psycopg.connect(company.reader, autocommit=True) as other:
            other.execute("SET statement_timeout = '1s'")
            assert other.execute(f"SELECT count(*) FROM {SCHEMA}.notas").fetchone() == (3,)
    assert failed == {
        "kind": "ERROR",
        "code": "COPY_PUBLISH_FAILED",
        "table": "sankhya__notas",
        "system": None,
    }
    assert len(pauses) == publishing.SWAP_ATTEMPTS
    assert [f["reason"] for f in log.of("PUBLISH_FAILED")] == ["SWAP_GAVE_UP"]
    assert company.rows(f"SELECT count(*) FROM {SCHEMA}.notas") == [(3,)], "the old table stays"
    assert _published(company, lake, _plan(["obs", "dtneg"])) is None, "the next round swaps"
    assert len(_app(company, "dtneg")) == 3


def test_a_chave_mudou_no_lago_fica_o_ultimo_dado_bom(company: Company, lake: Catalog) -> None:
    table = _lake(lake, [_nota(n) for n in range(1, 4)])
    assert _published(company, lake, _plan(["obs"])) is None
    _now(table, [_nota(n, obs="nova") for n in range(1, 4)])
    log = Logged()
    failed = _published(
        company, lake, _plan(["obs"]), log, keys={"sankhya__notas": ["nunota", "obs"]}
    )
    assert (
        failed is not None and failed["kind"] == "ERROR" and failed["code"] == "COPY_PUBLISH_FAILED"
    )
    assert [f["reason"] for f in log.of("PUBLISH_FAILED")] == ["KEY_CHANGED"]
    assert _app(company, "obs") == [("nota 1",), ("nota 2",), ("nota 3",)]


def test_o_nul_sai_do_texto_e_e_contado(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(1, obs="a\x00b"), _nota(2), _nota(3, obs="\x00x\x00\x00y")])
    log = Logged()
    assert _published(company, lake, _plan(), log) is None
    assert _app(company, "nunota, obs") == [(1, "ab"), (2, "nota 2"), (3, "xy")]
    assert [f["stripped"] for f in log.of("PUBLISHED")] == [2]
    assert "a\x00b" not in repr(log.lines), "the log names counts, never a value"


def test_a_data_fora_da_faixa_nao_chega_ao_lago(lake: Catalog) -> None:
    days = pa.array([2_145_042_907], pa.int32()).cast(pa.date32())
    table = lake.create_table((CURRENT, "datas"), schema=pa.schema([pa.field("dia", pa.date32())]))
    with pytest.raises(OverflowError):
        table.append(pa.table({"dia": days}))


def test_a_janela_grande_nao_cabe_inteira_na_memoria(
    company: Company, lake: Catalog, monkeypatch: pytest.MonkeyPatch
) -> None:
    count = 1_000_000
    big = pa.schema([pa.field("nunota", pa.int64()), pa.field("obs", pa.string())])
    table, size = _lake(lake, [], big), 0
    # A lake of many files, as the target's commits and S3 Tables' compaction leave it.
    for start in range(0, count, count // 10):
        part = pa.table(
            {
                "nunota": pa.array(range(start, start + count // 10), pa.int64()),
                "obs": pa.array(["x" * 20] * (count // 10)),
            }
        )
        table.append(part)
        size += part.nbytes
    del part
    clean = publishing._clean
    peaks: list[int] = []

    def measured(batch: pa.RecordBatch) -> tuple[pa.RecordBatch, int]:
        peaks.append(pa.total_allocated_bytes())
        return clean(batch)

    monkeypatch.setattr(publishing, "_clean", measured)
    assert _published(company, lake, _plan(["obs"])) is None
    assert company.rows(f"SELECT count(*) FROM {SCHEMA}.notas") == [(count,)]
    assert len(peaks) > 1, "read in batches"
    assert max(peaks) < size, f"the peak {max(peaks)} holds less than the window, {size}"
    assert max(peaks) < 1024**3


def test_uma_tabela_falha_as_outras_publicam(company: Company, lake: Catalog) -> None:
    _lake(lake, [_nota(1)])
    lake.create_table((CURRENT, "medias"), schema=pa.schema([pa.field("valor", pa.float64())]))
    one = _plan()["tables"][0]
    plan: PublishPlan = {
        "tables": [
            {**one, "lake": "sankhya__parceiros"},
            {**one, "lake": "sankhya__itens"},
            {**one, "lake": "medias", "columns": ["valor"]},
            {**one, "columns": ["sumiu"]},
            {**one, "table": "outra", "shadow": "outra__cx"},
        ]
    }
    log = Logged()
    keys = {"sankhya__itens": ["nunota"], "medias": ["valor"]}
    failed = _published(company, lake, plan, log, keys=keys)
    assert failed == {
        "kind": "ERROR",
        "code": "COPY_PUBLISH_FAILED",
        "table": "sankhya__parceiros",
        "system": None,
    }
    assert len(_app(company, table="outra")) == 1
    assert [f["reason"] for f in log.of("PUBLISH_FAILED")] == [
        "KEY_UNKNOWN",
        "LAKE_TABLE_MISSING",
        "TYPE_UNMAPPED",
        "COLUMN_NOT_IN_LAKE",
    ]


def _two(lake: Catalog) -> PublishPlan:
    _lake(lake, [_nota(1)])
    one = _plan()["tables"][0]
    return {"tables": [one, {**one, "table": "outra", "shadow": "outra__cx"}]}


def test_o_lago_que_falha_numa_tabela_nao_derruba_a_rodada(
    company: Company, lake: Catalog, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = _two(lake)
    load, calls = lake.load_table, []

    def down_once(identifier: t.Any) -> Table:
        calls.append(identifier)
        if len(calls) == 1:
            raise ServerError("catalog down")
        return load(identifier)

    monkeypatch.setattr(lake, "load_table", down_once)
    log = Logged()
    failed = _published(company, lake, plan, log)
    assert failed == {
        "kind": "ERROR",
        "code": "COPY_PUBLISH_FAILED",
        "table": "sankhya__notas",
        "system": None,
    }
    assert [f["reason"] for f in log.of("PUBLISH_FAILED")] == ["ServerError"]
    assert len(_app(company, table="outra")) == 1


def test_a_parada_pedida_entre_tabelas_para_a_publicacao(company: Company, lake: Catalog) -> None:
    plan = _two(lake)
    log = Logged()
    failed = _published(company, lake, plan, log, stopped=lambda: bool(log.of("PUBLISHED")))
    assert failed == {"kind": "INTERRUPTED"}
    assert len(log.of("PUBLISHED")) == 1
    assert company.rows(f"SELECT to_regclass('{SCHEMA}.outra')") == [(None,)]


def test_o_comando_preso_cai_pelo_prazo_do_login(
    company: Company, lake: Catalog, monkeypatch: pytest.MonkeyPatch
) -> None:
    _lake(lake, [_nota(1)])
    login = str(psycopg.conninfo.conninfo_to_dict(company.publisher)["user"])
    with psycopg.connect(company.owner, autocommit=True) as owner:
        # The Hub gives the login 120 s (`publishedPlace`); a stuck command here outlasts 0.1 s.
        owner.execute(
            sql.SQL("ALTER ROLE {} SET statement_timeout = 100").format(sql.Identifier(login))
        )
    aged = publishing._aged

    def stuck(cursor: psycopg.Cursor[t.Any], *args: t.Any) -> None:
        cursor.execute("SELECT pg_sleep(5)")
        aged(cursor, *args)

    monkeypatch.setattr(publishing, "_aged", stuck)
    log = Logged()
    failed = _published(company, lake, _plan(), log)
    assert failed is not None and failed["kind"] == "ERROR"
    assert [(f["reason"], f["sqlstate"]) for f in log.of("PUBLISH_FAILED")] == [
        ("QueryCanceled", "57014")
    ]
    assert company.rows(f"SELECT to_regclass('{SCHEMA}.notas')") == [(None,)]


def test_o_banco_fora_falha_a_rodada_sem_o_endereco_no_log(lake: Catalog) -> None:
    _lake(lake, [_nota(1)])
    log = Logged()
    address = "postgresql://publica:segredo-do-publicador@127.0.0.1:1/neondb"
    failed = publish(address, _plan(), lake, {"sankhya__notas": ["nunota"]}, AT, log)
    assert failed is not None and failed["kind"] == "ERROR" and failed["table"] == "sankhya__notas"
    assert [f["reason"] for f in log.of("PUBLISH_FAILED")] == ["CONNECT"]
    assert "segredo-do-publicador" not in repr(log.lines)
