from __future__ import annotations

import json
import typing as t
import urllib.request
from decimal import Decimal

import pytest
from pyiceberg.serializers import FromInputFile
from pyiceberg.table import Table

from conexus_extraction.target import ARRIVAL, ROUND, ROUND_PREFIX
from tests.conftest import Task

NOTAS = ("TGFCAB", "sankhya_notas")
NFE = ("TGFNFE", "sankhya_notas_nfe")
SDC = {
    "_sdc_extracted_at",
    "_sdc_received_at",
    "_sdc_batched_at",
    "_sdc_deleted_at",
    "_sdc_sequence",
    "_sdc_table_version",
    "_sdc_sync_started_at",
    ROUND,
    ARRIVAL,
}


@pytest.fixture(autouse=True)
def _raw_stays(task: Task) -> None:
    task.athena.keep_raw = True


def _records(properties: t.Mapping[str, str]) -> list[dict[str, t.Any]]:
    return [json.loads(v) for name, v in properties.items() if name.startswith(ROUND_PREFIX)]


def _when_marked(table: Table, said: str = "complete") -> tuple[dict[str, t.Any], int] | None:
    """The record as it first said `said`, by default that the pass was complete, and the rows `raw`
    held then; the update takes it off later."""
    log = table.metadata.metadata_log
    logged = (FromInputFile.table_metadata(table.io.new_input(e.metadata_file)) for e in log)
    for metadata in (*logged, table.metadata):
        for record in _records(metadata.properties):
            if record.get(said) is not None:
                snapshot = metadata.current_snapshot()
                summary = None if snapshot is None else snapshot.summary
                return record, 0 if summary is None else int(summary["total-records"] or 0)
    return None


def test_a_passada_inteira_chega_a_bruta(task: Task) -> None:
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    source = task.source(spec)["sankhya_notas"]
    raw = task.lake.load_table(("raw", "sankhya_notas"))
    lake = raw.scan().to_arrow()
    assert lake.num_rows == len(source)
    assert {"_sdc_sequence", "_sdc_table_version"} <= set(lake.column_names)
    [version] = set(lake.column("_sdc_table_version").to_pylist())
    assert set(lake.column(ROUND).to_pylist()) == {spec["order"]}
    marked = {"complete": version, "reread": None, "read": len(source)}
    assert _when_marked(raw) == (marked, len(source))
    assert str(lake.schema.field("vlrnota").type) == "decimal128(38, 9)"
    assert sum(lake.column("vlrnota").to_pylist()) == sum(Decimal(r["vlrnota"]) for r in source)
    assert Decimal("1234567890123.123456") in lake.column("vlrnota").to_pylist()


def test_a_tabela_larga(task: Task) -> None:
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    source = task.source(spec)["sankhya_notas"]
    lake = task.lake.load_table(("raw", "sankhya_notas")).scan().to_arrow()
    assert len(set(lake.column_names) - SDC) == 450
    assert set(lake.column_names) - SDC == set(source[0])
    assert lake.num_rows == len(source)


def test_a_origem_e_o_rotulo_no_catalogo(task: Task) -> None:
    assert task.run(task.spec(NOTAS, NFE)) == 0
    for area in ("raw", "current"):
        notas = task.lake.load_table((area, "sankhya_notas")).properties
        assert notas["conexus.origem"] == "TGFCAB"
        assert notas["conexus.rotulo"] == "Notas e pedidos"
        nfe = task.lake.load_table((area, "sankhya_notas_nfe")).properties
        assert nfe["conexus.significado.xml"] == "NFE_XML"
        assert "conexus.significado.xml" not in notas


def test_o_xml_inteiro(task: Task) -> None:
    spec = task.spec(NFE)
    assert task.run(spec) == 0
    source = {row["nunota"]: row["xml"] for row in task.source(spec)["sankhya_notas_nfe"]}
    lake = task.lake.load_table(("raw", "sankhya_notas_nfe")).scan().to_arrow()
    copied = dict(
        zip(lake.column("nunota").to_pylist(), lake.column("xml").to_pylist(), strict=True)
    )
    assert copied == source
    assert max(len(xml.encode()) for xml in copied.values()) > 1_048_576


