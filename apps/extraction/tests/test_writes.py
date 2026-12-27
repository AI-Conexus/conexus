"""When the target writes: every 32 pages and at a table's end, and what a stop leaves behind."""

from __future__ import annotations

import json
import os
import select
import signal
import subprocess
import sys
import threading
import time
import typing as t
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import ANY

import pytest

from conexus_extraction.copy.target import ROUND_PREFIX
from tests.conftest import COMPANY, Task

NOTAS = ("TGFCAB", "sankhya__notas")
STREAM = "sankhya__notas"
STATE_ID = "copia:tap-conexus-to-target-conexus"


def _schema(**columns: dict[str, t.Any]) -> dict[str, t.Any]:
    properties = {
        "nunota": {"type": ["integer", "null"]},
        # The source table's change date, which the lake's update orders by.
        "dtalter": {"type": ["string", "null"], "format": "date-time"},
        **columns,
    }
    return {
        "type": "SCHEMA",
        "stream": STREAM,
        "schema": {"type": "object", "properties": properties},
        "key_properties": ["nunota"],
    }


def _rows(first: int, count: int) -> list[dict[str, t.Any]]:
    return [
        {"type": "RECORD", "stream": STREAM, "record": {"nunota": key}, "version": 1}
        for key in range(first, first + count)
    ]


def _point(page: int | None) -> dict[str, t.Any]:
    """The tap's state after a page; `None` says the table's pass ended."""
    bookmark = {} if page is None else {"pass": {"after": page}}
    return {"type": "STATE", "value": {"bookmarks": {STREAM: bookmark}}}


def _tap_says(task: Task, messages: list[dict[str, t.Any]]) -> None:
    said = task.dumps / "tap.jsonl"
    said.write_text("".join(f"{json.dumps(message)}\n" for message in messages))
    program = task.plugins / "tap-conexus"
    discover = program.read_text()
    program.write_text(
        "\n".join(
            [
                "#!/bin/sh",
                'case "$*" in *--discover*) ;; *) exec cat "' + str(said) + '" ;; esac',
                discover.removeprefix("#!/bin/sh\n"),
            ]
        )
    )


def _writes(task: Task) -> int:
    return len(task.lake.load_table(("raw", STREAM)).inspect.snapshots())


def _raw_keys(task: Task) -> list[int]:
    return sorted(
        task.lake.load_table(("raw", STREAM)).scan().to_arrow().column("nunota").to_pylist()
    )


def test_a_tabela_grande_chega_em_poucas_gravacoes(task: Task) -> None:
    # 32 pages of 400 rows pass the SDK's own 10,000-row batch, which must not cut in.
    pages, size = 70, 400
    messages = [_schema()]
    for page in range(pages):
        messages += _rows(page * size, size)
        messages.append(_point(page if page < pages - 1 else None))
    _tap_says(task, messages)
    task.athena.keep_raw = True
    assert task.run(task.spec(NOTAS, whole=False)) == 0
    [result] = task.aws.sent
    [table] = result["tables"]
    assert result["outcome"] == {"kind": "COMPLETE"}
    assert (table["read"], table["written"], table["rows"]) == (28_000, 28_000, 28_000)
    assert _raw_keys(task) == list(range(28_000))
    assert _writes(task) == 3


@pytest.mark.parametrize(
    ("column", "value"),
    [
        ({"type": ["integer", "null"]}, "doze"),
        ({"type": ["string", "null"], "format": "date"}, "31/12/2026"),
        ({"type": ["string", "null"], "format": "date-time"}, "ontem"),
        ({"type": ["boolean", "null"]}, "S"),
    ],
    ids=["inteiro", "data", "data-e-hora", "logico"],
)
def test_o_valor_que_nao_cabe_na_coluna_para_a_rodada_e_diz_a_tabela(
    task: Task, column: dict[str, t.Any], value: str, capfd: pytest.CaptureFixture[str]
) -> None:
    [row] = _rows(1, 1)
    row["record"]["valor"] = value
    _tap_says(task, [_schema(valor=column), row, _point(None)])
    assert task.run(task.spec(NOTAS, whole=False)) == 0
    [result] = task.aws.sent
    assert result["outcome"] == {
        "kind": "ERROR",
        "code": "COPY_LAKE_WRITE_FAILED",
        "table": STREAM,
        "system": {"status": None, "code": ANY, "message": None, "reference": None},
    }
    assert _raw_keys(task) == []
    [said] = [line for line in capfd.readouterr().err.splitlines() if '"WRITE_FAILED"' in line]
    written = json.loads(said)
    assert (written["table"], written["cause"]) == (STREAM, result["outcome"]["system"]["code"])


