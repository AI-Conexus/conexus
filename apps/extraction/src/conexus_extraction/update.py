from __future__ import annotations

import json
import re
import time
import typing as t
from collections.abc import Callable, Mapping, Sequence

from botocore.exceptions import BotoCoreError, ClientError
from pyiceberg.catalog import Catalog

from conexus_extraction.contract import ChangedColumn, Totals
from conexus_extraction.target import (
    ARRIVAL,
    CURRENT,
    RAW,
    ROUND,
    ROUND_PREFIX,
    changed_columns,
    replace_columns,
)

# The tap's column on a removal list: the source no longer had the row's key when asked.
ABSENT = "_conexus_ausente"

APPLIED = "conexus.rodada.aplicada"
VERSION = "_sdc_table_version"
POLL_SECONDS = 0.2
FINISHED = {"SUCCEEDED", "FAILED", "CANCELLED"}
# The error's name, which opens Athena's sentence: `TABLE_NOT_FOUND: line 1:15: ...`.
NAMED = re.compile(r"[A-Z][A-Z0-9_]+(?=:)")
# The errors whose sentence speaks only of names, the one the log and the person read. Another may
# quote a cell (S41): Athena keeps it, under the query's id.
NAMES_ONLY = {"TABLE_NOT_FOUND", "SCHEMA_NOT_FOUND", "COLUMN_NOT_FOUND"}
# The catalog's path before a name, and the AWS account's number that path carries.
CATALOG_PATH = re.compile(r'"[^"]*(?:catalog|\d{12})[^"]*"\.')
ACCOUNT = re.compile(r"\d{12}")
# A `MERGE`'s one case, and the table a statement writes.
CASE = re.compile(r"\bTHEN (UPDATE|INSERT|DELETE)\b")
WRITTEN = re.compile(r'^(?:MERGE INTO|DELETE FROM|INSERT INTO) "(raw|bronze)"')

Log = Callable[..., None]


class Mode(t.TypedDict, total=False):
    kind: t.Required[t.Literal["CHANGED", "WINDOW", "FULL"]]
    column: str
    reread: int
    registry: bool


class Record(t.TypedDict):
    """What the target left of one round (`target.py`)."""

    complete: int | None
    reread: dict[str, t.Any] | None
    source: t.NotRequired[dict[str, int] | None]
    read: t.NotRequired[int]


class Removal(t.NamedTuple):
    """A list the source keeps of the rows it removed from a table: `key` holds that table's key in
    its order."""

    removed_by: str
    key: Sequence[str]


class UpdateCounts(t.NamedTuple):
    """The rows `bronze` holds, whether the pass applied read the whole table, whether it came back
    with no row and so removed none, the totals of a whole pass, and how many the removal lists
    took."""

    rows: int
    whole: bool
    kept: bool = False
    totals: Totals | None = None
    removed: int = 0
    bytes: int | None = None


class Leaving(t.NamedTuple):
    """The rows a pass removes by not bringing them: the ones older than `version` in `scope`.
    `asked_for` narrows the ones whose leaving nobody asked for."""

    version: int
    scope: str = ""
    asked_for: str = ""


class UpdateFailed(Exception):
    """`code` is Athena's error type and `cause` its error's name; `said` is what else the log
    keeps of a statement Athena refused. Of any other failure, `cause` is the exception's name."""

    def __init__(
        self,
        code: int | None,
        cause: str | None = None,
        said: Mapping[str, str | bool] | None = None,
    ) -> None:
        super().__init__(code, cause)
        self.code = code
        self.cause = cause
        self.said = dict(said or {})