def test_o_valor_com_dez_casas_e_arredondado_e_contado(task: Task) -> None:
    report = task.feed("arredonda.jsonl", {"teste_decimal": "TESTE"})
    assert report["failed"] is None
    assert report["tables"]["teste_decimal"] == {"read": 7, "written": 7, "rounded": 5}
    lake = task.lake.load_table(("raw", "teste_decimal")).scan().to_arrow()
    assert str(lake.schema.field("valor").type) == "decimal128(38, 9)"
    assert dict(
        zip(lake.column("codigo").to_pylist(), lake.column("valor").to_pylist(), strict=True)
    ) == {
        1: Decimal("0.123456789"),
        2: Decimal("0.123456790"),
        3: Decimal("1.5"),
        4: Decimal("-0.123456790"),
        5: Decimal("0.333333333"),
        6: None,
        7: Decimal("0.123456789"),
    }


def test_a_contagem_soma_os_lotes_da_tabela(task: Task) -> None:
    report = task.feed("arredonda.jsonl", {"teste_decimal": "TESTE"}, batch_size_rows=3)
    assert report["failed"] is None
    assert report["tables"]["teste_decimal"] == {"read": 7, "written": 7, "rounded": 5}
    lake = task.lake.load_table(("raw", "teste_decimal"))
    assert len(lake.inspect.snapshots()) == 3


def test_a_ordem_segue_a_chegada_entre_os_lotes(task: Task) -> None:
    report = task.feed("arredonda.jsonl", {"teste_decimal": "TESTE"}, batch_size_rows=3)
    assert report["failed"] is None
    lake = task.lake.load_table(("raw", "teste_decimal")).scan().to_arrow()
    arrived = dict(
        zip(lake.column("codigo").to_pylist(), lake.column(ARRIVAL).to_pylist(), strict=True)
    )
    assert [arrived[code] for code in range(1, 8)] == sorted(arrived.values())
    assert len(set(arrived.values())) == 7


def test_a_rodada_fica_registrada_mesmo_sem_linha(task: Task) -> None:
    report = task.feed("sem-linha.jsonl", {"teste_colunas": "TESTE"})
    assert report["failed"] is None
    raw = task.lake.load_table(("raw", "teste_colunas"))
    assert raw.scan().to_arrow().num_rows == 0
    assert _records(raw.properties) == [{"complete": None, "reread": None, "read": 0}]
    # The task's beat says the table is being copied before its first row.
    assert report["tables"] == {"teste_colunas": {"read": 0, "written": 0, "rounded": 0}}


def test_a_escala_do_dicionario(task: Task) -> None:
    report = task.feed("escala-declarada.jsonl", {"teste_decimal": "TESTE"})
    assert report["failed"] is None
    assert report["tables"]["teste_decimal"]["rounded"] == 0
    lake = task.lake.load_table(("raw", "teste_decimal")).scan().to_arrow()
    assert str(lake.schema.field("valor").type) == "decimal128(18, 4)"
    assert sorted(lake.column("valor").to_pylist()) == [
        Decimal("0.5000"),
        Decimal("1234567890123.1234"),
    ]


def test_a_escala_declarada_acima_de_nove_chega_exata(task: Task) -> None:
    report = task.feed("escala-doze.jsonl", {"teste_decimal": "TESTE"})
    assert report["failed"] is None
    assert report["tables"]["teste_decimal"]["rounded"] == 0
    lake = task.lake.load_table(("raw", "teste_decimal")).scan().to_arrow()
    assert str(lake.schema.field("valor").type) == "decimal128(38, 12)"
    assert lake.column("valor").to_pylist() == [Decimal("0.123456789012")]


def test_a_escala_declarada_que_o_valor_quebra_derruba_o_lote(task: Task) -> None:
    report = task.feed("escala-quebrada.jsonl", {"teste_decimal": "TESTE"})
    assert report["failed"] == {"table": "teste_decimal"}
    assert task.lake.load_table(("raw", "teste_decimal")).scan().to_arrow().num_rows == 0


