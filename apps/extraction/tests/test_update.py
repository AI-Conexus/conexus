from __future__ import annotations

import json
import re
import typing as t
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal

import boto3
import pyarrow as pa
import pyarrow.compute as pc
import pytest
from pyiceberg.types import DecimalType

from conexus_extraction.copy.target import ARRIVAL, ROUND, ROUND_PREFIX
from conexus_extraction.copy.update import (
    APPLIED,
    ColumnTypeChanged,
    Mode,
    Removal,
    UpdateCounts,
    Updater,
)
from conexus_extraction.lake.athena import Athena, size_of
from tests.conftest import REGION, Task

NOTAS = ("TGFCAB", "sankhya__notas")
NFE = ("TGFNFE", "sankhya__notas_nfe")
JANELA = ("TGFEFDVMRSTDIA", "efd_st_media_diaria")
PARCEIROS = ("TGFPAR", "sankhya__parceiros")
WINDOW: Mode = {"kind": "WINDOW", "column": "DTREF", "reread": 2}
KEY_OF_WINDOW = ["codemp", "dtref", "codprod", "tipimposto", "tipmedia", "dtmov"]


def _records(properties: t.Mapping[str, str]) -> dict[int, dict[str, t.Any]]:
    return {
        int(name.removeprefix(ROUND_PREFIX)): json.loads(value)
        for name, value in properties.items()
        if name.startswith(ROUND_PREFIX)
    }


def _rows(task: Task, space: str, name: str) -> list[dict[str, t.Any]]:
    rows: list[dict[str, t.Any]] = task.lake.load_table((space, name)).scan().to_arrow().to_pylist()
    return rows


def _snapshot(task: Task, space: str, name: str) -> t.Any:
    return task.lake.load_table((space, name)).current_snapshot()


def _updater(task: Task) -> Updater:
    athena = Athena(boto3.client("athena", region_name=REGION), "conexus-lago", "catalogo")
    return Updater(task.lake, athena, lambda *_args, **_fields: None)


def _source(task: Task, spec: t.Any, name: str) -> dict[int, dict[str, t.Any]]:
    return {row["nunota"]: row for row in task.source(spec)[name]}


