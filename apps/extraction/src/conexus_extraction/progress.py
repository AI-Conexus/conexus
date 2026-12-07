from __future__ import annotations

import json
import threading
import typing as t
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

from botocore.exceptions import BotoCoreError, ClientError

from conexus_extraction.contract import Progress, TableState, TableTimes

# Airbyte flushes its counts at the same beat (`persistenceFlushPeriodSec`).
PERIOD = 10.0
# A write that hangs is left behind: the round's result does not wait for it.
STOP_WAIT = 2.0

Put = Callable[[str], None]
Log = Callable[..., None]


def times_of(times: Mapping[str, TableTimes], name: str) -> TableTimes:
    """When the table's copy began and ended in this round; null for what has not happened."""
    return times.get(name, {"startedAt": None, "endedAt": None})


class Beat:
    """Where each table of the round is, from the target's report and the entry's own marks."""

    def __init__(self, tables: Sequence[str], report: Path, put: Put, log: Log) -> None:
        self._tables = tables
        self._report = report
        self._put = put
        self._log = log
        self._marks: dict[str, t.Literal["UPDATING", "FAILED"]] = {}
        self._written: str | None = None
        self._done = threading.Event()
        self._thread = threading.Thread(target=self._beat, name="progress-beat", daemon=True)
        self._thread.start()

    def updating(self, table: str) -> None:
        self._marks[table] = "UPDATING"

    def failed(self, table: str) -> None:
        self._marks[table] = "FAILED"

    def stop(self) -> None:
        self._done.set()
        self._thread.join(timeout=STOP_WAIT)

    def _beat(self) -> None:
        while not self._done.wait(PERIOD):
            self._write()

    def _write(self) -> None:
        body = json.dumps(self._progress())
        if body == self._written:
            return
        try:
            self._put(body)
        except (BotoCoreError, ClientError) as error:
            self._log("PROGRESS_NOT_WRITTEN", error=type(error).__name__)
            return
        self._written = body

    def _progress(self) -> Progress:
        try:
            report: Mapping[str, t.Any] = json.loads(self._report.read_text())
        except FileNotFoundError:
            report = {"tables": {}, "ended": []}
        times = report.get("times", {})
        return {
            "tables": [
                {
                    "name": name,
                    "state": self._state(name, report),
                    "read": report["tables"].get(name, {}).get("read", 0),
                    **times_of(times, name),
                }
                for name in self._tables
            ]
        }

    def _state(self, name: str, report: Mapping[str, t.Any]) -> TableState:
        if name in self._marks:
            return self._marks[name]
        if name in report["ended"]:
            return "COPIED"
        return "COPYING" if name in report["tables"] else "QUEUED"
