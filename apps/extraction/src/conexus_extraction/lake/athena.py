"""The company's Athena workgroup, which the copy and the treatment both run statements through."""

from __future__ import annotations

import re
import time
import typing as t
from collections.abc import Callable, Mapping

from botocore.exceptions import BotoCoreError, ClientError

from conexus_extraction.lake.layers import CURRENT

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


def quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def size_of(athena: Athena, area: str, table: str, log: Log) -> int | None:
    """The data files' bytes of the table's newest version, from its Iceberg summary; None, logged,
    when unread. The aggregate answers one row, null for a table with no version; `element_at`
    answers null for a missing key where a subscript fails the query."""
    query = (
        "SELECT max_by(element_at(summary, 'total-files-size'), committed_at) "
        f"FROM {quoted(area)}.{quoted(table + '$snapshots')}"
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