def test_a_atual_segue_a_fonte(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    task.change("notas/100000", {"acao": "ALTERAR"})
    task.change("notas/199999", {"acao": "CRIAR"})
    second = task.spec(NOTAS, whole=False, connection=first["connectionId"])
    assert task.run(second) == 0
    current = {row["nunota"]: row for row in _rows(task, "bronze", "sankhya__notas")}
    source = _source(task, second, "sankhya__notas")
    assert current.keys() == source.keys()
    assert {n: row["vlrnota"] for n, row in current.items()} == {
        n: Decimal(row["vlrnota"]).quantize(Decimal("1.000000000")) for n, row in source.items()
    }
    assert current[100000]["vlrnota"] == Decimal("1.000000000")
    assert task.aws.sent[-1]["tables"][0]["rows"] == len(source)
    merges = [sql for sql in task.athena.statements if sql.startswith("MERGE")]
    assert merges
    assert all(len(re.findall(r"\bWHEN\b", sql)) == 1 for sql in merges)
    widest = max(merges, key=len)
    assert widest.count(" = s.") >= 449


def test_a_limpeza(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    raw = task.lake.load_table(("raw", "sankhya__notas"))
    assert raw.scan().to_arrow().num_rows == 0
    assert not _records(raw.properties)
    entered = _rows(task, "bronze", "sankhya__notas")
    assert len(entered) == task.aws.sent[-1]["tables"][0]["rows"]
    task.change("notas/100000", {"acao": "ALTERAR"})
    assert task.run(task.spec(NOTAS, whole=False, connection=first["connectionId"])) == 0
    assert raw.refresh().scan().to_arrow().num_rows == 0
    assert len(_rows(task, "bronze", "sankhya__notas")) == len(entered)
    cleaned = [sql for sql in task.athena.statements if sql.startswith('DELETE FROM "raw"')]
    assert len(cleaned) == 2


def test_a_inteira_troca_tudo(task: Task) -> None:
    first = task.spec(NFE, whole=False)
    assert task.run(first) == 0
    [nunota] = [row["nunota"] for row in _rows(task, "bronze", "sankhya__notas_nfe")][:1]
    task.change(f"nfe/{nunota}")
    assert task.run(task.spec(NFE, whole=False, connection=first["connectionId"])) == 0
    current = {row["nunota"]: row for row in _rows(task, "bronze", "sankhya__notas_nfe")}
    source = _source(task, first, "sankhya__notas_nfe")
    assert current.keys() == source.keys()
    assert current[nunota]["xmlcanc"] == source[nunota]["xmlcanc"]
    assert "cancelamento" in current[nunota]["xmlcanc"]
    assert task.aws.sent[-1]["tables"][0]["whole"] is True


def test_o_xml_sem_historico(task: Task) -> None:
    first = task.spec(NOTAS, NFE, whole=False)
    assert task.run(first) == 0
    [nunota, gone, *_] = [row["nunota"] for row in _rows(task, "bronze", "sankhya__notas_nfe")]
    before = {row["nunota"]: row["xmlcanc"] for row in _rows(task, "bronze", "sankhya__notas_nfe")}
    task.change(f"nfe/{nunota}")
    task.change(f"notas/{gone}", {"acao": "APAGAR"})
    forced = task.spec(NOTAS, NFE, whole=True, connection=first["connectionId"])
    assert task.run(forced) == 0
    now = {row["nunota"]: row["xmlcanc"] for row in _rows(task, "bronze", "sankhya__notas_nfe")}
    assert now[nunota] != before[nunota]
    assert task.lake.load_table(("raw", "sankhya__notas_nfe")).scan().to_arrow().num_rows == 0
    assert gone not in {row["nunota"] for row in _rows(task, "bronze", "sankhya__notas")}
    assert gone not in now
    assert task.lake.load_table(("raw", "sankhya__notas")).scan().to_arrow().num_rows == 0


def test_a_limpeza_pula_o_historico(task: Task) -> None:
    nunota, order = _one_note(task)
    raw = task.lake.load_table(("raw", "sankhya__notas"))
    _round(task, "sankhya__notas", order, _note(task, nunota, **{ARRIVAL: 1}))
    task.athena.executions.clear()
    updated = _updater(task).update(
        "sankhya__notas", key=["nunota"], mode={"kind": "FULL"}, history=True, since=None
    )
    assert updated.rows > 0
    assert not [sql for sql in task.athena.statements if sql.startswith('DELETE FROM "raw"')]
    assert raw.refresh().scan().to_arrow().num_rows == 1
    assert not _records(raw.properties)
    _round(task, "sankhya__notas", order + 1, _note(task, nunota, **{ARRIVAL: 1}))
    _update_notas(task)
    assert raw.refresh().scan().to_arrow().num_rows == 0


def _round(
    task: Task,
    name: str,
    order: int,
    rows: pa.Table | None,
    *,
    complete: int | None = None,
    reread: dict[str, t.Any] | None = None,
    source: dict[str, int] | None = None,
) -> None:
    """What the target leaves of one round: its record, written when the table starts even with no
    row, and its rows."""
    raw = task.lake.load_table(("raw", name))
    if rows is not None and rows.num_rows:
        stamped = rows
        for column, values in ((ROUND, [order] * rows.num_rows), (ARRIVAL, None)):
            if values is None:
                continue
            at = stamped.schema.get_field_index(column)
            stamped = stamped.set_column(at, column, pa.array(values, type=pa.int64()))
        raw.append(stamped)
    with raw.transaction() as transaction:
        mark = {"complete": complete, "reread": reread, "source": source}
        transaction.set_properties({f"{ROUND_PREFIX}{order}": json.dumps(mark)})


def _set(rows: pa.Table, column: str, values: list[t.Any]) -> pa.Table:
    at = rows.schema.get_field_index(column)
    return rows.set_column(at, column, pa.array(values, type=rows.schema.field(column).type))


def _window_pass(
    task: Task, months: list[str], value: str, reread: tuple[str, str] | None = None
) -> None:
    """The raw rows and the record an incremental pass leaves: it reread `reread` and got
    `months`."""
    current = task.lake.load_table(("bronze", "efd_st_media_diaria")).scan().to_arrow()
    month = pc.utf8_slice_codeunits(pc.cast(current["dtref"], pa.string()), 0, 7)
    wanted = pc.and_(
        pc.is_in(month, pa.array(months, pa.string())), pc.equal(current["codprod"], 1)
    )
    brought = current.filter(wanted)
    count = brought.num_rows
    version = 10**15
    brought = _set(brought, "vlrmedia", [Decimal(value)] * count)
    brought = _set(brought, "_sdc_table_version", [version] * count)
    brought = _set(brought, ARRIVAL, list(range(count)))
    first, last = reread or (months[0], months[-1])
    _round(
        task,
        "efd_st_media_diaria",
        10**15,
        brought,
        reread={"from": first, "to": last, "version": version},
    )


def _rows_by_month(task: Task) -> dict[str, int]:
    months = (r["dtref"].isoformat()[:7] for r in _rows(task, "bronze", "efd_st_media_diaria"))
    return dict(sorted(Counter(months).items()))


@pytest.mark.parametrize(
    ("brought", "left", "kept"),
    [
        (["2026-09", "2026-11"], {"2026-09": 1, "2026-11": 1}, False),
        ([], {"2026-09": 2, "2026-10": 2, "2026-11": 2}, True),
    ],
    ids=["um mês do meio", "a janela inteira"],
)
def test_o_mes_que_a_fonte_esvaziou_sai_da_janela(
    task: Task, brought: list[str], left: dict[str, int], kept: bool
) -> None:
    assert task.run(task.spec(JANELA, whole=False)) == 0
    _window_pass(task, brought, "99", reread=("2026-09", "2026-11"))
    updated = _updater(task).update(
        "efd_st_media_diaria", key=KEY_OF_WINDOW, mode=WINDOW, history=False, since=None
    )
    outside = {"0208-12": 2, "2026-08": 2, "2109-07": 2}
    assert _rows_by_month(task) == dict(sorted((outside | left).items()))
    assert updated.rows == 6 + sum(left.values())
    assert updated.kept is kept


def test_a_janela_troca_o_que_leu(task: Task) -> None:
    first = task.spec(JANELA, whole=False)
    assert task.run(first) == 0
    before = _rows(task, "bronze", "efd_st_media_diaria")
    assert len(before) == 12
    _window_pass(task, ["2026-10", "2026-11"], "99")
    updater = _updater(task)
    updated = updater.update(
        "efd_st_media_diaria", key=KEY_OF_WINDOW, mode=WINDOW, history=False, since=None
    )
    assert updated.whole is False
    now = _rows(task, "bronze", "efd_st_media_diaria")
    by_month: dict[str, list[dict[str, t.Any]]] = {}
    for row in now:
        by_month.setdefault(row["dtref"].isoformat()[:7], []).append(row)
    assert {month: len(rows) for month, rows in by_month.items()} == {
        "0208-12": 2,
        "2026-08": 2,
        "2026-09": 2,
        "2026-10": 1,
        "2026-11": 1,
        "2109-07": 2,
    }
    assert {row["vlrmedia"] for row in by_month["2026-11"]} == {Decimal("99")}
    outside = [row for row in now if row["dtref"].isoformat()[:7] not in {"2026-10", "2026-11"}]
    assert sorted(outside, key=lambda r: (r["dtref"], r["codprod"])) == sorted(
        [row for row in before if row["dtref"].isoformat()[:7] not in {"2026-10", "2026-11"}],
        key=lambda r: (r["dtref"], r["codprod"]),
    )
    assert updated.rows == 10


def test_a_rodada_incremental_marca_o_que_releu(task: Task) -> None:
    first = task.spec(JANELA, whole=False)
    assert task.run(first) == 0
    raw = task.lake.load_table(("raw", "efd_st_media_diaria"))
    assert not _records(raw.properties)
    task.athena.keep_raw = True
    second = task.spec(JANELA, whole=False, connection=first["connectionId"])
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    assert task.run(second) == 0
    [record] = _records(raw.refresh().properties).values()
    assert record["complete"] is None
    mark = record["reread"]
    assert mark["from"] < mark["to"]
    first_version = raw.scan().to_arrow().column("_sdc_table_version").to_pylist()
    assert mark["version"] >= max(first_version)
    task.athena.refuse = lambda _sql: False
    task.athena.keep_raw = False
    _updater(task).update(
        "efd_st_media_diaria", key=KEY_OF_WINDOW, mode=WINDOW, history=False, since=None
    )
    assert not _records(raw.refresh().properties)
    assert [
        sql
        for sql in task.athena.statements
        if sql.startswith('DELETE FROM "bronze"') and f"<= '{mark['to']}'" in sql
    ]
    assert sum(_rows_by_month(task).values()) == 12


def test_a_coluna_nova_na_atual(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    column = task.change("colunas")["coluna"].lower()
    assert column not in task.lake.load_table(("bronze", "sankhya__notas")).schema().column_names
    again = task.spec(NOTAS, whole=False, connection=first["connectionId"])
    assert task.run(again) == 0
    current = task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow()
    assert column in current.column_names
    assert current.num_rows == task.aws.sent[-1]["tables"][0]["rows"]
    assert current.column(column).null_count >= current.num_rows - 4


def test_o_athena_recusa(task: Task) -> None:
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"]["code"] == "COPY_LAKE_WRITE_FAILED"
    assert result["outcome"]["table"] == "sankhya__notas"
    assert result["tables"][0]["rows"] is None
    assert task.lake.load_table(("raw", "sankhya__notas")).scan().to_arrow().num_rows > 100


def test_a_recusa_do_athena_diz_qual_instrucao_e_por_que(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    """As in the round of 2026-12-25: the first `MERGE` runs, the next does not find the table."""
    task.athena.unseen = lambda sql: sql.startswith("MERGE") and "THEN INSERT" in sql
    assert task.run(task.spec(NOTAS)) == 0
    query = next(query for query, ran in task.athena.executions.items() if "THEN INSERT" in ran.sql)
    [result] = task.aws.sent
    # Athena's sentence, without its catalog's path: that path carries the AWS account's number.
    sentence = "line 1:15: Table 'retida' does not exist"
    assert result["outcome"]["system"] == {
        "status": None,
        "code": "TABLE_NOT_FOUND",
        "message": sentence,
        "reference": query,
    }
    logged = capfd.readouterr().err
    [said] = [json.loads(line) for line in logged.splitlines() if '"UPDATE_FAILED"' in line]
    assert {
        name: said[name] for name in ("athena", "cause", "statement", "query", "retryable")
    } == {
        "athena": 1301,
        "cause": "TABLE_NOT_FOUND",
        "statement": "MERGE.INSERT.bronze",
        "query": query,
        "retryable": False,
    }
    assert said["message"] == sentence
    assert "111122223333" not in logged + json.dumps(result)


def test_a_frase_que_pode_citar_uma_celula_nao_sai_do_athena(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    """S41: a planted secret and a planted cell value are kept by Athena alone."""
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    task.athena.says = "INVALID_CAST_ARGUMENT: Cannot cast 'SEGREDO-plantado' to BIGINT: 'Maria'"
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    system = result["outcome"]["system"]
    assert (system["code"], system["message"]) == ("INVALID_CAST_ARGUMENT", None)
    logged = capfd.readouterr().err
    assert '"UPDATE_FAILED"' in logged
    for planted in ("SEGREDO", "Maria"):
        assert planted not in logged + json.dumps(task.aws.sent)


def test_a_inteira_nao_aplicada_nao_apaga_o_que_veio_depois(task: Task) -> None:
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    assert task.aws.sent[-1]["outcome"]["code"] == "COPY_LAKE_WRITE_FAILED"
    task.athena.refuse = lambda _sql: False
    task.change("notas/199998", {"acao": "CRIAR"})
    task.change("notas/100000", {"acao": "ALTERAR"})
    second = task.spec(NOTAS, whole=False, connection=first["connectionId"])
    assert task.run(second) == 0
    current = {row["nunota"]: row for row in _rows(task, "bronze", "sankhya__notas")}
    source = _source(task, second, "sankhya__notas")
    assert current.keys() == source.keys()
    assert current[100000]["vlrnota"] == Decimal("1.000000000")
    assert task.aws.sent[-1]["tables"][0]["rows"] == len(source)


def _keys(task: Task, name: str = "sankhya__notas") -> list[int]:
    return [row["nunota"] for row in _rows(task, "bronze", name)]


def _changed_on(rows: t.Iterable[dict[str, t.Any]], day: str, *, since: bool) -> set[int]:
    return {row["nunota"] for row in rows if (str(row["dtalter"])[:10] >= day) == since}


def test_a_data_mais_antiga_relida(task: Task) -> None:
    first = task.spec(NOTAS, whole=True, start_date="2026-10-01")
    assert task.run(first) == 0
    assert set(_keys(task)) == _changed_on(
        _source(task, first, "sankhya__notas").values(), "2026-10-01", since=True
    )
    older = task.spec(NOTAS, whole=True, start_date="2026-09-01", connection=first["connectionId"])
    assert task.run(older) == 0
    source = _source(task, older, "sankhya__notas").values()
    keys = _keys(task)
    assert len(keys) == len(set(keys))
    assert set(keys) == _changed_on(source, "2026-09-01", since=True)
    assert _changed_on(source, "2026-09-01", since=False)


def test_a_data_mais_nova_relida(task: Task) -> None:
    first = task.spec(NOTAS, whole=True)
    assert task.run(first) == 0
    source = _source(task, first, "sankhya__notas").values()
    assert set(_keys(task)) == {row["nunota"] for row in source}
    newer = task.spec(NOTAS, whole=True, start_date="2026-10-01", connection=first["connectionId"])
    assert task.run(newer) == 0
    assert set(_keys(task)) == _changed_on(source, "2026-10-01", since=True)
    assert _changed_on(source, "2026-10-01", since=False)


def test_a_data_mais_nova_nao_apaga(task: Task) -> None:
    first = task.spec(NOTAS, whole=True)
    assert task.run(first) == 0
    before = set(_keys(task))
    task.change("notas/100000", {"acao": "ALTERAR"})
    newer = task.spec(NOTAS, whole=False, start_date="2026-10-15", connection=first["connectionId"])
    assert task.run(newer) == 0
    assert set(_keys(task)) == before
    assert task.aws.sent[-1]["tables"][0]["whole"] is False


def _stale(task: Task, month: str, key: int) -> None:
    current = task.lake.load_table(("bronze", "efd_st_media_diaria"))
    rows = current.scan().to_arrow()
    where = pc.and_(
        pc.equal(pc.utf8_slice_codeunits(pc.cast(rows["dtref"], pa.string()), 0, 7), month),
        pc.equal(rows["codprod"], 1),
    )
    stale = rows.filter(where)
    for column, value in (("codprod", key), ("_sdc_table_version", 1)):
        at = stale.schema.get_field_index(column)
        stale = stale.set_column(
            at, column, pa.array([value] * stale.num_rows, type=stale.schema.field(column).type)
        )
    current.append(stale)


def test_a_janela_relida_desde_a_data(task: Task) -> None:
    first = task.spec(JANELA, whole=True)
    assert task.run(first) == 0
    _stale(task, "2026-09", 9001)
    _stale(task, "2026-11", 9002)
    again = task.spec(JANELA, whole=True, start_date="2026-10-10", connection=first["connectionId"])
    assert task.run(again) == 0
    now = _rows(task, "bronze", "efd_st_media_diaria")
    stale = {row["codprod"]: row["dtref"].isoformat()[:7] for row in now if row["codprod"] > 9000}
    assert stale == {9001: "2026-09"}
    months = {row["dtref"].isoformat()[:7] for row in now}
    assert {"2026-08", "2026-09", "2026-10", "2026-11"} <= months


def test_a_data_mais_nova_nao_apaga_a_janela(task: Task) -> None:
    assert task.run(task.spec(JANELA, whole=False)) == 0
    october = [
        row
        for row in _rows(task, "bronze", "efd_st_media_diaria")
        if row["dtref"].isoformat()[:7] == "2026-10"
    ]
    _window_pass(task, ["2026-11"], "99")
    _updater(task).update(
        "efd_st_media_diaria", key=KEY_OF_WINDOW, mode=WINDOW, history=False, since="2026-11-10"
    )
    now = [
        row
        for row in _rows(task, "bronze", "efd_st_media_diaria")
        if row["dtref"].isoformat()[:7] == "2026-10"
    ]
    assert len(now) == len(october)


def _note(task: Task, nunota: int, **values: t.Any) -> pa.Table:
    rows = task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow()
    row = rows.filter(pc.equal(rows["nunota"], nunota))
    for column, value in values.items():
        row = _set(row, column, [value])
    return row


def _update_notas(task: Task) -> None:
    _updater(task).update(
        "sankhya__notas",
        key=["nunota"],
        mode={"kind": "CHANGED", "column": "DTALTER"},
        history=False,
        since=None,
    )


def _note_of(task: Task, nunota: int) -> dict[str, t.Any]:
    [row] = [r for r in _rows(task, "bronze", "sankhya__notas") if r["nunota"] == nunota]
    return row


def _one_note(task: Task) -> tuple[int, int]:
    """A note of a first full copy, and the order after every real round's."""
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    [nunota, *_] = _keys(task)
    return nunota, first["order"] + 1000


def test_a_mesma_chave_duas_vezes_fica_com_a_mudanca_mais_nova(task: Task) -> None:
    nunota, order = _one_note(task)
    newer = datetime(2026, 11, 20, tzinfo=UTC)
    older = datetime(2026, 11, 1, tzinfo=UTC)
    rows = pa.concat_tables(
        [
            _note(task, nunota, dtalter=newer, vlrnota=Decimal("5"), **{ARRIVAL: 1}),
            _note(task, nunota, dtalter=older, vlrnota=Decimal("7"), **{ARRIVAL: 2}),
        ]
    )
    _round(task, "sankhya__notas", order, rows)
    _update_notas(task)
    assert _note_of(task, nunota)["vlrnota"] == Decimal("5")


def test_versoes_no_mesmo_milissegundo_vence_a_ultima_que_chegou(task: Task) -> None:
    nunota, order = _one_note(task)
    same = datetime(2026, 11, 20, tzinfo=UTC)
    rows = pa.concat_tables(
        [
            _note(
                task, nunota, dtalter=same, vlrnota=Decimal("5"), _sdc_sequence=9, **{ARRIVAL: 1}
            ),
            _note(
                task, nunota, dtalter=same, vlrnota=Decimal("7"), _sdc_sequence=1, **{ARRIVAL: 2}
            ),
        ]
    )
    _round(task, "sankhya__notas", order, rows)
    _update_notas(task)
    assert _note_of(task, nunota)["vlrnota"] == Decimal("7")


def test_o_relogio_da_tarefa_nao_decide_a_ordem(task: Task) -> None:
    """A task whose clock lags writes `_sdc_sequence` below the rows already applied."""
    nunota, order = _one_note(task)
    later = datetime(2026, 11, 20, tzinfo=UTC)
    row = _note(task, nunota, dtalter=later, vlrnota=Decimal("7"), _sdc_sequence=1, **{ARRIVAL: 1})
    _round(task, "sankhya__notas", order, row)
    _update_notas(task)
    assert _note_of(task, nunota)["vlrnota"] == Decimal("7")


def test_a_segunda_escrita_na_mesma_ordem_se_perde_e_por_isso_cada_tentativa_e_outra_rodada(
    task: Task,
) -> None:
    """The Hub tries a failed round again as a new round (#1942): an order is applied once."""
    nunota, order = _one_note(task)

    def write(at: int, day: int, value: str) -> Decimal:
        dtalter = datetime(2026, 11, day, tzinfo=UTC)
        row = _note(task, nunota, dtalter=dtalter, vlrnota=Decimal(value), **{ARRIVAL: 1})
        _round(task, "sankhya__notas", at, row)
        _update_notas(task)
        return t.cast(Decimal, _note_of(task, nunota)["vlrnota"])

    assert write(order, 20, "5") == Decimal("5")
    assert write(order, 21, "7") == Decimal("5"), "the rows of an applied order are dropped"
    assert task.lake.load_table(("raw", "sankhya__notas")).scan().to_arrow().num_rows == 0
    assert write(order + 1, 21, "7") == Decimal("7")


def test_as_rodadas_pendentes_sao_aplicadas_em_ordem(task: Task) -> None:
    """Two pending rounds, one cursor value: the later round wins, whatever its arrival count."""
    nunota, order = _one_note(task)
    same = datetime(2026, 11, 20, tzinfo=UTC)
    first = _note(task, nunota, dtalter=same, vlrnota=Decimal("5"), **{ARRIVAL: 100})
    second = _note(task, nunota, dtalter=same, vlrnota=Decimal("7"), **{ARRIVAL: 1})
    _round(task, "sankhya__notas", order, first)
    _round(task, "sankhya__notas", order + 1, second)
    task.athena.executions.clear()
    _update_notas(task)
    assert _note_of(task, nunota)["vlrnota"] == Decimal("7")
    assert len([sql for sql in task.athena.statements if sql.startswith("MERGE")]) == 4
    assert task.lake.load_table(("bronze", "sankhya__notas")).properties[APPLIED] == str(order + 1)


def test_a_tarefa_cai_no_meio_do_update_e_a_seguinte_aplica_as_duas(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    connection = first["connectionId"]
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    task.change("notas/100000", {"acao": "ALTERAR"})
    task.change("notas/199997", {"acao": "CRIAR"})
    fallen = task.spec(NOTAS, whole=False, connection=connection)
    assert task.run(fallen) == 0
    assert task.aws.sent[-1]["outcome"]["code"] == "COPY_LAKE_WRITE_FAILED"
    task.athena.refuse = lambda _sql: False
    task.change("notas/100000", {"acao": "ALTERAR"})
    task.athena.executions.clear()
    following = task.spec(NOTAS, whole=False, connection=connection)
    assert task.run(following) == 0
    current = {row["nunota"]: row for row in _rows(task, "bronze", "sankhya__notas")}
    source = _source(task, following, "sankhya__notas")
    assert current.keys() == source.keys()
    assert {n: row["vlrnota"] for n, row in current.items()} == {
        n: Decimal(row["vlrnota"]).quantize(Decimal("1.000000000")) for n, row in source.items()
    }
    assert len([sql for sql in task.athena.statements if sql.startswith("MERGE")]) == 4
    assert not _records(task.lake.load_table(("raw", "sankhya__notas")).properties)


def _nfe(task: Task) -> tuple[pa.Table, int]:
    """The `bronze` of a first full pass over the NFE table, and the order after it."""
    first = task.spec(NFE, whole=False)
    assert task.run(first) == 0
    current = task.lake.load_table(("bronze", "sankhya__notas_nfe")).scan().to_arrow()
    assert current.num_rows >= 3
    return current.sort_by("nunota"), first["order"] + 1000


def _update_nfe(task: Task) -> UpdateCounts:
    return _updater(task).update(
        "sankhya__notas_nfe", key=["nunota"], mode={"kind": "FULL"}, history=False, since=None
    )


def _generation(rows: pa.Table, version: int) -> pa.Table:
    rows = _set(rows, "_sdc_table_version", [version] * rows.num_rows)
    return _set(rows, ARRIVAL, list(range(rows.num_rows)))


def test_a_rodada_vazia_que_completa_a_geracao_apaga_a_velha(task: Task) -> None:
    """A round brings part of a new generation, the next completes it with no row, and a third
    starts another pass before the update runs."""
    current, order = _nfe(task)
    generation = 10**15
    kept = current.slice(0, 1)
    _round(task, "sankhya__notas_nfe", order, _generation(kept, generation))
    _update_nfe(task)
    _round(task, "sankhya__notas_nfe", order + 1, None, complete=generation)
    _round(task, "sankhya__notas_nfe", order + 2, _generation(current.slice(1, 1), generation + 1))
    updated = _update_nfe(task)
    assert sorted(_keys(task, "sankhya__notas_nfe")) == current["nunota"].to_pylist()[:2]
    assert updated.whole is True


def test_a_full_retomada_mantem_a_geracao(task: Task) -> None:
    current, order = _nfe(task)
    generation = 10**15
    half = current.num_rows // 2
    _round(task, "sankhya__notas_nfe", order, _generation(current.slice(0, half), generation))
    _update_nfe(task)
    _round(
        task,
        "sankhya__notas_nfe",
        order + 1,
        _generation(current.slice(half), generation),
        complete=generation,
    )
    _update_nfe(task)
    assert sorted(_keys(task, "sankhya__notas_nfe")) == current["nunota"].to_pylist()


def test_a_queda_entre_a_current_e_a_raw(task: Task) -> None:
    """The `bronze` kept the applied order and the `raw` still holds that round: nothing is
    applied again, its record and rows leave, and the next round is not lost."""
    nunota, order = _one_note(task)
    same = datetime(2026, 11, 20, tzinfo=UTC)
    _round(
        task,
        "sankhya__notas",
        order,
        _note(task, nunota, dtalter=same, vlrnota=Decimal("5"), **{ARRIVAL: 1}),
    )
    _update_notas(task)
    left = _note(task, nunota, dtalter=same, vlrnota=Decimal("9"), **{ARRIVAL: 1})
    _round(task, "sankhya__notas", order, left)
    task.athena.executions.clear()
    _update_notas(task)
    raw = task.lake.load_table(("raw", "sankhya__notas"))
    assert not [sql for sql in task.athena.statements if sql.startswith("MERGE")]
    assert _note_of(task, nunota)["vlrnota"] == Decimal("5")
    assert not _records(raw.properties)
    assert raw.scan().to_arrow().num_rows == 0
    _round(task, "sankhya__notas", order, left)
    _round(
        task,
        "sankhya__notas",
        order + 1,
        _note(task, nunota, dtalter=same, vlrnota=Decimal("7"), **{ARRIVAL: 1}),
    )
    _update_notas(task)
    assert _note_of(task, nunota)["vlrnota"] == Decimal("7")


def test_o_historico_nao_devolve_a_nota_apagada(task: Task) -> None:
    task.athena.keep_raw = True
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    assert 100001 in _keys(task)
    task.change("notas/100001", {"acao": "APAGAR"})
    forced = task.spec(NOTAS, whole=True, connection=first["connectionId"])
    assert task.run(forced) == 0
    assert 100001 not in _keys(task)
    task.change("notas/100000", {"acao": "ALTERAR"})
    assert task.run(task.spec(NOTAS, whole=False, connection=first["connectionId"])) == 0
    assert 100001 not in _keys(task)
    raw = task.lake.load_table(("raw", "sankhya__notas"))
    assert raw.scan().to_arrow().num_rows > len(_keys(task))
    applied = int(task.lake.load_table(("bronze", "sankhya__notas")).properties[APPLIED])
    assert applied == max(raw.scan().to_arrow().column(ROUND).to_pylist())
    assert not _records(raw.refresh().properties)


def _emptied(table: str) -> dict[str, t.Any]:
    return {"kind": "ERROR", "code": "COPY_SOURCE_EMPTIED", "table": table, "system": None}


def _counted(task: Task, name: str) -> int:
    return len(_rows(task, "bronze", name))


def _nfe_emptied(task: Task) -> tuple[str, int]:
    """A copy of the notes and their NF-e, then a source that answers no NF-e."""
    first = task.spec(NOTAS, NFE, whole=False)
    assert task.run(first) == 0
    held = _counted(task, "sankhya__notas_nfe")
    assert held > 0
    task.change("esvaziar/TGFNFE")
    return first["connectionId"], held


def _again(task: Task, connection: str, *, may_empty: bool = False) -> dict[str, t.Any]:
    spec = task.spec(NOTAS, NFE, whole=False, connection=connection)
    if may_empty:
        spec["tables"][1]["whole"] = True
        spec["tables"][1]["mayEmpty"] = True
    assert task.run(spec) == 0
    return task.aws.sent[-1]


def test_a_tabela_que_volta_sem_linha_fica_e_as_outras_seguem(task: Task) -> None:
    connection, held = _nfe_emptied(task)
    task.change("notas/100000", {"acao": "ALTERAR"})
    result = _again(task, connection)
    assert result["outcome"] == _emptied("sankhya__notas_nfe")
    assert _counted(task, "sankhya__notas_nfe") == held
    assert result["tables"][1]["rows"] == held
    assert _note_of(task, 100000)["vlrnota"] == Decimal("1.000000000")


def test_a_rodada_seguinte_recusa_de_novo_vazia_e_completa_com_linhas(task: Task) -> None:
    connection, held = _nfe_emptied(task)
    assert _again(task, connection)["outcome"] == _emptied("sankhya__notas_nfe")
    assert _again(task, connection)["outcome"] == _emptied("sankhya__notas_nfe")
    assert _counted(task, "sankhya__notas_nfe") == held
    task.change("devolver/TGFNFE")
    assert _again(task, connection)["outcome"] == {"kind": "COMPLETE"}
    assert _counted(task, "sankhya__notas_nfe") == held


def test_a_rodada_que_a_pessoa_confirmou_esvazia_so_se_vier_vazia(task: Task) -> None:
    connection, held = _nfe_emptied(task)
    assert _again(task, connection)["outcome"] == _emptied("sankhya__notas_nfe")
    task.change("devolver/TGFNFE")
    assert _again(task, connection, may_empty=True)["outcome"] == {"kind": "COMPLETE"}
    assert _counted(task, "sankhya__notas_nfe") == held
    task.change("esvaziar/TGFNFE")
    assert _again(task, connection, may_empty=True)["outcome"] == {"kind": "COMPLETE"}
    assert _counted(task, "sankhya__notas_nfe") == 0
    assert _again(task, connection)["outcome"] == {"kind": "COMPLETE"}


def test_a_confirmacao_esvazia_a_tabela_lida_por_mes(task: Task) -> None:
    source, name = JANELA
    first = task.spec(JANELA, whole=False)
    assert task.run(first) == 0
    held = _counted(task, name)
    task.change(f"esvaziar/{source}")
    plain = task.spec(JANELA, whole=False, connection=first["connectionId"])
    assert task.run(plain) == 0
    assert task.aws.sent[-1]["outcome"] == _emptied(name)
    assert _counted(task, name) == held
    confirmed = task.spec(JANELA, whole=True, connection=first["connectionId"])
    confirmed["tables"][0]["mayEmpty"] = True
    assert task.run(confirmed) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    assert _counted(task, name) == 0


@pytest.mark.parametrize(
    ("table", "emptied", "start_date", "outcome"),
    [
        (NOTAS, False, "2026-11-23", {"kind": "COMPLETE"}),
        (NOTAS, True, "2026-10-01", _emptied("sankhya__notas")),
        # A date does not limit a register: every row it holds would leave.
        (PARCEIROS, True, "2099-01-01", _emptied("sankhya__parceiros")),
    ],
    ids=[
        "nada desde a data",
        "a fonte vazia com notas desde a data",
        "o cadastro vazio com a data depois de tudo",
    ],
)
def test_ler_de_novo_desde_uma_data(
    task: Task,
    table: tuple[str, str],
    emptied: bool,
    start_date: str,
    outcome: dict[str, t.Any],
) -> None:
    source, name = table
    first = task.spec(table, whole=False)
    assert task.run(first) == 0
    held = _counted(task, name)
    assert held > 0
    if emptied:
        task.change(f"esvaziar/{source}")
    again = task.spec(table, whole=True, start_date=start_date, connection=first["connectionId"])
    assert task.run(again) == 0
    assert task.aws.sent[-1]["outcome"] == outcome
    assert _counted(task, name) == (held if emptied else 0)


def test_a_inteira_retomada_que_termina_numa_pagina_vazia(task: Task) -> None:
    nunota, order = _one_note(task)
    version = 10**15
    row = _note(task, nunota, _sdc_table_version=version, **{ARRIVAL: 1})
    _round(task, "sankhya__notas", order, row)
    _round(task, "sankhya__notas", order + 1, None, complete=version)
    updated = _updater(task).update(
        "sankhya__notas", key=["nunota"], mode={"kind": "FULL"}, history=False, since=None
    )
    size = int(_snapshot(task, "bronze", "sankhya__notas").summary["total-files-size"])
    assert updated == UpdateCounts(rows=1, whole=True, kept=False, bytes=size)


def test_a_rodada_que_leu_linha_nao_pergunta_nada_a_mais(task: Task) -> None:
    first = task.spec(NFE, whole=False)
    assert task.run(first) == 0
    task.athena.executions.clear()
    assert task.run(task.spec(NFE, whole=False, connection=first["connectionId"])) == 0
    asked = [sql.split(" ", 1)[0] for sql in task.athena.statements]
    # The count, then the size of the table's newest version.
    assert asked == ["MERGE", "MERGE", "DELETE", "DELETE", "SELECT", "SELECT"]


def test_a_leitura_que_perde_as_paginas_no_meio_nao_tira_linha_da_atual(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    held = _counted(task, "sankhya__notas")
    task.change("paginas", {"depois": 1, "vazias": 1000})
    again = task.spec(NOTAS, whole=True, connection=first["connectionId"])
    assert task.run(again) == 0
    assert _counted(task, "sankhya__notas") == held
    assert task.aws.sent[-1]["outcome"]["code"] == "COPY_SOURCE_UNREACHABLE"


def test_o_total_do_lago_deixa_de_fora_os_meses_guardados(task: Task) -> None:
    first = task.spec(JANELA, whole=True)
    assert task.run(first) == 0
    again = task.spec(JANELA, whole=True, start_date="2026-10-10", connection=first["connectionId"])
    assert task.run(again) == 0
    [table] = task.aws.sent[-1]["tables"]
    asked = [
        row
        for row in _rows(task, "bronze", "efd_st_media_diaria")
        if row["dtref"].isoformat()[:7] >= "2026-10"
    ]
    assert table["rows"] > len(asked) > 0, "the older months stay in the lake"
    assert table["totals"] == {"before": len(asked), "after": len(asked), "lake": len(asked)}


def test_a_rodada_que_le_o_que_mudou_nao_tem_total(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    second = task.spec(NOTAS, whole=False, connection=first["connectionId"])
    assert task.run(second) == 0
    totals = [result["tables"][0]["totals"] for result in task.aws.sent]
    assert totals[0] is not None
    assert totals[1] is None


def test_a_contagem_de_outra_versao_nao_vira_total(task: Task) -> None:
    assert task.run(task.spec(NFE, whole=False)) == 0
    rows, version = _nfe(task)
    name = NFE[1]
    older = {"version": version - 1, "before": 1, "after": 1}
    _round(task, name, 10**15, None, complete=version, source=older)
    updated = _update_nfe(task)
    assert updated.totals is None
    _round(task, name, 10**15 + 1, None, complete=version, source={**older, "version": version})
    assert _update_nfe(task).totals == {"before": 1, "after": 1, "lake": rows.num_rows}


NUMNOTA_DECIMAL = {"coluna": "NUMNOTA", "tipo": "F", "precisao": 12, "escala": 2}
CHANGED_NUMNOTA = {
    "name": "numnota",
    "from": {"type": "bigint", "decimal": None},
    "to": {"type": "numeric", "decimal": {"precision": 12, "scale": 2}},
}


def _type_of(task: Task, space: str, name: str, column: str) -> str:
    schema = task.lake.load_table((space, name)).schema()
    assert [field.name for field in schema.fields].count(column) == 1
    return str(schema.find_field(column).field_type)


def test_a_coluna_que_mudou_de_tipo_trava_so_a_tabela_dela_ate_a_leitura_inteira(
    task: Task,
) -> None:
    first = task.spec(NOTAS, NFE, whole=False)
    assert task.run(first) == 0
    held = _rows(task, "bronze", "sankhya__notas")
    task.change("tipo/TGFCAB", NUMNOTA_DECIMAL)
    [nunota, *_] = [row["nunota"] for row in _rows(task, "bronze", "sankhya__notas_nfe")]
    task.change(f"nfe/{nunota}")
    again = task.spec(NOTAS, NFE, whole=False, connection=first["connectionId"])
    assert task.run(again) == 0
    result = task.aws.sent[-1]
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_COLUMN_TYPE_CHANGED",
        "table": "sankhya__notas",
        "system": None,
        "column": CHANGED_NUMNOTA,
    }
    assert _type_of(task, "raw", "sankhya__notas", "numnota") == "long"
    assert _rows(task, "bronze", "sankhya__notas") == held
    nfe = {row["nunota"]: row["xmlcanc"] for row in _rows(task, "bronze", "sankhya__notas_nfe")}
    assert "cancelamento" in nfe[nunota], "the round's other table is applied"

    whole = task.spec(NOTAS, whole=True, connection=first["connectionId"])
    assert task.run(whole) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    for space in ("raw", "bronze"):
        assert _type_of(task, space, "sankhya__notas", "numnota") == "decimal(12, 2)"
    current = _rows(task, "bronze", "sankhya__notas")
    source = _source(task, whole, "sankhya__notas")
    assert {row["nunota"] for row in current} == source.keys()
    assert all(row["numnota"] == Decimal(source[row["nunota"]]["numnota"]) for row in current)
    assert all(row["numnota"] is not None for row in current)

    assert task.run(task.spec(NOTAS, whole=False, connection=first["connectionId"])) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}


def test_a_tabela_inteira_troca_ate_a_coluna_chave_na_propria_rodada(task: Task) -> None:
    first = task.spec(NFE, whole=False)
    assert task.run(first) == 0
    task.change("tipo/TGFNFE", {"coluna": "NUNOTA", "tipo": "F", "precisao": 12, "escala": 0})
    again = task.spec(NFE, whole=False, connection=first["connectionId"])
    assert task.run(again) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    for space in ("raw", "bronze"):
        assert _type_of(task, space, "sankhya__notas_nfe", "nunota") == "decimal(12, 0)"
    current = _rows(task, "bronze", "sankhya__notas_nfe")
    source = _source(task, again, "sankhya__notas_nfe")
    assert sorted(row["nunota"] for row in current) == sorted(Decimal(n) for n in source)


def test_a_atual_nao_troca_a_coluna_sem_a_leitura_inteira_que_a_enche(task: Task) -> None:
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    held = _rows(task, "bronze", "sankhya__notas")
    task.change("tipo/TGFCAB", NUMNOTA_DECIMAL)
    raw = task.lake.load_table(("raw", "sankhya__notas"))
    with raw.update_schema() as update:
        update.delete_column("numnota")
        update.add_column("numnota", DecimalType(12, 2))
    with raw.transaction() as transaction:
        record = {"complete": None, "reread": None, "read": 0}
        transaction.set_properties({f"{ROUND_PREFIX}{first['order'] + 1}": json.dumps(record)})
    with pytest.raises(ColumnTypeChanged) as refused:
        _updater(task).update(
            "sankhya__notas",
            key=["nunota"],
            mode={"kind": "CHANGED", "column": "DTALTER"},
            history=False,
            since=None,
        )
    assert refused.value.column == CHANGED_NUMNOTA
    assert _type_of(task, "bronze", "sankhya__notas", "numnota") == "long"
    assert _rows(task, "bronze", "sankhya__notas") == held


def test_o_cancelamento_de_duas_impressoras_sao_duas_linhas(task: Task) -> None:
    assert task.run(task.spec(("TGFCAN", "sankhya__notas_canceladas"), whole=False)) == 0
    rows = _rows(task, "bronze", "sankhya__notas_canceladas")
    assert sorted(row["codmaq"] for row in rows) == [0, 2]


EXCLUIDAS = ("TGFCAB_EXC", "sankhya__notas_excluidas")
ITENS = ("TGFITE", "sankhya__itens")
ITENS_EXCLUIDOS = ("TGFITE_EXC", "sankhya__itens_excluidos")


def _note_change(task: Task, nunota: int, action: str, at: str) -> None:
    task.change(f"notas/{nunota}", {"acao": action, "dtalter": at})


def _rounds(
    task: Task, *tables: tuple[str, str], between: t.Sequence[t.Callable[[], None]]
) -> dict[str, dict[str, t.Any]]:
    """A first load, then a round after each change of the source; the last result by table."""
    first = task.spec(*tables, whole=False)
    assert task.run(first) == 0
    for change in between:
        change()
        assert task.run(task.spec(*tables, whole=False, connection=first["connectionId"])) == 0
        assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    return {table["name"]: table for table in task.aws.sent[-1]["tables"]}


def test_a_nota_excluida_sai_na_rodada_da_lista(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    # The last edit the lake holds is of the same second as the deletion.
    at = "2026-11-20 10:00:00"
    result = _rounds(
        task,
        NOTAS,
        EXCLUIDAS,
        between=[
            lambda: _note_change(task, 100000, "ALTERAR", at),
            lambda: _note_change(task, 100000, "EXCLUIR", at),
        ],
    )
    keys = _keys(task)
    assert 100000 not in keys
    assert 100001 in keys
    assert 100000 in _keys(task, "sankhya__notas_excluidas"), "the list keeps the record"
    assert result["sankhya__notas"]["rows"] == len(keys), "counted after the removal"
    logged = [json.loads(line) for line in capfd.readouterr().err.splitlines() if "ROWS_" in line]
    assert (logged[-1]["table"], logged[-1]["rows"]) == ("sankhya__notas", 1)


def test_a_chave_que_voltou_fica(task: Task) -> None:
    def deleted_and_back() -> None:
        _note_change(task, 100000, "EXCLUIR", "2026-11-20 10:00:00")
        _note_change(task, 100000, "CRIAR", "2026-11-20 10:00:01")

    _rounds(task, NOTAS, EXCLUIDAS, between=[deleted_and_back])
    assert 100000 in _keys(task)


def test_a_chave_usada_de_novo_numa_rodada_seguinte_fica(task: Task) -> None:
    """The list still says the key was gone, in an earlier round than the one that brought it. A
    later deletion moves the list's point past this one, so it is not asked about again."""

    def two_deletions() -> None:
        _note_change(task, 100000, "EXCLUIR", "2026-11-20 10:00:00")
        _note_change(task, 100001, "EXCLUIR", "2026-11-20 11:00:00")

    _rounds(
        task,
        NOTAS,
        EXCLUIDAS,
        between=[
            two_deletions,
            lambda: _note_change(task, 100000, "CRIAR", "2026-11-20 12:00:00"),
            lambda: None,
        ],
    )
    assert 100000 in _keys(task)
    listed = _rows(task, "bronze", "sankhya__notas_excluidas")
    assert [row["_conexus_ausente"] for row in listed if row["nunota"] == 100000] == [True]


def test_a_nota_excluida_entre_a_leitura_dela_e_a_da_lista_sai(task: Task) -> None:
    """One round brings the note and, deleted before the list was read, its absent entry."""
    first = task.spec(NOTAS, EXCLUIDAS, whole=False)
    assert task.run(first) == 0
    [nunota, *_], order = _keys(task), first["order"] + 1000
    _round(task, "sankhya__notas", order, _note(task, nunota, **{ARRIVAL: 1}))
    listed = task.lake.load_table(("bronze", "sankhya__notas_excluidas")).scan().to_arrow()
    entry = _set(_set(listed.slice(0, 1), "nunota", [nunota]), ARRIVAL, [1])
    _round(task, "sankhya__notas_excluidas", order, entry)
    updater = _updater(task)
    updater.update(
        "sankhya__notas_excluidas",
        key=["nunota", "dhexclusao"],
        mode={"kind": "CHANGED", "column": "DHEXCLUSAO"},
        history=False,
        since=None,
    )
    updater.update(
        "sankhya__notas",
        key=["nunota"],
        mode={"kind": "CHANGED", "column": "DTALTER"},
        history=False,
        since=None,
        removals=[Removal("sankhya__notas_excluidas", ["nunota"])],
    )
    assert nunota not in _keys(task)


def test_duas_exclusoes_da_mesma_chave_valem_pela_ultima(task: Task) -> None:
    def deleted_and_back() -> None:
        _note_change(task, 100000, "EXCLUIR", "2026-11-20 10:00:00")
        _note_change(task, 100000, "CRIAR", "2026-11-20 11:00:00")

    def gone_again() -> None:
        deleted_and_back()
        _note_change(task, 100000, "EXCLUIR", "2026-11-20 12:00:00")

    # Both rows of the key reach the list as absent in one round: Athena fails the removal unless
    # its source holds one row of them.
    _rounds(task, NOTAS, EXCLUIDAS, between=[gone_again])
    assert 100000 not in _keys(task)
    assert _keys(task, "sankhya__notas_excluidas").count(100000) == 2


def test_a_linha_viva_que_esta_na_lista_fica(task: Task) -> None:
    """One note changed before its key's removal, and one item with no change date: the source
    still has both."""
    first = task.spec(NOTAS, EXCLUIDAS, ITENS, ITENS_EXCLUIDOS, whole=False)
    assert task.run(first) == 0
    undated = [row for row in _rows(task, "bronze", "sankhya__itens") if row["dtalter"] is None]
    [(nunota, sequencia)] = [(row["nunota"], row["sequencia"]) for row in undated]
    _note_change(task, nunota, "LISTAR", "2026-11-20 10:00:00")
    assert (
        task.run(
            task.spec(
                NOTAS,
                EXCLUIDAS,
                ITENS,
                ITENS_EXCLUIDOS,
                whole=False,
                connection=first["connectionId"],
            )
        )
        == 0
    )
    items = {(row["nunota"], row["sequencia"]) for row in _rows(task, "bronze", "sankhya__itens")}
    assert (nunota, sequencia) in items
    assert nunota in _keys(task)
    listed = _rows(task, "bronze", "sankhya__itens_excluidos")
    assert {row["_conexus_ausente"] for row in listed if row["nunota"] == nunota} == {False}


def test_a_lista_sozinha_nao_mexe_em_nada(task: Task) -> None:
    result = _rounds(task, EXCLUIDAS, between=[lambda: None])
    assert result["sankhya__notas_excluidas"]["rows"] == 1
    assert not [sql for sql in task.athena.statements if "_conexus_saiu" in sql]


def test_a_chave_trocada_para_decimal_ainda_sai_pela_lista_que_a_guarda_inteira(task: Task) -> None:
    """The whole read replaces the notes' key with a decimal; the removal list keeps it as a whole
    number, and its `MERGE` still matches the two."""
    first = task.spec(NOTAS, EXCLUIDAS, whole=False)
    assert task.run(first) == 0
    connection = first["connectionId"]
    task.change("tipo/TGFCAB", {"coluna": "NUNOTA", "tipo": "F", "precisao": 12, "escala": 0})
    assert task.run(task.spec(NOTAS, EXCLUIDAS, whole=True, connection=connection)) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    _note_change(task, 100000, "EXCLUIR", "2026-11-20 10:00:00")
    assert task.run(task.spec(NOTAS, EXCLUIDAS, whole=False, connection=connection)) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    assert _type_of(task, "bronze", "sankhya__notas", "nunota") == "decimal(12, 0)"
    assert _type_of(task, "bronze", "sankhya__notas_excluidas", "nunota") == "long"
    keys = _keys(task)
    assert Decimal(100000) not in keys
    assert Decimal(100001) in keys


def test_size_of_the_applied_table(task: Task) -> None:
    spec = task.spec(NOTAS, NFE)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    for table in result["tables"]:
        summary = _snapshot(task, "bronze", table["name"]).summary
        assert table["bytes"] == int(summary["total-files-size"])
        assert table["bytes"] > 0


def test_a_table_with_no_version_has_no_size(task: Task) -> None:
    task.lake.create_namespace_if_not_exists("bronze")
    task.lake.create_table(("bronze", "sem_versao"), schema=pa.schema([("id", pa.int64())]))
    athena = Athena(boto3.client("athena", region_name=REGION), "conexus-lago", "catalogo")
    said: list[tuple[str, dict[str, t.Any]]] = []
    unread = size_of(
        athena, "bronze", "sem_versao", lambda event, **fields: said.append((event, fields))
    )
    assert unread is None
    assert said == [
        ("LAKE_SIZE_UNREAD", {"area": "bronze", "table": "sem_versao", "error": "NO_TOTAL"})
    ]