def test_o_valor_que_nao_cabe(task: Task) -> None:
    report = task.feed("nao-cabe.jsonl", {"teste_numero": "TESTE"})
    assert report["failed"] == {"table": "teste_numero"}
    assert task.lake.load_table(("raw", "teste_numero")).scan().to_arrow().num_rows == 0


def test_o_binario_chega_igual(task: Task) -> None:
    report = task.feed("binario.jsonl", {"teste_binario": "TESTE"})
    assert report["failed"] is None
    lake = task.lake.load_table(("raw", "teste_binario")).scan().to_arrow()
    assert str(lake.schema.field("imagem").type) == "binary"
    assert lake.column("imagem").to_pylist() == [
        bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 255]),
        None,
    ]


def test_a_coluna_nova(task: Task) -> None:
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    before = task.lake.load_table(("raw", "sankhya_notas")).scan().to_arrow().num_rows
    added = urllib.request.urlopen(
        urllib.request.Request(f"{task.double.origin}/__teste/colunas", method="POST")
    )
    column = json.loads(added.read())["coluna"].lower()
    assert task.run(task.spec(NOTAS)) == 0
    lake = task.lake.load_table(("raw", "sankhya_notas")).scan().to_arrow()
    assert column in lake.column_names
    assert lake.column(column).to_pylist()[:before] == [None] * before


def test_a_coluna_que_some_fica(task: Task) -> None:
    report = task.feed("coluna-some.jsonl", {"teste_colunas": "TESTE"})
    assert report["failed"] is None
    lake = task.lake.load_table(("raw", "teste_colunas")).scan().to_arrow()
    rows = {row["codigo"]: row["extra"] for row in lake.to_pylist()}
    assert rows == {1: "x", 2: None}


def test_a_contagem_do_sistema_fica_no_registro_da_rodada(task: Task) -> None:
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    rows = len(task.source(spec)["sankhya_notas"])
    marked = _when_marked(task.lake.load_table(("raw", "sankhya_notas")), "source")
    assert marked is not None
    [record, _] = marked
    assert record["source"] == {"version": record["complete"], "before": rows, "after": rows}


# The tap's column schemas (`tap/src/messages.ts`, TYPES) and a value of each.
COLUMN: dict[str, tuple[dict[str, t.Any], t.Any]] = {
    "bigint": ({"type": ["integer", "null"]}, 7),
    "text": ({"type": ["string", "null"]}, "sete"),
    "date": ({"type": ["string", "null"], "format": "date"}, "2026-12-01"),
    "timestamp": ({"type": ["string", "null"], "format": "date-time"}, "2026-12-01T10:00:00"),
    "boolean": ({"type": ["boolean", "null"]}, True),
    "binary": ({"type": ["string", "null"], "contentEncoding": "base64"}, "AAE="),
}


def _numeric(precision: int, scale: int) -> tuple[dict[str, t.Any], str]:
    shape = {"type": ["string", "null"], "format": "x-singer.decimal"}
    return {**shape, "precision": precision, "scale": scale}, "7.5"


def _round(kind: tuple[dict[str, t.Any], t.Any], code: int) -> list[str]:
    schema, value = kind
    properties = {"codigo": {"type": ["integer", "null"]}, "qtd": schema}
    return [
        json.dumps(
            {
                "type": "SCHEMA",
                "stream": "teste_tipo",
                "schema": {"type": "object", "properties": properties},
                "key_properties": ["codigo"],
            }
        ),
        json.dumps(
            {"type": "RECORD", "stream": "teste_tipo", "record": {"codigo": code, "qtd": value}}
        ),
    ]


def _kind(name: str, precision: int | None = None, scale: int | None = None) -> dict[str, t.Any]:
    places = None if precision is None else {"precision": precision, "scale": scale}
    return {"type": name, "decimal": places}