class ColumnTypeChanged(Exception):
    """`raw` holds a column with a new type and no pending round reads the table whole, so `bronze`
    keeps the old one rather than empty it without the rows that refill it."""

    def __init__(self, column: ChangedColumn) -> None:
        super().__init__(column["name"])
        self.column = column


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
        # What the statements run through here have read and taken, as Athena said of each.
        self.scanned_bytes = 0
        self.engine_ms = 0

    def run(self, sql: str, database: str = CURRENT) -> str:
        query: str = self._client.start_query_execution(
            QueryString=sql,
            WorkGroup=self._workgroup,
            QueryExecutionContext={"Catalog": self._catalog, "Database": database},
        )["QueryExecutionId"]
        self._finished(query, sql)
        return query

    def text(self, sql: str) -> str | None:
        """The one cell of a query that selects one; null when it is null."""
        rows = self._client.get_query_results(QueryExecutionId=self.run(sql))["ResultSet"]["Rows"]
        cell: str | None = rows[1]["Data"][0].get("VarCharValue")
        return cell

    def number(self, sql: str) -> int:
        cell = self.text(sql)
        return 0 if cell is None else int(cell)

    def _finished(self, query: str, sql: str) -> None:
        while True:
            execution = self._client.get_query_execution(QueryExecutionId=query)["QueryExecution"]
            status = execution["Status"]
            if status["State"] in FINISHED:
                statistics = execution.get("Statistics", {})
                self.scanned_bytes += statistics.get("DataScannedInBytes", 0)
                self.engine_ms += statistics.get("EngineExecutionTimeInMillis", 0)
                break
            self._sleep(POLL_SECONDS)
        if status["State"] != "SUCCEEDED":
            raise _refused(query, sql, status)


def _refused(query: str, sql: str, status: Mapping[str, t.Any]) -> UpdateFailed:
    error = status.get("AthenaError", {})
    sentence: str = status.get("StateChangeReason", "")
    named = NAMED.match(sentence)
    name = named[0] if named else None
    case, written = CASE.search(sql), WRITTEN.match(sql)
    words = [sql.split(maxsplit=1)[0]]
    if words == ["MERGE"] and case:
        words.append(case[1])
    if written:
        words.append(written[1])
    said: dict[str, str | bool] = {
        "statement": ".".join(words),
        "query": query,
        "retryable": error.get("Retryable", False),
    }
    if name in NAMES_ONLY:
        reason = sentence.removeprefix(f"{name}:").strip()
        said["message"] = ACCOUNT.sub("<account>", CATALOG_PATH.sub("", reason))[:1000]
    return UpdateFailed(error.get("ErrorType"), name, said)


