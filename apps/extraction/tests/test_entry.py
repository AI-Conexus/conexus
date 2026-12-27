from __future__ import annotations

import json
import os
import re
import signal
import threading
import time
import typing as t
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from unittest.mock import ANY

import pyarrow as pa
import pytest
from pyiceberg.types import DecimalType

from conexus_extraction.contract import Machine, PublishPlan, Spec
from conexus_extraction.copy.update import Updater
from conexus_extraction.entry import Round
from conexus_extraction.machine import Meter
from tests.conftest import COMPANY, SCHEMA, STATE, TAP_DOUBLE, Company, Metadata, Task, fargate

NOTAS = ("TGFCAB", "sankhya__notas")
PRECOS = ("TGFEXC", "sankhya__precos")


def test_o_segredo_fica_no_arquivo(task: Task, capfd: pytest.CaptureFixture[str]) -> None:
    assert task.run(task.spec(NOTAS)) == 0
    logged = "".join(capfd.readouterr())
    seen = [task.seen("tap.env"), task.seen("target.env"), task.seen("tap.config"), logged]
    for value in task.double.credential.values():
        assert all(value not in text for text in seen)
    assert "TAP_CONEXUS_SECRET_PATH=" in task.seen("tap.env")
    assert set(task.seen("secret.mode").split()) == {"600"}


def test_um_resultado_por_rodada(task: Task, metadata: Metadata) -> None:
    task_body, stats = fargate(1)
    metadata.serve(task_body, *stats)
    spec = task.spec(NOTAS, ("TGFNFE", "sankhya__notas_nfe"))
    assert task.run(spec) == 0
    assert len(task.aws.sent) == 1
    [result] = task.aws.sent
    assert result["runId"] == spec["runId"]
    assert result["outcome"] == {"kind": "COMPLETE"}
    rows = {name: len(r) for name, r in task.source(spec).items()}
    assert result["tables"] == [
        {
            "name": name,
            "read": rows[name],
            "written": rows[name],
            "rounded": rounded,
            "rows": rows[name],
            "bytes": _total_files_size(task, name),
            "whole": True,
            "applied": True,
            "totals": {"before": rows[name], "after": rows[name], "lake": rows[name]},
            "startedAt": ANY,
            "endedAt": ANY,
        }
        for name, rounded in (("sankhya__notas", 1), ("sankhya__notas_nfe", 0))
    ]
    assert "1234567890123" not in json.dumps(result)
    machine = result["machine"]
    assert machine["allocated"] == {"vcpu": 1, "memoryMib": 2048}
    assert set(machine) == {"allocated", "peak", "everySeconds", "samples"}
    assert machine["peak"]["memoryMib"] > 0
    assert set(result) == {"type", "version", "runId", "attempt", "outcome", "tables", "machine"}


def test_o_resultado_leva_as_celulas_arredondadas_de_cada_tabela(task: Task) -> None:
    spec = task.spec(NOTAS, ("TGFNFE", "sankhya__notas_nfe"))
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert [(table["name"], table["rounded"]) for table in result["tables"]] == [
        ("sankhya__notas", 1),
        ("sankhya__notas_nfe", 0),
    ]
    lake = task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow()
    assert Decimal("2.123456790") in lake.column("campo003").to_pylist()


def test_o_resultado_sai_igual_sem_a_medida(
    task: Task, metadata: Metadata, capfd: pytest.CaptureFixture[str]
) -> None:
    metadata.status = 500
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["machine"] is None
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["tables"][0]["written"] > 0
    assert "MACHINE_NOT_MEASURED" in capfd.readouterr().err


def test_uma_medida_fora_do_esquema_sai_sem_a_medida(
    task: Task, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    invalid: Machine = {
        "allocated": {"vcpu": 1, "memoryMib": -1},
        "peak": {"vcpu": 0, "memoryMib": 0},
        "everySeconds": 10,
        "samples": [],
    }
    monkeypatch.setattr(Meter, "stop", lambda self: invalid)
    spec = task.spec(NOTAS)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["machine"] is None
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["tables"][0]["written"] > 0
    assert "MACHINE_INVALID" in capfd.readouterr().err


def test_a_falha_do_leitor_da_o_codigo_dele(task: Task) -> None:
    spec = task.spec(NOTAS)
    spec["credential"] = {**spec["credential"], **dict.fromkeys(spec["credential"], "trocada")}
    assert task.run(spec) == 0
    [result] = task.aws.sent
    failure = json.loads(task.seen("tap.result"))
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_SOURCE_NEEDS_REAUTH",
        "table": None,
        "system": failure["system"],
    }
    assert failure["code"] == "COPY_SOURCE_NEEDS_REAUTH"