CHANGED = [
    ("bigint", COLUMN["bigint"], _numeric(12, 2), _kind("bigint"), _kind("numeric", 12, 2)),
    ("numeric-bigint", _numeric(12, 2), COLUMN["bigint"], _kind("numeric", 12, 2), _kind("bigint")),
    ("number-text", COLUMN["bigint"], COLUMN["text"], _kind("bigint"), _kind("text")),
    ("text-date", COLUMN["text"], COLUMN["date"], _kind("text"), _kind("date")),
    ("boolean-text", COLUMN["boolean"], COLUMN["text"], _kind("boolean"), _kind("text")),
    ("date-timestamp", COLUMN["date"], COLUMN["timestamp"], _kind("date"), _kind("timestamp")),
    ("timestamp-date", COLUMN["timestamp"], COLUMN["date"], _kind("timestamp"), _kind("date")),
    ("scale", _numeric(12, 2), _numeric(12, 4), _kind("numeric", 12, 2), _kind("numeric", 12, 4)),
    (
        "scale-wider",
        _numeric(12, 2),
        _numeric(18, 4),
        _kind("numeric", 12, 2),
        _kind("numeric", 18, 4),
    ),
    ("text-binary", COLUMN["text"], COLUMN["binary"], _kind("text"), _kind("binary")),
]


def _lake(task: Task) -> dict[str, tuple[str, list[t.Any], dict[str, str]]]:
    seen = {}
    for space in ("raw", "current"):
        table = task.lake.load_table((space, "teste_tipo"))
        rows = table.scan().to_arrow()
        seen[space] = (str(table.schema()), rows.to_pylist(), dict(table.properties))
    return seen


@pytest.mark.parametrize(
    ("case", "before", "after", "was", "now"), CHANGED, ids=[c[0] for c in CHANGED]
)
def test_a_coluna_que_muda_de_tipo_e_recusada_sem_gravar_nada(
    task: Task, case: str, before: t.Any, after: t.Any, was: t.Any, now: t.Any
) -> None:
    origins = {"teste_tipo": "TESTE"}
    assert task.feed_lines(_round(before, 1), origins)["failed"] is None
    held = _lake(task)
    report = task.feed_lines(_round(after, 2), origins)
    assert report["failed"] is None
    assert report["changed"] == {"teste_tipo": {"name": "qtd", "from": was, "to": now}}
    assert _lake(task) == held


@pytest.mark.parametrize(
    ("before", "after", "type_"),
    [
        (_numeric(12, 2), _numeric(18, 2), "decimal(18, 2)"),
        (_numeric(18, 2), _numeric(12, 2), "decimal(18, 2)"),
    ],
    ids=["widen", "keep"],
)
def test_o_decimal_com_mais_ou_menos_digitos_e_as_mesmas_casas_passa(
    task: Task, before: t.Any, after: t.Any, type_: str
) -> None:
    origins = {"teste_tipo": "TESTE"}
    assert task.feed_lines(_round(before, 1), origins)["failed"] is None
    report = task.feed_lines(_round(after, 2), origins)
    assert (report["failed"], report["changed"]) == (None, {})
    raw = task.lake.load_table(("raw", "teste_tipo"))
    assert str(raw.schema().find_field("qtd").field_type) == type_
    assert sorted(raw.scan().to_arrow().column("qtd").to_pylist()) == [Decimal("7.5")] * 2


def test_a_leitura_inteira_troca_a_coluna_na_mesma_tabela(task: Task) -> None:
    origins = {"teste_tipo": "TESTE"}
    assert task.feed_lines(_round(COLUMN["bigint"], 1), origins)["failed"] is None
    raw = task.lake.load_table(("raw", "teste_tipo"))
    held = _records(raw.properties)
    old_id = raw.schema().find_field("qtd").field_id
    report = task.feed_lines(_round(_numeric(12, 2), 2), origins, whole=True)
    assert (report["failed"], report["changed"]) == (None, {})
    raw = raw.refresh()
    assert [field.name for field in raw.schema().fields].count("qtd") == 1
    replaced = raw.schema().find_field("qtd")
    assert (str(replaced.field_type), replaced.field_id != old_id) == ("decimal(12, 2)", True)
    assert held[0] in _records(raw.properties), "the pending round records stay"
    rows = {row["codigo"]: row["qtd"] for row in raw.scan().to_arrow().to_pylist()}
    assert rows == {1: None, 2: Decimal("7.50")}
    current = task.lake.load_table(("current", "teste_tipo"))
    assert str(current.schema().find_field("qtd").field_type) == "long", "the update replaces it"