def _name(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def size_of(athena: Athena, area: str, table: str, log: Log) -> int | None:
    """The data files' bytes of the table's newest version, from its Iceberg summary; None, logged,
    when unread. The aggregate answers one row, null for a table with no version; `element_at`
    answers null for a missing key where a subscript fails the query."""
    query = (
        "SELECT max_by(element_at(summary, 'total-files-size'), committed_at) "
        f"FROM {_name(area)}.{_name(table + '$snapshots')}"
    )
    try:
        cell = athena.text(query)
    except (UpdateFailed, BotoCoreError, ClientError) as error:
        log("LAKE_SIZE_UNREAD", area=area, table=table, error=type(error).__name__)
        return None
    if cell is None:
        log("LAKE_SIZE_UNREAD", area=area, table=table, error="NO_TOTAL")
        return None
    return int(cell)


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


def _removes(table: str, key: Sequence[str], removal: Removal) -> str:
    """A row leaves when the source was asked for its key and no longer had it, in the round that
    last brought the row or a later one: a row a later round brings is the key used again. One
    source row per key, or Athena refuses a target row two match."""
    listed = ", ".join(_name(column) for column in removal.key)
    on = " AND ".join(
        f"a.{_name(own)} = e.{_name(theirs)}" for own, theirs in zip(key, removal.key, strict=True)
    )
    return (
        f"MERGE INTO {_name(CURRENT)}.{_name(table)} a USING "
        f'(SELECT {listed}, max({ROUND}) AS "_conexus_saiu" '
        f"FROM {_name(CURRENT)}.{_name(removal.removed_by)} WHERE {ABSENT} GROUP BY {listed}) e "
        f'ON ({on}) WHEN MATCHED AND a.{ROUND} <= e."_conexus_saiu" THEN DELETE'
    )


def _leaving(mode: Mode, record: Record, since: str | None) -> Leaving | None:
    """The scope is what the pass read, not what it brought: a month the source emptied leaves too
    (dlt's `delete-insert` with `destination_scope`). A start date takes out the older rows of a
    table it limits, so those leaving says nothing about the source."""
    complete, reread = record["complete"], record["reread"]
    if complete is not None:
        if since is None or mode["kind"] == "FULL" or mode.get("registry"):
            return Leaving(complete)
        column = mode["column"].lower()
        if mode["kind"] == "WINDOW":
            return Leaving(complete, f" AND {_month_of(column)} >= '{since[:7]}'")
        return Leaving(complete, asked_for=f" AND CAST({_name(column)} AS varchar) >= '{since}'")
    if mode["kind"] != "WINDOW" or reread is None:
        return None
    month = _month_of(mode["column"].lower())
    months = f" AND {month} >= '{reread['from']}' AND {month} <= '{reread['to']}'"
    return Leaving(reread["version"], months)


def _recorded(properties: Mapping[str, str]) -> list[tuple[int, Record]]:
    return sorted(
        (int(name.removeprefix(ROUND_PREFIX)), t.cast("Record", json.loads(value)))
        for name, value in properties.items()
        if name.startswith(ROUND_PREFIX)
    )


class Updater:
    """`bronze` follows `raw` round by round at the mode's grain, then `raw` is cleaned."""

    def __init__(self, catalog: Catalog, athena: Athena, log: Log) -> None:
        self._catalog = catalog
        self._athena = athena
        self._log = log

    def update(
        self,
        table: str,
        *,
        key: Sequence[str],
        mode: Mode,
        history: bool,
        since: str | None,
        may_empty: bool = False,
        removals: Sequence[Removal] = (),
    ) -> UpdateCounts:
        try:
            return self._update(
                table,
                key=key,
                mode=mode,
                history=history,
                since=since,
                may_empty=may_empty,
                removals=removals,
            )
        except (UpdateFailed, ColumnTypeChanged):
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
        may_empty: bool,
        removals: Sequence[Removal],
    ) -> UpdateCounts:
        raw = self._catalog.load_table((RAW, table))
        current = self._catalog.load_table((CURRENT, table))
        applied = int(current.properties.get(APPLIED, "0"))
        replaced = changed_columns(current, raw.schema())
        if replaced:
            pending = [record for order, record in _recorded(raw.properties) if order > applied]
            if all(record["complete"] is None for record in pending):
                raise ColumnTypeChanged(replaced[0].column())
            replace_columns(current, replaced)
        with self._catalog.load_table((CURRENT, table)).update_schema() as evolving:
            evolving.union_by_name(raw.schema())
        current = self._catalog.load_table((CURRENT, table))
        columns = [field.name for field in current.schema().fields]
        whole = kept = False
        totals: Totals | None = None
        # One round at a time, the empty ones included: all pending rows in one `MERGE` lose
        # versions (the lab's P2-E, 218 of 300 histories).
        for order, record in _recorded(raw.properties):
            if order > applied:
                kept = self._apply(table, order, record, key, columns, mode, since, may_empty)
                if record["complete"] is not None:
                    whole = True
                    # Here, before a later round's rows join the version.
                    totals = self._totals(table, record["complete"], record.get("source"))
            # Two commits, so a task that falls between them finds the round already applied.
            self._leave_raw(table, order, history)
        rows = self._rows(table)
        removed = 0
        if removals:
            for removal in removals:
                self._athena.run(_removes(table, key, removal))
            before, rows = rows, self._rows(table)
            removed = before - rows
        return UpdateCounts(
            rows=rows,
            whole=whole,
            kept=kept,
            totals=totals,
            removed=removed,
            bytes=size_of(self._athena, CURRENT, table, self._log),
        )

    def _rows(self, table: str) -> int:
        return self._athena.number(f"SELECT count(*) FROM {_name(CURRENT)}.{_name(table)}")

    def _totals(self, table: str, version: int, source: dict[str, int] | None) -> Totals | None:
        """The lake's rows of the whole pass, not all of them: a table by month with a start date
        keeps older months the system's count leaves out. A bookmark saved by an earlier pass
        carries counts of its own version."""
        if source is None or source["version"] != version:
            return None
        lake = self._athena.number(
            f"SELECT count_if({VERSION} >= {version}) FROM {_name(CURRENT)}.{_name(table)}"
        )
        return {"before": source["before"], "after": source["after"], "lake": lake}

    def _apply(
        self,
        table: str,
        order: int,
        record: Record,
        key: Sequence[str],
        columns: Sequence[str],
        mode: Mode,
        since: str | None,
        may_empty: bool,
    ) -> bool:
        if key:
            kept = self._merged(table, order, record, key, columns, mode, since, may_empty)
        else:
            kept = self._replaced(table, order, record, columns, may_empty)
        # Reloaded: the statements above moved the table, and the state goes last.
        with self._catalog.load_table((CURRENT, table)).transaction() as transaction:
            transaction.set_properties({APPLIED: str(order)})
        return kept

    def _merged(
        self,
        table: str,
        order: int,
        record: Record,
        key: Sequence[str],
        columns: Sequence[str],
        mode: Mode,
        since: str | None,
        may_empty: bool,
    ) -> bool:
        for statement in _merges(table, key, columns, mode, order):
            self._athena.run(statement)
        leaving = _leaving(mode, record, since)
        kept = False
        if leaving is not None:
            # A round that read a row costs no query: its rows are in `bronze` by now.
            silent = not may_empty and record.get("read", 0) == 0
            kept = silent and self._would_only_remove(table, leaving)
            if not kept:
                self._athena.run(
                    f"DELETE FROM {_name(CURRENT)}.{_name(table)} "
                    f"WHERE {VERSION} < {leaving.version}{leaving.scope}"
                )
        return kept

    def _replaced(
        self, table: str, order: int, record: Record, columns: Sequence[str], may_empty: bool
    ) -> bool:
        """A table with no key has no row to match: the pass that read it whole takes the place of
        what `bronze` held, and a round stopped before its end leaves `bronze` as it is. A pass that
        came back with no row replaces nothing unless a person said the table is empty."""
        if record["complete"] is None:
            return False
        if not may_empty and record.get("read", 0) == 0 and self._rows(table) > 0:
            return True
        names = ", ".join(_name(column) for column in columns)
        # Delete first: a task that falls between the two finds the round not applied, and again
        # deletes and inserts, so the rows never double.
        self._athena.run(f"DELETE FROM {_name(CURRENT)}.{_name(table)} WHERE true")
        self._athena.run(
            f"INSERT INTO {_name(CURRENT)}.{_name(table)} ({names}) "
            f"SELECT {names} FROM {_name(RAW)}.{_name(table)} WHERE {ROUND} = {order}"
        )
        return False

    def _would_only_remove(self, table: str, leaving: Leaving) -> bool:
        """The pass brought none of `bronze`'s rows and some would leave. Asked of `bronze`, where
        a pass resumed from an earlier round already has that round's rows."""
        older = f"{VERSION} < {leaving.version}{leaving.scope}{leaving.asked_for}"
        return (
            self._athena.number(
                f"SELECT CASE WHEN count_if({VERSION} >= {leaving.version}) = 0 "
                f"THEN count_if({older}) ELSE 0 END FROM {_name(CURRENT)}.{_name(table)}"
            )
            > 0
        )

    def _leave_raw(self, table: str, order: int, history: bool) -> None:
        # The record goes last: while it stands, the next task deletes the rows again.
        if not history:
            self._athena.run(f"DELETE FROM {_name(RAW)}.{_name(table)} WHERE {ROUND} <= {order}")
        with self._catalog.load_table((RAW, table)).transaction() as transaction:
            transaction.remove_properties(f"{ROUND_PREFIX}{order}")