class Fed:
    """The target with its input held open, so a test sees it between two messages."""

    def __init__(self, process: subprocess.Popen[str], report: Path) -> None:
        self.process = process
        self.report = report

    def send(self, *messages: dict[str, t.Any]) -> None:
        assert self.process.stdin is not None
        for message in messages:
            self.process.stdin.write(f"{json.dumps(message)}\n")
        self.process.stdin.flush()

    def counts(self) -> dict[str, int] | None:
        if not self.report.exists():
            return None
        return t.cast(
            "dict[str, int] | None", json.loads(self.report.read_text())["tables"].get(STREAM)
        )

    def handed_on(self) -> dict[str, t.Any]:
        assert self.process.stdout is not None
        ready, _, _ = select.select([self.process.stdout], [], [], 30)
        assert ready, "the target handed no state on"
        return t.cast("dict[str, t.Any]", json.loads(self.process.stdout.readline()))


@contextmanager
def _fed(task: Task, program: list[str], **config: object) -> Iterator[Fed]:
    path, report = task.target_config({STREAM: "TGFCAB"}, **config)
    process = subprocess.Popen(
        [*program, "--config", str(path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        yield Fed(process, report)
    finally:
        process.kill()
        process.wait(timeout=30)


def _target() -> list[str]:
    return [str(Path(sys.executable).with_name("target-conexus"))]


def _until(said: Callable[[], bool]) -> None:
    deadline = time.monotonic() + 30
    while not said():
        assert time.monotonic() < deadline
        time.sleep(0.05)


def test_a_contagem_lida_sobe_a_cada_pagina_antes_da_gravacao(task: Task) -> None:
    with _fed(task, _target()) as target:
        target.send(_schema(), *_rows(0, 5), _point(0))
        _until(lambda: target.counts() == {"read": 5, "written": 0, "rounded": 0})
        target.send(*_rows(5, 5), _point(1))
        _until(lambda: target.counts() == {"read": 10, "written": 0, "rounded": 0})
        assert _raw_keys(task) == []


def test_o_fim_da_tabela_so_e_dito_com_a_ultima_linha_no_lago(task: Task) -> None:
    with _fed(task, _target()) as target:
        target.send(_schema(), *_rows(0, 5), _point(0), *_rows(5, 5), _point(None))
        assert target.handed_on() == _point(None)["value"]
        assert _raw_keys(task) == list(range(10))
        _until(lambda: json.loads(target.report.read_text())["ended"] == [STREAM])


def test_a_gravacao_pelo_tempo_do_sdk_recomeca_a_conta_de_paginas(task: Task) -> None:
    # The SDK's age limit, brought down to nothing, writes at every record.
    program = [
        sys.executable,
        "-c",
        "from conexus_extraction.copy.target import TargetConexus\n"
        "TargetConexus._MAX_RECORD_AGE_IN_MINUTES = 0\n"
        "TargetConexus.cli()\n",
    ]
    with _fed(task, program, pages_per_write=2) as target:
        target.send(_schema(), *_rows(0, 1), _point(0), *_rows(1, 1))
        assert target.handed_on() == _point(0)["value"]
        assert _writes(task) == 2
        target.send(_point(1))
        target.send(_point(None))
        assert target.handed_on() == _point(None)["value"]


def _slow_append(started: Path, slowed: int) -> str:
    """The target with the n-th append held before its commit, as a big write is."""
    return (
        f"#!{sys.executable}\n"
        "import itertools, pathlib, time\n"
        "from pyiceberg.table import Table\n"
        "from conexus_extraction.copy.target import TargetConexus\n"
        "appends, append = itertools.count(1), Table.append\n"
        "def slow(self, *args, **kwargs):\n"
        f"    if next(appends) == {slowed}:\n"
        f"        pathlib.Path({str(started)!r}).touch()\n"
        "        time.sleep(5)\n"
        "    append(self, *args, **kwargs)\n"
        "Table.append = slow\n"
        "TargetConexus.cli()\n"
    )


def test_o_gravador_parado_no_meio_da_gravacao_nao_entrega_o_ponto(task: Task) -> None:
    started = task.dumps / "append.started"
    script = task.dumps / "slow-target"
    script.write_text(_slow_append(started, 1))
    with _fed(task, [sys.executable, str(script)], pages_per_write=1) as target:
        target.send(_schema(), *_rows(0, 5), _point(0))
        _until(started.exists)
        target.process.send_signal(signal.SIGTERM)
        assert target.process.stdout is not None
        assert target.process.stdout.read() == ""
    assert _raw_keys(task) == []


def test_o_fim_da_tabela_nao_e_dito_durante_a_ultima_gravacao(task: Task) -> None:
    started = task.dumps / "append.started"
    script = task.dumps / "slow-target"
    script.write_text(_slow_append(started, 1))
    with _fed(task, [sys.executable, str(script)]) as target:
        target.send(_schema(), *_rows(0, 5), _point(None))
        _until(started.exists)
        report = json.loads(target.report.read_text())
        assert report["ended"] == []
        assert report["times"][STREAM]["endedAt"] is None


REREAD = {"from": "2026-11", "to": "2026-12", "version": 1}
SOURCE = {"version": 1, "before": 5, "after": 5}


def _closed() -> dict[str, t.Any]:
    """The tap's state that ends a window table's pass, with the months it reread and the counts."""
    bookmark = {"reread": REREAD, "source": SOURCE}
    return {"type": "STATE", "value": {"bookmarks": {STREAM: bookmark}}}


def _wrapped(*lines: str) -> str:
    starts = "from conexus_extraction.copy.target import TargetConexus"
    return "\n".join([f"#!{sys.executable}", *lines, starts, "TargetConexus.cli()", ""])


def test_o_ponto_nao_passa_a_frente_dos_meses_relidos(task: Task) -> None:
    script = task.dumps / "failing-mark"
    script.write_text(
        _wrapped(
            "from conexus_extraction.copy.target import LakeSink",
            "mark = LakeSink.mark",
            "def failing(self, **said):",
            "    if 'reread' in said:",
            "        raise RuntimeError('the catalog is out')",
            "    mark(self, **said)",
            "LakeSink.mark = failing",
        )
    )
    with _fed(task, [sys.executable, str(script)]) as target:
        target.send(_schema(), *_rows(0, 5), _closed())
        assert target.process.stdout is not None
        target.process.wait(timeout=30)
        handed = [json.loads(line) for line in target.process.stdout.read().splitlines()]
    assert _closed()["value"] not in handed
    assert target.process.returncode != 0


def test_o_ponto_vem_depois_do_registro(task: Task) -> None:
    notes = task.dumps / "notes.jsonl"
    script = task.dumps / "noting-target"
    script.write_text(
        _wrapped(
            "import json, pathlib",
            "from conexus_extraction.copy.target import TargetConexus as Noted",
            "write = Noted._write_state_message",
            "def noting(self, state):",
            f"    raw = self.catalog.load_table(('raw', {STREAM!r}))",
            "    note = {'state': state, 'properties': dict(raw.properties)}",
            f"    with pathlib.Path({str(notes)!r}).open('a') as file:",
            "        file.write(json.dumps(note) + '\\n')",
            "    write(self, state)",
            "Noted._write_state_message = noting",
        )
    )
    with _fed(task, [sys.executable, str(script)]) as target:
        target.send(_schema(), *_rows(0, 5), _closed())
        assert target.handed_on() == _closed()["value"]
    [note] = [json.loads(line) for line in notes.read_text().splitlines()]
    [record] = [
        json.loads(value)
        for name, value in note["properties"].items()
        if name.startswith(ROUND_PREFIX)
    ]
    assert note["state"] == _closed()["value"]
    assert (record.get("reread"), record.get("source")) == (REREAD, SOURCE)


def test_o_ponto_so_passa_depois_das_linhas_da_tabela_que_a_forma_nova_trocou(task: Task) -> None:
    with _fed(task, _target(), pages_per_write=1000) as target:
        target.send(_schema(), *_rows(0, 3), _schema(extra={"type": ["string", "null"]}))
        target.send(*_rows(3, 3), _point(None))
        assert target.handed_on() == _point(None)["value"]
    assert sorted(_raw_keys(task)) == [0, 1, 2, 3, 4, 5]


def _saved_point(task: Task, connection: str) -> int | None:
    """The last key the saved state says the next round starts after."""
    saved = task.state / COMPANY / connection / STATE_ID / "state.json"
    if not saved.exists():
        return None
    bookmarks = json.loads(saved.read_text())["completed"]["singer_state"]["bookmarks"]
    return int(bookmarks[STREAM]["pass"]["after"]["after"][0])


@pytest.mark.parametrize("closed", [True, False], ids=["parar", "stoptask"])
@pytest.mark.parametrize("slowed", [1, 2], ids=["primeira", "ultima"])
def test_a_rodada_parada_no_meio_de_uma_gravacao_nao_perde_linha(
    task: Task, monkeypatch: pytest.MonkeyPatch, closed: bool, slowed: int
) -> None:
    # The double's three pages: two in the first write, the last in the second.
    monkeypatch.setenv("TARGET_CONEXUS_PAGES_PER_WRITE", "2")
    started = task.dumps / "append.started"
    program = task.plugins / "target-conexus"
    real = program.read_text()
    program.write_text(_slow_append(started, slowed))

    def stop() -> None:
        _until(started.exists)
        if closed:
            task.aws.parameters.clear()
        os.kill(os.getpid(), signal.SIGTERM)

    stopper = threading.Thread(target=stop, daemon=True)
    stopper.start()
    spec = task.spec(NOTAS, whole=False)
    task.run(spec)
    stopper.join()
    held = set(_raw_keys(task))
    keys = sorted(row["nunota"] for row in task.source(spec)[STREAM])
    point = _saved_point(task, spec["connectionId"])
    assert point is None if slowed == 1 else point is not None
    assert {key for key in keys if point is not None and key <= point} <= held
    program.write_text(real)
    again = task.spec(NOTAS, whole=False, connection=spec["connectionId"])
    assert task.run(again) == 0
    current = task.lake.load_table(("bronze", STREAM)).scan().to_arrow()
    assert sorted(current.column("nunota").to_pylist()) == keys
