from __future__ import annotations

import json
import time
import typing as t
from collections.abc import Callable, Mapping, Sequence

from pyiceberg.catalog import Catalog

from conexus_extraction.target import ARRIVAL, CURRENT, RAW, ROUND, ROUND_PREFIX

APPLIED = "conexus.rodada.aplicada"
VERSION = "_sdc_table_version"
POLL_SECONDS = 0.2
FINISHED = {"SUCCEEDED", "FAILED", "CANCELLED"}


class Mode(t.TypedDict, total=False):
    kind: t.Required[t.Literal["CHANGED", "WINDOW", "FULL"]]
    column: str
    reread: int


class Record(t.TypedDict):
    """What the target left of one round (`target.py`)."""

    complete: int | None
    reread: dict[str, t.Any] | None


class UpdateCounts(t.NamedTuple):
    """The rows `current` holds, and whether the pass applied read the whole table."""

    rows: int
    whole: bool


class UpdateFailed(Exception):
    """`code` is Athena's error type, never its sentence; `cause` names any other failure."""

    def __init__(self, code: int | None, cause: str | None = None) -> None:
        super().__init__(code, cause)
        self.code = code
        self.cause = cause


class Athena:
    """The company's workgroup: one statement at a time, to its end."""

    def __init__(
        self,
        client: t.Any,
        workgroup: str,
        catalog: str,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._client = client
        self._workgroup = workgroup
        self._catalog = catalog
        self._sleep = sleep

    def run(self, sql: str) -> str:
        query: str = self._client.start_query_execution(
            QueryString=sql,
            WorkGroup=self._workgroup,
            QueryExecutionContext={"Catalog": self._catalog, "Database": CURRENT},
        )["QueryExecutionId"]
        self._finished(query)
        return query

    def text(self, sql: str) -> str | None:
        """The one cell of a query that selects one; null when it is null."""
        rows = self._client.get_query_results(QueryExecutionId=self.run(sql))["ResultSet"]["Rows"]
        cell: str | None = rows[1]["Data"][0].get("VarCharValue")
        return cell

    def number(self, sql: str) -> int:
        cell = self.text(sql)
        return 0 if cell is None else int(cell)

    def _finished(self, query: str) -> None:
        while True:
            status = self._client.get_query_execution(QueryExecutionId=query)["QueryExecution"][
                "Status"
            ]
            if status["State"] in FINISHED:
                break
            self._sleep(POLL_SECONDS)
        if status["State"] != "SUCCEEDED":
            raise UpdateFailed(status.get("AthenaError", {}).get("ErrorType"))


def _name(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _month_of(column: str) -> str:
    return f"substr(CAST({_name(column)} AS varchar), 1, 7)"


def _latest_of_round(table: str, key: Sequence[str], mode: Mode, order: int) -> str:
    keys = ", ".join(_name(column) for column in key)
    changed = (
        f"{_name(mode['column'].lower())} DESC NULLS LAST, " if mode["kind"] == "CHANGED" else ""
    )
    return (
        f"(SELECT * FROM (SELECT b.*, row_number() OVER (PARTITION BY {keys} "
        f"ORDER BY {changed}{ARRIVAL} DESC) AS rn FROM {_name(RAW)}.{_name(table)} b "
        f"WHERE {ROUND} = {order}) WHERE rn = 1)"
    )


def _merges(
    table: str, key: Sequence[str], columns: Sequence[str], mode: Mode, order: int
) -> list[str]:
    """One case per statement: Athena fails a `MERGE` of two cases on a wide table."""
    on = " AND ".join(f"a.{_name(column)} = s.{_name(column)}" for column in key)
    source = _latest_of_round(table, key, mode, order)
    head = f"MERGE INTO {_name(CURRENT)}.{_name(table)} a USING {source} s ON ({on}) "
    sets = ", ".join(f"{_name(c)} = s.{_name(c)}" for c in columns if c not in key)
    names = ", ".join(_name(column) for column in columns)
    values = ", ".join(f"s.{_name(column)}" for column in columns)
    return [
        f"{head}WHEN MATCHED THEN UPDATE SET {sets}",
        f"{head}WHEN NOT MATCHED THEN INSERT ({names}) VALUES ({values})",
    ]


def _delete_older(table: str, version: int) -> str:
    return f"DELETE FROM {_name(CURRENT)}.{_name(table)} WHERE {VERSION} < {version}"


def _recorded(properties: Mapping[str, str]) -> list[tuple[int, Record]]:
    return sorted(
        (int(name.removeprefix(ROUND_PREFIX)), t.cast("Record", json.loads(value)))
        for name, value in properties.items()
        if name.startswith(ROUND_PREFIX)
    )


class Updater:
    """`current` follows `raw` round by round at the mode's grain, then `raw` is cleaned."""

    def __init__(self, catalog: Catalog, athena: Athena) -> None:
        self._catalog = catalog
        self._athena = athena

    def update(
        self,
        table: str,
        *,
        key: Sequence[str],
        mode: Mode,
        history: bool,
        since: str | None,
    ) -> UpdateCounts:
        try:
            return self._update(table, key=key, mode=mode, history=history, since=since)
        except UpdateFailed:
            raise
        except Exception as error:
            raise UpdateFailed(None, type(error).__name__) from error

    def _update(
        self,
        table: str,
        *,
        key: Sequence[str],
        mode: Mode,
        history: bool,
        since: str | None,
    ) -> UpdateCounts:
        raw = self._catalog.load_table((RAW, table))
        with self._catalog.load_table((CURRENT, table)).update_schema() as evolving:
            evolving.union_by_name(raw.schema())
        current = self._catalog.load_table((CURRENT, table))
        columns = [field.name for field in current.schema().fields]
        applied = int(current.properties.get(APPLIED, "0"))
        whole = False
        # One round at a time, the empty ones included: all pending rows in one `MERGE` lose
        # versions (the lab's P2-E, 218 of 300 histories).
        for order, record in _recorded(raw.properties):
            if order > applied:
                self._apply(table, order, record, key, columns, mode, since)
                whole = whole or record["complete"] is not None
            # Two commits, so a task that falls between them finds the round already applied.
            self._leave_raw(table, order, history)
        rows = self._athena.number(f"SELECT count(*) FROM {_name(CURRENT)}.{_name(table)}")
        return UpdateCounts(rows=rows, whole=whole)

    def _apply(
        self,
        table: str,
        order: int,
        record: Record,
        key: Sequence[str],
        columns: Sequence[str],
        mode: Mode,
        since: str | None,
    ) -> None:
        for statement in _merges(table, key, columns, mode, order):
            self._athena.run(statement)
        if record["complete"] is not None:
            self._athena.run(self._delete_older_than_pass(table, mode, record["complete"], since))
        elif mode["kind"] == "WINDOW" and record["reread"] is not None:
            self._athena.run(self._delete_older_in_reread(table, mode, record["reread"]))
        # Reloaded: the statements above moved the table, and the state goes last.
        with self._catalog.load_table((CURRENT, table)).transaction() as transaction:
            transaction.set_properties({APPLIED: str(order)})

    def _leave_raw(self, table: str, order: int, history: bool) -> None:
        # The record goes last: while it stands, the next task deletes the rows again.
        if not history:
            self._athena.run(f"DELETE FROM {_name(RAW)}.{_name(table)} WHERE {ROUND} <= {order}")
        with self._catalog.load_table((RAW, table)).transaction() as transaction:
            transaction.remove_properties(f"{ROUND_PREFIX}{order}")

    def _delete_older_than_pass(
        self, table: str, mode: Mode, version: int, since: str | None
    ) -> str:
        older = _delete_older(table, version)
        if mode["kind"] != "WINDOW" or since is None:
            return older
        return f"{older} AND {_month_of(mode['column'].lower())} >= '{since[:7]}'"

    def _delete_older_in_reread(self, table: str, mode: Mode, reread: Mapping[str, t.Any]) -> str:
        """The scope is what the pass reread, not what it brought: a month the source emptied
        leaves too (dlt's `delete-insert` with `destination_scope`)."""
        month = _month_of(mode["column"].lower())
        return (
            f"{_delete_older(table, reread['version'])} "
            f"AND {month} >= '{reread['from']}' AND {month} <= '{reread['to']}'"
        )