def test_a_falha_do_gravador(task: Task) -> None:
    task.lake.drop_namespace("bronze")
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_LAKE_WRITE_FAILED",
        "table": "sankhya__notas",
        "system": {
            "status": None,
            "code": "NoSuchNamespaceError",
            "message": None,
            "reference": None,
        },
    }


def _interrupted_counts(task: Task) -> dict[str, t.Any]:
    [result] = task.aws.sent
    assert result["outcome"] == {"kind": "INTERRUPTED"}
    tables: list[dict[str, t.Any]] = result["tables"]
    [counts] = tables
    assert counts["rows"] is None
    return counts


def test_a_tarefa_que_nao_grava_o_resultado_sai_com_1_e_nao_se_diz_completa(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    task.aws.refuse_results = True
    spec = task.spec(NOTAS)
    assert task.run(spec) == 1
    assert task.aws.sent == []
    logged = "".join(capfd.readouterr())
    assert '"event": "RESULT_NOT_WRITTEN"' in logged
    assert "RESULT_WRITTEN" not in logged.replace("RESULT_NOT_WRITTEN", "")


def test_a_rodada_fechada_antes_de_comecar_sai_com_1(task: Task) -> None:
    task.aws.refuse_after_gets = 0
    assert task.run(task.spec(NOTAS)) == 1
    assert task.aws.sent == []


def test_a_rodada_fechada_para_a_tarefa(task: Task, capfd: pytest.CaptureFixture[str]) -> None:
    task.aws.refuse_after_gets = 1
    assert task.run(task.spec(NOTAS)) == 0
    counts = _interrupted_counts(task)
    assert (counts["read"], counts["written"]) == (0, 0)
    assert not task.lake.table_exists(("raw", "sankhya__notas"))
    assert not task.lake.table_exists(("bronze", "sankhya__notas"))
    assert '"event": "RUN_CLOSED"' in "".join(capfd.readouterr())


def test_a_rodada_fechada_no_meio_da_copia(
    task: Task, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("TARGET_CONEXUS_BATCH_SIZE_ROWS", "100")
    monkeypatch.setenv("TARGET_CONEXUS_PAGES_PER_WRITE", "1")
    task.aws.refuse_after_gets = 3
    assert task.run(task.spec(NOTAS)) == 0
    assert task.lake.load_table(("raw", "sankhya__notas")).scan().to_arrow().num_rows == 10
    counts = _interrupted_counts(task)
    assert counts["read"] > counts["written"] == 10
    assert '"event": "RUN_CLOSED"' in "".join(capfd.readouterr())


def test_a_rodada_fechada_antes_da_atualizacao_nao_toca_a_atual(
    task: Task, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    copy = Round.run

    def closed_after_the_copy(self: Round, *args: t.Any) -> int:
        code = copy(self, *args)
        task.aws.parameters.clear()
        return code

    monkeypatch.setattr(Round, "run", closed_after_the_copy)
    assert task.run(task.spec(NOTAS)) == 0
    raw = task.lake.load_table(("raw", "sankhya__notas")).scan().to_arrow().num_rows
    assert _interrupted_counts(task)["written"] == raw > 0
    assert not task.athena.statements
    assert '"event": "RUN_CLOSED"' in "".join(capfd.readouterr())


def test_a_parada_com_o_parametro_no_lugar_nao_manda_resultado(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    stopped = _stop_a_sleeping_writer(task, before=lambda: None)
    assert task.run(task.spec(NOTAS)) == 1
    assert task.aws.sent == []
    assert stopped.exists()
    logged = "".join(capfd.readouterr())
    assert '"event": "RUN_STOPPED"' in logged
    assert "RUN_UNEXPLAINED" not in logged


def test_o_stoptask_depois_do_parametro_apagado_manda_o_resultado_interrompido(
    task: Task,
) -> None:
    stopped = _stop_a_sleeping_writer(task, before=task.aws.parameters.clear)
    assert task.run(task.spec(NOTAS)) == 0
    assert stopped.exists()
    assert _interrupted_counts(task)["written"] == 0


def _stop_a_sleeping_writer(task: Task, before: Callable[[], None]) -> Path:
    started, stopped = task.dumps / "target.started", task.dumps / "target.stopped"
    (task.plugins / "target-conexus").write_text(
        "\n".join(
            [
                "#!/bin/sh",
                f"trap 'touch \"{stopped}\"; exit 143' TERM",
                f'touch "{started}"',
                "for _ in $(seq 300); do sleep 0.1; done",
            ]
        )
    )

    def stop() -> None:
        while not started.exists():
            time.sleep(0.05)
        before()
        os.kill(os.getpid(), signal.SIGTERM)

    threading.Thread(target=stop, daemon=True).start()
    return stopped


def test_a_conferencia_recusada_e_falha_do_gravador(task: Task) -> None:
    task.aws.refuse_after_gets = 1
    task.aws.refusal = "get-parameter-recusado"
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_LAKE_WRITE_FAILED",
        "table": "sankhya__notas",
        "system": {
            "status": None,
            "code": "AccessDeniedException",
            "message": None,
            "reference": None,
        },
    }


def test_a_data_vai_ao_leitor(task: Task) -> None:
    assert task.run(task.spec(NOTAS, start_date="2026-01-01")) == 0
    assert "TAP_CONEXUS_START_DATE=2026-01-01" in task.seen("tap.env")
    assert all(json.loads(c)["start_date"] == "2026-01-01" for c in _configs(task))


def test_sem_data_a_configuracao_nao_a_tem(task: Task) -> None:
    assert task.run(task.spec(NOTAS)) == 0
    assert "TAP_CONEXUS_START_DATE" not in task.seen("tap.env")
    assert all("start_date" not in json.loads(c) for c in _configs(task))


def _configs(task: Task) -> list[str]:
    return task.seen("tap.config").splitlines()


def test_o_catalogo_chega_inteiro_ao_gravador(task: Task) -> None:
    assert task.run(task.spec(("TGFCAB", "sankhya__notas"))) == 0
    assert json.loads(json.loads(task.seen("target.config"))["catalog"]) == task.catalog


ITENS = ("TGFITE", "sankhya__itens")
NFE = ("TGFNFE", "sankhya__notas_nfe")
JANELA = ("TGFEFDVMRSTDIA", "efd_st_media_diaria")


def test_a_tabela_que_falha_nao_trava_a_atual_das_que_terminaram(task: Task) -> None:
    _create_raw_the_lake_refuses(task, "sankhya__itens")
    spec = task.spec(NOTAS, ITENS, whole=False)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_LAKE_WRITE_FAILED",
        "table": "sankhya__itens",
        "system": {"status": None, "code": "ValueError", "message": None, "reference": None},
    }
    notas = task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow()
    assert notas.num_rows == len(task.source(spec)["sankhya__notas"])
    by_name = {table["name"]: table for table in result["tables"]}
    assert by_name["sankhya__notas"]["rows"] == notas.num_rows
    assert by_name["sankhya__itens"]["rows"] is None
    assert not task.lake.load_table(("bronze", "sankhya__itens")).scan().to_arrow().num_rows


def test_a_falha_dita_e_a_da_tabela_mesmo_se_a_atualizacao_tambem_falha(task: Task) -> None:
    _create_raw_the_lake_refuses(task, "sankhya__itens")
    task.athena.refuse = lambda sql: sql.startswith("MERGE")
    assert task.run(task.spec(NOTAS, ITENS, whole=False)) == 0
    assert task.aws.sent[-1]["outcome"]["table"] == "sankhya__itens"
    assert task.aws.sent[-1]["tables"][0]["rows"] is None


def test_a_tabela_nunca_comecada_nao_trava_a_atual_das_que_terminaram(task: Task) -> None:
    _create_raw_the_lake_refuses(task, "sankhya__itens")
    spec = task.spec(JANELA, ITENS, NOTAS, whole=False)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"]["table"] == "sankhya__itens"
    rows = {table["name"]: table["rows"] for table in result["tables"]}
    assert rows == {
        "efd_st_media_diaria": None,
        "sankhya__itens": None,
        "sankhya__notas": len(task.source(spec)["sankhya__notas"]),
    }


def test_a_tabela_que_terminou_com_linhas_no_lote_entra_inteira(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = task.spec(JANELA, whole=False)
    assert task.run(first) == 0
    before = _window_keys(task)
    monkeypatch.setenv("TARGET_CONEXUS_BATCH_SIZE_ROWS", "3")
    _create_raw_the_lake_refuses(task, "sankhya__notas_nfe")
    second = task.spec(JANELA, NFE, whole=False, connection=first["connectionId"])
    assert task.run(second) == 0
    assert task.aws.sent[-1]["outcome"]["table"] == "sankhya__notas_nfe"
    assert _window_keys(task) == before
    assert task.aws.sent[-1]["tables"][0]["rows"] == len(before)


def test_a_passada_parada_no_meio_nao_entra_na_atual(task: Task) -> None:
    first = task.spec(JANELA, whole=False)
    assert task.run(first) == 0
    before = _window_keys(task)
    task.athena.executions.clear()
    _tap_stops_after(task, "STATE")
    second = task.spec(JANELA, whole=False, connection=first["connectionId"])
    assert task.run(second) == 0
    assert task.aws.sent[-1]["outcome"]["code"] == "COPY_SOURCE_UNREACHABLE"
    assert task.aws.sent[-1]["tables"][0]["rows"] is None
    assert not task.athena.statements
    assert _window_keys(task) == before


def test_a_falha_antes_do_primeiro_ponto_chega_no_resultado(task: Task) -> None:
    _tap_stops_after(task, "SCHEMA")
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"]["code"] == "COPY_SOURCE_UNREACHABLE"
    assert result["tables"][0]["rows"] is None


def _create_raw_the_lake_refuses(task: Task, name: str) -> None:
    """A required column the source never sends: the write fails, and no column changes type."""
    required = pa.field("exigida", pa.int64(), nullable=False)
    task.lake.create_table(("raw", name), schema=pa.schema([required]))


def _window_keys(task: Task) -> list[str]:
    table = task.lake.load_table(("bronze", "efd_st_media_diaria")).scan().to_arrow()
    columns = ("codemp", "dtref", "codprod", "tipimposto", "tipmedia", "dtmov")
    return sorted(str([row[column] for column in columns]) for row in table.to_pylist())


def _tap_stops_after(task: Task, kind: str) -> None:
    program = task.plugins / "tap-conexus"
    failure = {"code": "COPY_SOURCE_UNREACHABLE", "table": "", "system": None}
    tap = f'node "{TAP_DOUBLE}" --origin "{task.double.origin}" "$@"'
    program.write_text(
        "\n".join(
            [
                "#!/bin/sh",
                f'case "$*" in *--discover*) exec {tap} ;; esac',
                f'{tap} | awk \'{{print}} /"type":"{kind}"/ {{exit}}\'',
                f"echo '{json.dumps(failure)}' > \"$TAP_CONEXUS_RESULT_PATH\"",
                "exit 1",
            ]
        )
    )


def _publishing(task: Task, spec: Spec, database: str) -> None:
    plan: PublishPlan = {
        "tables": [
            {
                "lake": "sankhya__notas",
                "schema": SCHEMA,
                "table": "notas",
                "shadow": "notas__cx",
                "columns": ["vlrnota"],
                "since": None,
            }
        ]
    }
    key = f"{COMPANY}/runs/{spec['runId']}-publish.json"
    task.aws.objects[f"{STATE}/{key}"] = json.dumps(plan)
    spec["publish"] = {"database": database, "plan": f"s3://{STATE}/{key}"}


def test_a_rodada_publica_aos_apps_o_que_atualizou(task: Task, company: Company) -> None:
    spec = task.spec(NOTAS)
    _publishing(task, spec, company.publisher)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    lake = task.lake.load_table(("bronze", "sankhya__notas")).scan(selected_fields=("nunota",))
    published = company.rows(f"SELECT nunota FROM {SCHEMA}.notas ORDER BY 1")
    assert [n for (n,) in published] == sorted(lake.to_arrow()["nunota"].to_pylist())
    began = datetime.fromtimestamp(spec["order"] / 1000, UTC).isoformat(timespec="seconds")
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == [(began,)]


def test_a_tabela_que_voltou_vazia_nao_e_publicada_e_as_outras_sao(
    task: Task, company: Company
) -> None:
    """The app keeps the rows it had of the kept table, and their age."""
    first = task.spec(NOTAS, whole=False)
    _publishing(task, first, company.publisher)
    assert task.run(first) == 0
    held = company.rows(f"SELECT nunota FROM {SCHEMA}.notas ORDER BY 1")
    aged = company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)")
    task.change("esvaziar/TGFCAB")
    emptied = task.spec(NOTAS, ITENS, whole=True, connection=first["connectionId"])
    _publishing(task, emptied, company.publisher)
    plan_key = emptied["publish"]["plan"].removeprefix("s3://") if emptied["publish"] else ""
    plan = json.loads(task.aws.objects[plan_key])
    itens = {**plan["tables"][0], "lake": "sankhya__itens", "table": "itens", "shadow": "itens__cx"}
    itens["columns"] = ["vlrtot"]
    task.aws.objects[plan_key] = json.dumps({"tables": [*plan["tables"], itens]})
    assert task.run(emptied) == 0
    assert task.aws.sent[-1]["outcome"]["code"] == "COPY_SOURCE_EMPTIED"
    assert company.rows(f"SELECT nunota FROM {SCHEMA}.notas ORDER BY 1") == held
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == aged
    assert company.rows(f"SELECT count(*) > 0 FROM {SCHEMA}.itens") == [(True,)]


def test_a_publicacao_que_falha_fecha_com_o_lago_em_dia(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    spec = task.spec(NOTAS)
    _publishing(task, spec, "postgresql://publica:segredo-do-publicador@127.0.0.1:1/neondb")
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_PUBLISH_FAILED",
        "table": "sankhya__notas",
        "system": None,
    }
    rows = task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow().num_rows
    assert result["tables"][0]["rows"] == rows > 0, "the lake is up to date"
    assert "segredo-do-publicador" not in "".join(capfd.readouterr())


def test_a_falha_do_lago_vem_antes_da_publicacao(task: Task, company: Company) -> None:
    _create_raw_the_lake_refuses(task, "sankhya__itens")
    spec = task.spec(NOTAS, ITENS, whole=False)
    _publishing(task, spec, company.publisher)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"]["code"] == "COPY_LAKE_WRITE_FAILED"
    assert task.lake.load_table(("bronze", "sankhya__notas")).scan().to_arrow().num_rows > 0
    assert company.rows(f"SELECT to_regclass('{SCHEMA}.notas')") == [(None,)]


def _after_the_update(monkeypatch: pytest.MonkeyPatch, then: Callable[[], None]) -> None:
    update = Updater.update

    def then_after(self: Updater, *args: t.Any, **kwargs: t.Any) -> t.Any:
        counts = update(self, *args, **kwargs)
        then()
        return counts

    monkeypatch.setattr(Updater, "update", then_after)


def test_a_rodada_fechada_antes_da_publicacao_nao_publica(
    task: Task, company: Company, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    _after_the_update(monkeypatch, task.aws.parameters.clear)
    spec = task.spec(NOTAS)
    _publishing(task, spec, company.publisher)
    assert task.run(spec) == 0
    _interrupted_counts(task)
    assert company.rows(f"SELECT to_regclass('{SCHEMA}.notas')") == [(None,)]
    assert '"event": "RUN_CLOSED"' in "".join(capfd.readouterr())


def test_a_parada_antes_da_publicacao_com_o_parametro_no_lugar(
    task: Task, company: Company, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    _after_the_update(monkeypatch, lambda: os.kill(os.getpid(), signal.SIGTERM))
    spec = task.spec(NOTAS)
    _publishing(task, spec, company.publisher)
    assert task.run(spec) == 1
    assert task.aws.sent == []
    assert company.rows(f"SELECT to_regclass('{SCHEMA}.notas')") == [(None,)]
    assert '"event": "RUN_STOPPED"' in "".join(capfd.readouterr())


def _publishing_itens_too(task: Task, spec: Spec, publisher: str) -> None:
    _publishing(task, spec, publisher)
    plan_key = spec["publish"]["plan"].removeprefix("s3://") if spec["publish"] else ""
    plan = json.loads(task.aws.objects[plan_key])
    itens = {**plan["tables"][0], "lake": "sankhya__itens", "table": "itens", "shadow": "itens__cx"}
    itens["columns"] = ["vlrtot"]
    task.aws.objects[plan_key] = json.dumps({"tables": [*plan["tables"], itens]})


def test_a_atual_que_ainda_tem_o_tipo_antigo_nao_e_publicada_e_as_outras_sao(
    task: Task, company: Company
) -> None:
    first = task.spec(NOTAS, whole=False)
    _publishing(task, first, company.publisher)
    assert task.run(first) == 0
    aged = company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)")
    # A whole read that replaced the column in raw and stopped before it finished.
    with task.lake.load_table(("raw", "sankhya__notas")).update_schema() as evolving:
        evolving.delete_column("numnota")
    with task.lake.load_table(("raw", "sankhya__notas")).update_schema() as evolving:
        evolving.add_column("numnota", DecimalType(12, 2))
    task.change("tipo/TGFCAB", {"coluna": "NUMNOTA", "tipo": "F", "precisao": 12, "escala": 2})
    changed = task.spec(NOTAS, ITENS, whole=False, connection=first["connectionId"])
    _publishing_itens_too(task, changed, company.publisher)
    assert task.run(changed) == 0
    result = task.aws.sent[-1]
    assert (result["outcome"]["code"], result["outcome"]["table"]) == (
        "COPY_COLUMN_TYPE_CHANGED",
        "sankhya__notas",
    )
    assert result["outcome"]["column"]["name"] == "numnota"
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == aged
    assert company.rows(f"SELECT count(*) > 0 FROM {SCHEMA}.itens") == [(True,)]


def test_a_tabela_com_a_coluna_que_mudou_nao_e_publicada_e_as_outras_sao(
    task: Task, company: Company
) -> None:
    first = task.spec(NOTAS, whole=False)
    _publishing(task, first, company.publisher)
    assert task.run(first) == 0
    held = company.rows(f"SELECT nunota FROM {SCHEMA}.notas ORDER BY 1")
    aged = company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)")
    task.change("tipo/TGFCAB", {"coluna": "NUMNOTA", "tipo": "F", "precisao": 12, "escala": 2})
    changed = task.spec(NOTAS, ITENS, whole=False, connection=first["connectionId"])
    _publishing_itens_too(task, changed, company.publisher)
    assert task.run(changed) == 0
    result = task.aws.sent[-1]
    assert (result["outcome"]["code"], result["outcome"]["table"]) == (
        "COPY_COLUMN_TYPE_CHANGED",
        "sankhya__notas",
    )
    assert result["outcome"]["column"]["name"] == "numnota"
    by_name = {table["name"]: table for table in result["tables"]}
    assert by_name["sankhya__notas"]["rows"] is None
    assert by_name["sankhya__itens"]["rows"] == len(task.source(changed)["sankhya__itens"])
    assert (by_name["sankhya__notas"]["applied"], by_name["sankhya__itens"]["applied"]) == (
        False,
        True,
    )
    assert company.rows(f"SELECT nunota FROM {SCHEMA}.notas ORDER BY 1") == held
    assert company.rows(f"SELECT obj_description('{SCHEMA}.notas'::regclass)") == aged
    assert company.rows(f"SELECT count(*) > 0 FROM {SCHEMA}.itens") == [(True,)]


EXCLUIDAS = ("TGFCAB_EXC", "minhas_notas_que_sairam")


def _notes(task: Task, name: str = "sankhya__notas") -> set[int]:
    return set(task.lake.load_table(("bronze", name)).scan().to_arrow()["nunota"].to_pylist())


def _codprods(task: Task) -> set[int]:
    table = task.lake.load_table(("bronze", "sankhya__precos"))
    return set(table.scan().to_arrow()["codprod"].to_pylist())


def test_a_lista_com_erro_nao_tira_nada_e_a_tabela_dela_atualiza(task: Task) -> None:
    """The lake's list holds a deletion no round applied yet; the round that fails the list keeps
    the row."""
    first = task.spec(NOTAS, whole=False)
    assert task.run(first) == 0
    connection = first["connectionId"]
    task.change("notas/100000", {"acao": "EXCLUIR"})
    assert task.run(task.spec(EXCLUIDAS, whole=False, connection=connection)) == 0
    task.change("notas/199999", {"acao": "CRIAR"})
    task.lake.drop_table(("raw", EXCLUIDAS[1]))
    _create_raw_the_lake_refuses(task, EXCLUIDAS[1])
    assert task.run(task.spec(NOTAS, EXCLUIDAS, whole=False, connection=connection)) == 0
    assert task.aws.sent[-1]["outcome"]["table"] == EXCLUIDAS[1]
    assert 100000 in _notes(task, EXCLUIDAS[1])
    assert {100000, 199999} <= _notes(task)


def test_a_nota_excluida_sai_dos_apps_na_mesma_rodada(task: Task, company: Company) -> None:
    """The list goes by the name the company gave it, and the table it removes from before it."""
    first = task.spec(NOTAS, EXCLUIDAS, whole=False)
    _publishing(task, first, company.publisher)
    assert task.run(first) == 0
    task.change("notas/100000", {"acao": "EXCLUIR"})
    second = task.spec(NOTAS, EXCLUIDAS, whole=False, connection=first["connectionId"])
    _publishing(task, second, company.publisher)
    assert task.run(second) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    published = {n for (n,) in company.rows(f"SELECT nunota FROM {SCHEMA}.notas")}
    assert 100000 not in published
    assert published == _notes(task)
    assert 100000 in _notes(task, EXCLUIDAS[1])


def _publishing_prices(task: Task, spec: Spec, database: str) -> None:
    _publishing(task, spec, database)
    plan_key = spec["publish"]["plan"].removeprefix("s3://") if spec["publish"] else ""
    [notas] = json.loads(task.aws.objects[plan_key])["tables"]
    precos = {**notas, "lake": "sankhya__precos", "table": "precos", "shadow": "precos__cx"}
    task.aws.objects[plan_key] = json.dumps({"tables": [{**precos, "columns": ["vlrvenda"]}]})


def test_a_nota_apagada_sem_lista_fica_ate_a_leitura_inteira(task: Task, company: Company) -> None:
    """Script 1.2: with no list, a note the source dropped stays through the next round and
    leaves on the whole read that "Ler tudo de novo" asks for."""
    first = task.spec(NOTAS, whole=False)
    _publishing(task, first, company.publisher)
    assert task.run(first) == 0
    assert 100001 in {n for (n,) in company.rows(f"SELECT nunota FROM {SCHEMA}.notas")}
    task.change("notas/100001", {"acao": "APAGAR"})
    next_round = task.spec(NOTAS, whole=False, connection=first["connectionId"])
    _publishing(task, next_round, company.publisher)
    assert task.run(next_round) == 0
    assert 100001 in _notes(task)
    assert 100001 in {n for (n,) in company.rows(f"SELECT nunota FROM {SCHEMA}.notas")}
    again = task.spec(NOTAS, whole=True, connection=first["connectionId"])
    _publishing(task, again, company.publisher)
    assert task.run(again) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    assert 100001 not in _notes(task)
    published = {n for (n,) in company.rows(f"SELECT nunota FROM {SCHEMA}.notas")}
    assert 100001 not in published
    assert published == _notes(task)


def test_o_preco_que_sumiu_da_fonte_sai_na_rodada_seguinte(task: Task, company: Company) -> None:
    """Script 1.3: a table read whole every round loses the row the source dropped, with no
    "Ler tudo de novo"."""
    first = task.spec(PRECOS, whole=False)
    _publishing_prices(task, first, company.publisher)
    assert task.run(first) == 0
    assert 11 in _codprods(task)
    task.change("precos/11", {"acao": "APAGAR"})
    second = task.spec(PRECOS, whole=False, connection=first["connectionId"])
    _publishing_prices(task, second, company.publisher)
    assert task.run(second) == 0
    assert task.aws.sent[-1]["outcome"] == {"kind": "COMPLETE"}
    assert _codprods(task) == {10, 12}
    published = {c for (c,) in company.rows(f"SELECT codprod FROM {SCHEMA}.precos")}
    assert published == {10, 12}


def test_a_tabela_que_o_lago_nao_atualizou_vem_antes_da_coluna_que_espera(task: Task) -> None:
    """The other table's failed write is the one the round says: the Hub tries it again, and the
    sentence of a changed column would say the other tables were updated."""
    first = task.spec(NOTAS, ITENS, whole=False)
    assert task.run(first) == 0
    task.change("tipo/TGFCAB", {"coluna": "NUMNOTA", "tipo": "F", "precisao": 12, "escala": 2})
    task.athena.refuse = lambda sql: sql.startswith("MERGE") and "sankhya__itens" in sql
    assert task.run(task.spec(NOTAS, ITENS, whole=False, connection=first["connectionId"])) == 0
    assert task.aws.sent[-1]["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_LAKE_WRITE_FAILED",
        "table": "sankhya__itens",
        "system": {"status": None, "code": "COLUMN_NOT_FOUND", "message": ANY, "reference": ANY},
    }


def test_so_a_tabela_que_o_lago_aplicou_diz_aplicada_quando_outra_falha(task: Task) -> None:
    """A round that stops on one table says per table whether the lake took it: the Hub shows
    "Em dia" only for a table the lake applied."""
    first = task.spec(NOTAS, ITENS, whole=False)
    assert task.run(first) == 0
    assert all(table["applied"] for table in task.aws.sent[-1]["tables"])
    task.athena.refuse = lambda sql: sql.startswith("MERGE") and "sankhya__itens" in sql
    assert task.run(task.spec(NOTAS, ITENS, whole=False, connection=first["connectionId"])) == 0
    result = task.aws.sent[-1]
    assert result["outcome"]["code"] == "COPY_LAKE_WRITE_FAILED"
    assert {table["name"]: table["applied"] for table in result["tables"]} == {
        "sankhya__notas": True,
        "sankhya__itens": False,
    }


def test_a_coluna_que_espera_vem_antes_da_publicacao_que_falha(task: Task) -> None:
    """Only the code of a changed column shows "Ler de novo"; the next round delivers again."""
    first = task.spec(NOTAS, ITENS, whole=False)
    assert task.run(first) == 0
    task.change("tipo/TGFCAB", {"coluna": "NUMNOTA", "tipo": "F", "precisao": 12, "escala": 2})
    again = task.spec(NOTAS, ITENS, whole=False, connection=first["connectionId"])
    _publishing_itens_too(task, again, "postgresql://publica:segredo@127.0.0.1:1/neondb")
    assert task.run(again) == 0
    outcome = task.aws.sent[-1]["outcome"]
    assert (outcome["code"], outcome["table"]) == ("COPY_COLUMN_TYPE_CHANGED", "sankhya__notas")


def test_a_tabela_pedida_que_a_descoberta_nao_tem_fecha_a_rodada(task: Task) -> None:
    """The Hub leaves out what its dictionary read lacks; a table gone between that read and the
    task's discovery still fails the round, by name."""
    assert task.run(task.spec(NOTAS, ("TGFSUMIDA", "sankhya__sumida"))) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_SOURCE_UNREADABLE",
        "table": "sankhya__sumida",
        "system": None,
    }


def _total_files_size(task: Task, name: str) -> int:
    snapshot = task.lake.load_table(("bronze", name)).current_snapshot()
    assert snapshot is not None
    return int(str(snapshot.summary["total-files-size"]))  # type: ignore[index]


def _unread(capfd: pytest.CaptureFixture[str]) -> list[dict[str, t.Any]]:
    lines = "".join(capfd.readouterr()).splitlines()
    events = [json.loads(line) for line in lines if line.startswith('{"event"')]
    return [event for event in events if event["event"] == "LAKE_SIZE_UNREAD"]


def test_size_unread_does_not_fail_the_round(task: Task, capfd: pytest.CaptureFixture[str]) -> None:
    task.athena.refuse = lambda sql: "$snapshots" in sql
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    [table] = result["tables"]
    assert table["bytes"] is None
    assert table["rows"] == len(task.source(task.spec(NOTAS))["sankhya__notas"])
    assert [(event["area"], event["table"], event["error"]) for event in _unread(capfd)] == [
        ("bronze", "sankhya__notas", "UpdateFailed")
    ]


def test_size_unread_when_the_summary_has_no_total(
    task: Task, capfd: pytest.CaptureFixture[str]
) -> None:
    task.athena.unsized = True
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["tables"][0]["bytes"] is None
    assert [event["error"] for event in _unread(capfd)] == ["NO_TOTAL"]


def test_a_table_the_round_did_not_apply_sends_no_size(task: Task) -> None:
    _create_raw_the_lake_refuses(task, "sankhya__itens")
    assert task.run(task.spec(NOTAS, ITENS, whole=False)) == 0
    [result] = task.aws.sent
    by_name = {table["name"]: table for table in result["tables"]}
    assert by_name["sankhya__notas"]["bytes"] > 0
    assert "bytes" not in by_name["sankhya__itens"]


# Lines about the machine and the screen's progress, which say nothing about how a run went.
UNSHOWN = {
    "MACHINE_INVALID",
    "MACHINE_NOT_MEASURED",
    "MACHINE_READ_FAILED",
    "MACHINE_READS_FAILED",
    "PROGRESS_NOT_WRITTEN",
    "ROWS_REMOVED",
}


def test_o_hub_le_todo_codigo_que_a_tarefa_grava() -> None:
    """The Hub drops a line whose code it does not know, so a new one is listed there too."""
    repo = Path(__file__).parents[3]
    contract = (repo / "packages/contracts/src/lakehouse/data-runs.ts").read_text()
    listed = contract.split("export const RUN_LOG_CODES = [")[1].split("]")[0]
    read = set(re.findall(r"'([A-Z_]+)'", listed))
    written = {
        code
        for source in (repo / "apps/extraction/src").rglob("*.py")
        for code in re.findall(r'log\(\s*"([A-Z_]+)"', source.read_text())
    }
    assert written - UNSHOWN - read == set()
