from __future__ import annotations

import json
import threading
import time
import typing as t
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pyarrow as pa
import pytest
from botocore.exceptions import ClientError
from jsonschema import Draft202012Validator

from conexus_extraction import progress
from conexus_extraction.contract import PROJECT
from conexus_extraction.copy.update import UpdateCounts, Updater
from tests.conftest import COMPANY, STATE, Task

NOTAS = ("TGFCAB", "sankhya__notas")
NO_TIMES = {"startedAt": None, "endedAt": None}
NFE = ("TGFNFE", "sankhya__notas_nfe")
FORWARD = ["QUEUED", "COPYING", "COPIED", "UPDATING"]
SCHEMA = Draft202012Validator(
    json.loads((PROJECT / "contract" / "copy-task.schema.json").read_text())["progress"]
)


@pytest.fixture(autouse=True)
def fast(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(progress, "PERIOD", 0.02)


def _until(done: Callable[[], bool], seconds: float = 20.0) -> None:
    deadline = time.monotonic() + seconds
    while not done():
        assert time.monotonic() < deadline, "the beat did not come"
        time.sleep(0.01)


def _tables(body: str) -> dict[str, dict[str, t.Any]]:
    return {table["name"]: table for table in json.loads(body)["tables"]}


def _held_until_said(task: Task, monkeypatch: pytest.MonkeyPatch) -> None:
    """Each update waits for the beat to say it, so the round cannot end between two beats."""
    update = Updater.update

    def said(self: Updater, name: str, **kwargs: t.Any) -> UpdateCounts:
        _until(
            lambda: (
                bool(task.aws.progress)
                and _tables(task.aws.progress[-1])[name]["state"] == "UPDATING"
            )
        )
        return update(self, name, **kwargs)

    monkeypatch.setattr(Updater, "update", said)


def test_os_estados_so_andam_e_a_ultima_contagem_e_a_do_resultado(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TARGET_CONEXUS_BATCH_SIZE_ROWS", "10")
    _held_until_said(task, monkeypatch)
    spec = task.spec(NOTAS, NFE)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    said = [_tables(body) for body in task.aws.progress]
    for table in result["tables"]:
        states = [FORWARD.index(each[table["name"]]["state"]) for each in said]
        counts = [each[table["name"]]["read"] for each in said]
        assert states == sorted(states)
        assert counts == sorted(counts)
        assert said[-1][table["name"]] == {
            "name": table["name"],
            "state": "UPDATING",
            "read": table["read"],
            "startedAt": table["startedAt"],
            "endedAt": table["endedAt"],
        }
    assert f"{STATE}/{COMPANY}/runs/{spec['runId']}-progress.json" in task.aws.objects


def test_o_objeto_leva_so_nome_estado_e_contagem(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    _held_until_said(task, monkeypatch)
    spec = task.spec(NOTAS, NFE)
    assert task.run(spec) == 0
    assert task.aws.progress
    for body in task.aws.progress:
        SCHEMA.validate(json.loads(body))
        assert set(json.loads(body)) == {"tables"}
        keys = {"name", "state", "read", "startedAt", "endedAt"}
        assert all(set(each) == keys for each in _tables(body).values())


def test_cada_tabela_leva_o_inicio_e_o_fim_da_copia_dela(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TARGET_CONEXUS_BATCH_SIZE_ROWS", "10")
    began = datetime.now(UTC)
    assert task.run(task.spec(NOTAS, NFE)) == 0
    [result] = task.aws.sent
    first, second = (
        (datetime.fromisoformat(table["startedAt"]), datetime.fromisoformat(table["endedAt"]))
        for table in result["tables"]
    )
    # One table at a time: the second begins only after the first ended, whatever each wrote.
    slack = timedelta(milliseconds=1)
    assert began - slack <= first[0] <= first[1] <= second[0] <= second[1] <= datetime.now(UTC)


def test_a_tabela_que_a_copia_nao_alcancou_nao_tem_horas(task: Task) -> None:
    _refusing_raw(task, NOTAS[1])
    assert task.run(task.spec(NOTAS, NFE)) == 0
    [result] = task.aws.sent
    failed, never = result["tables"]
    assert result["outcome"]["table"] == NOTAS[1]
    assert (failed["startedAt"] is not None, failed["endedAt"]) == (True, None)
    assert (never["startedAt"], never["endedAt"]) == (None, None)


def test_a_tabela_que_falha_diz_que_falhou_e_a_anterior_segue_para_o_lago(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    _held_until_said(task, monkeypatch)
    _refusing_raw(task, NFE[1])
    spec = task.spec(NOTAS, NFE)
    assert task.run(spec) == 0
    [result] = task.aws.sent
    assert result["outcome"]["table"] == NFE[1]
    last = _tables(task.aws.progress[-1])
    assert (last[NOTAS[1]]["state"], last[NFE[1]]["state"]) == ("UPDATING", "FAILED")


def _refusing_raw(task: Task, name: str) -> None:
    """A bruta with a required column the source never sends: the lake refuses the table's write."""
    required = pa.field("exigida", pa.int64(), nullable=False)
    task.lake.create_table(("raw", name), schema=pa.schema([required]))


def _beat(
    tmp_path: Path, put: Callable[[str], None], log: Callable[..., None] = lambda *_a, **_k: None
) -> tuple[progress.Beat, Path]:
    report = tmp_path / "report.json"
    return progress.Beat(["notas", "itens"], report, put, log), report


def test_a_escrita_recusada_e_tentada_de_novo_e_o_igual_nao_e_escrito(tmp_path: Path) -> None:
    written: list[str] = []
    logged: list[str] = []
    refusals = 2

    def put(body: str) -> None:
        nonlocal refusals
        if refusals:
            refusals -= 1
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "PutObject")
        written.append(body)

    beat, report = _beat(tmp_path, put, lambda event, **_fields: logged.append(event))
    _until(lambda: len(written) == 1)
    time.sleep(0.2)
    assert len(written) == 1
    assert logged == ["PROGRESS_NOT_WRITTEN"] * 2
    report.write_text(json.dumps({"tables": {"notas": {"read": 7}}, "ended": []}))
    _until(lambda: len(written) == 2)
    beat.stop()
    assert _tables(written[-1]) == {
        "notas": {"name": "notas", "state": "COPYING", "read": 7, **NO_TIMES},
        "itens": {"name": "itens", "state": "QUEUED", "read": 0, **NO_TIMES},
    }


def test_a_rodada_nao_muda_com_a_escrita_recusada(
    task: Task, monkeypatch: pytest.MonkeyPatch, capfd: pytest.CaptureFixture[str]
) -> None:
    task.aws.refuse_progress = 1_000
    update = Updater.update

    def after_a_refusal(self: Updater, name: str, **kwargs: t.Any) -> UpdateCounts:
        _until(lambda: task.aws.refuse_progress < 1_000)
        return update(self, name, **kwargs)

    monkeypatch.setattr(Updater, "update", after_a_refusal)
    assert task.run(task.spec(NOTAS)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert result["tables"][0]["rows"] == result["tables"][0]["read"] > 0
    assert '"event": "PROGRESS_NOT_WRITTEN"' in capfd.readouterr().err


def test_a_escrita_que_nao_volta_nao_segura_o_resultado(
    task: Task, monkeypatch: pytest.MonkeyPatch
) -> None:
    task.aws.hang_progress = threading.Event()
    update = Updater.update

    def while_it_hangs(self: Updater, name: str, **kwargs: t.Any) -> UpdateCounts:
        _until(lambda: bool(task.aws.progress))
        return update(self, name, **kwargs)

    monkeypatch.setattr(Updater, "update", while_it_hangs)
    started = time.monotonic()
    assert task.run(task.spec(NOTAS)) == 0
    assert time.monotonic() - started < 40
    assert len(task.aws.sent) == 1
    task.aws.hang_progress.set()
