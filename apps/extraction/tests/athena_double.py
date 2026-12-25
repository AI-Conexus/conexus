from __future__ import annotations

import json
import re
import typing as t
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import duckdb
import pyarrow as pa
from pyiceberg.catalog import Catalog
from pyiceberg.expressions import AlwaysTrue

RECORDINGS = Path(__file__).parents[3] / "apps/server/src/platform/recordings/aws"
U1 = Path(__file__).parent / "recordings"
DBT = '-- /* {"app": "dbt"'
REFUSED_AT_START = "treat-syntax-error"
CTAS = re.compile(
    r'create table "[^"]+"\."(silver|gold)"\."([a-z0-9_]+)"\s+with \([^)]*\)\s+as\s(.*)',
    re.DOTALL,
)
MERGE = re.compile(
    r'^MERGE INTO ("[a-z]+"\."[a-z0-9_]+") a USING (.*) ([a-z]) ON \((.*?)\) WHEN ', re.DOTALL
)
TARGET = re.compile(r'^\s*(?:MERGE INTO|DELETE FROM|INSERT INTO)\s+"(raw|bronze)"\."([a-z0-9_]+)"')
# `size_of`'s statement: DuckDB cannot run `$snapshots`, so the double answers it from the local
# table's current snapshot, which the installed PyIceberg wrote with the same `total-files-size`.
SNAPSHOTS = re.compile(
    r"""^SELECT max_by\(element_at\(summary, 'total-files-size'\), committed_at\) """
    r"""FROM "([a-z]+)"\."([a-z0-9_]+)\$snapshots"$"""
)
CATALOG = re.compile(r'"s3tablescatalog/[a-z0-9-]+"\.')
# Athena's DDL takes a name that starts with a digit only between backticks (U1 of #1673).
DROP = re.compile(r"^DROP TABLE IF EXISTS `([a-z0-9_]+)`$")


def recording(name: str) -> dict[str, t.Any]:
    return t.cast("dict[str, t.Any]", json.loads((RECORDINGS / f"{name}.json").read_text()))


def recorded_answer(
    scenario: str,
    api: str,
    *,
    status: int = 200,
    state: str | None = None,
    statement: str | None = None,
) -> dict[str, t.Any]:
    for line in (U1 / f"{scenario}.jsonl").read_text().splitlines()[1:]:
        answer = t.cast("dict[str, t.Any]", json.loads(line))
        if (answer["api"], answer["status"]) != (api, status):
            continue
        execution = json.loads(answer["body"])["QueryExecution"] if state else {}
        if (state is None or execution["Status"]["State"] == state) and (
            statement is None or execution["StatementType"] == statement
        ):
            return answer
    raise AssertionError(f"{scenario} holds no {api} {status} {state}")


def _matched_twice(connection: duckdb.DuckDBPyConnection, sql: str) -> bool:
    """Trino fails a `MERGE` in which two source rows match one target row; DuckDB does not."""
    merge = MERGE.match(sql)
    if merge is None:
        return False
    target, source, alias, on = merge.groups()
    twice = connection.execute(
        f"SELECT 1 FROM {target} a JOIN {source} {alias} ON ({on}) "
        "GROUP BY a.rowid HAVING count(*) > 1 LIMIT 1"
    )
    return twice.fetchone() is not None


@dataclass(frozen=True)
class Refusal:
    recording: str
    line_of: str | None = None

    def said(self, body: str, sql: str) -> str:
        if self.line_of is None:
            return body
        line = sql[: sql.index(self.line_of)].count("\n") + 1
        return re.sub(r"line \d+:", f"line {line}:", body)


@dataclass
class Execution:
    sql: str
    failed: bool
    rows: list[tuple[t.Any, ...]] = field(default_factory=list)
    refusal: Refusal | None = None
    unseen: bool = False


@dataclass
class AthenaDouble:
    """Athena, and the Glue catalog dbt reads, as the laboratory recorded them (the envelopes), with
    the statements run by DuckDB on the local Iceberg tables: Trino's dialect is proved on the
    laboratory, not here."""

    catalog: Catalog
    executions: dict[str, Execution] = field(default_factory=dict)
    refuse: Callable[[str], bool] = lambda _sql: False
    keep_raw: bool = False
    # The summary the double answers `$snapshots` from lacks `total-files-size`.
    unsized: bool = False
    refusals: dict[str, Refusal] = field(default_factory=dict)
    # The statements Athena answers as `TABLE_NOT_FOUND`, though the catalog has the table.
    unseen: Callable[[str], bool] = lambda _sql: False
    # The sentence a statement refused by `refuse` answers, in the recorded envelope.
    says: str | None = None
    workgroups: set[str] = field(default_factory=set)
    dropped: list[str] = field(default_factory=list)
    refuse_rename: set[tuple[str, str]] = field(default_factory=set)
    # A rename that happens whose reply is lost: the caller's replay finds the source gone (404).
    lose_reply: set[tuple[str, str]] = field(default_factory=set)
    renames: list[tuple[str, str, str | None]] = field(default_factory=list)

    @property
    def statements(self) -> list[str]:
        return [execution.sql for execution in self.executions.values()]

    def answer(self, target: str, request: dict[str, t.Any]) -> tuple[dict[str, t.Any], str]:
        match target.removeprefix("AmazonAthena."):
            case "StartQueryExecution":
                self.workgroups.add(request["WorkGroup"])
                space = request.get("QueryExecutionContext", {}).get("Database", "")
                return self._start(request["QueryString"], space)
            case "GetQueryExecution":
                return self._execution(self.executions[request["QueryExecutionId"]], request)
            case "GetQueryResults":
                return self._results(self.executions[request["QueryExecutionId"]], request)
            case other:
                raise AssertionError(other)

    def glue(self, target: str, request: dict[str, t.Any]) -> tuple[dict[str, t.Any], str]:
        space = request.get("DatabaseName", "")
        match target.removeprefix("AWSGlue."):
            case "GetDatabases":
                found = recorded_answer("treat-first-build", "GetDatabases")
                return found, found["body"]
            case "GetTables" if (space,) not in self.catalog.list_namespaces():
                absent = recorded_answer("treat-area-absent", "GetTables", status=400)
                return absent, absent["body"]
            case "GetTables":
                found = recorded_answer("treat-rebuild", "GetTables")
                shape = json.loads(found["body"])["TableList"][0]
                tables = [
                    self._table(shape, space, name) for _, name in self.catalog.list_tables(space)
                ]
                return found, json.dumps({"TableList": tables})
            case "GetTable":
                found = recorded_answer("treat-rebuild", "GetTable")
                shape = json.loads(found["body"])["Table"]
                return found, json.dumps({"Table": self._table(shape, space, request["Name"])})
            case "DeleteTable":
                self.catalog.drop_table((space, request["Name"]))
                self.dropped.append(f"{space}.{request['Name']}")
                gone = recorded_answer("treat-rebuild", "DeleteTable")
                return gone, gone["body"]
            case other:
                raise AssertionError(other)

    def get_table(self, space: str, name: str) -> tuple[dict[str, t.Any], str]:
        if not self.catalog.table_exists((space, name)):
            missing = recorded_answer("treat-swap", "GetTable", status=404)
            return missing, missing["body"]
        found = recorded_answer("treat-swap", "GetTable")
        return found, json.dumps({**json.loads(found["body"]), "name": name, "namespace": [space]})

    def rename_table(
        self, space: str, name: str, new: str, token: str | None = None
    ) -> tuple[dict[str, t.Any], str]:
        self.renames.append((name, new, token))
        stale = token is not None and token != self.token()
        if stale or (name, new) in self.refuse_rename or self.catalog.table_exists((space, new)):
            taken = recorded_answer("treat-swap", "RenameTable", status=409)
            return taken, taken["body"]
        if not self.catalog.table_exists((space, name)):
            missing = recorded_answer("treat-swap", "RenameTable", status=404)
            return missing, missing["body"]
        self.catalog.rename_table((space, name), (space, new))
        if (name, new) in self.lose_reply:
            self.lose_reply.discard((name, new))
            lost = recorded_answer("treat-swap", "RenameTable", status=404)
            return lost, lost["body"]
        renamed = recorded_answer("treat-swap", "RenameTable", status=204)
        return renamed, renamed["body"]

    def token(self) -> str:
        """The version every `GetTable` answers; a rename sending another is stale (409)."""
        found = recorded_answer("treat-swap", "GetTable")
        return t.cast("str", json.loads(found["body"])["versionToken"])

    def _table(self, shape: dict[str, t.Any], space: str, name: str) -> dict[str, t.Any]:
        federated = {**shape["FederatedTable"], "DatabaseIdentifier": space, "Identifier": name}
        return {**shape, "DatabaseName": space, "Name": name, "FederatedTable": federated}

    def _start(self, sql: str, space: str) -> tuple[dict[str, t.Any], str]:
        ctas = CTAS.search(sql)
        refusal = None if ctas is None else self.refusals.get(ctas.group(2).removeprefix("0n_"))
        query_id = f"00000000-0000-4000-8000-{len(self.executions) + 1:012x}"
        if refusal is not None and refusal.recording == REFUSED_AT_START:
            self.executions[query_id] = Execution(sql, failed=True)
            refused = recorded_answer(refusal.recording, "StartQueryExecution", status=400)
            return refused, refusal.said(refused["body"], sql)
        started = recording("start-query-execution")
        self.executions[query_id] = (
            Execution(sql, failed=True, unseen=True)
            if self.unseen(sql)
            else self._run(sql, space)
            if refusal is None
            else Execution(sql, failed=True, refusal=refusal)
        )
        return started, json.dumps({**json.loads(started["body"]), "QueryExecutionId": query_id})

    def _execution(
        self, execution: Execution, request: dict[str, t.Any]
    ) -> tuple[dict[str, t.Any], str]:
        refusal = execution.refusal
        if execution.unseen:
            found = recording("athena-current-retida-execucao")
        elif refusal is not None:
            found = recorded_answer(refusal.recording, "GetQueryExecution", state="FAILED")
        elif execution.sql.startswith(DBT) and not execution.failed:
            # dbt-athena reads a `DDL` answer as plain text, with no header row to skip.
            kind = "DDL" if CTAS.search(execution.sql) else "DML"
            found = recorded_answer(
                "treat-first-build", "GetQueryExecution", state="SUCCEEDED", statement=kind
            )
        else:
            outcome = "failed" if execution.failed else "succeeded"
            found = recording(f"get-query-execution-{outcome}")
        body = json.loads(
            found["body"] if refusal is None else refusal.said(found["body"], execution.sql)
        )
        for name in ("QueryExecution", "QueryExecutionDetail"):
            if name in body:
                body[name].update(QueryExecutionId=request["QueryExecutionId"], Query=execution.sql)
                if self.says is not None and execution.failed and "Status" in body[name]:
                    body[name]["Status"]["StateChangeReason"] = self.says
                    body[name]["Status"].setdefault("AthenaError", {})["ErrorMessage"] = self.says
        return found, json.dumps(body)

    def _results(
        self, execution: Execution, request: dict[str, t.Any]
    ) -> tuple[dict[str, t.Any], str]:
        [row] = execution.rows
        if len(row) > 1:
            return self._test_results(row)
        [cell] = row
        if CTAS.search(execution.sql) is not None:
            written = recorded_answer("treat-first-build", "GetQueryResults")
            return written, json.dumps({**json.loads(written["body"]), "UpdateCount": cell})
        found = recording("get-query-results")
        body = json.loads(found["body"])
        shown = {} if cell is None else {"VarCharValue": str(cell)}
        body["ResultSet"]["Rows"][1] = {"Data": [shown]}
        return found, json.dumps(body)

    def _test_results(self, row: tuple[t.Any, ...]) -> tuple[dict[str, t.Any], str]:
        """dbt's count of a test's failing rows and its two verdicts, in the recorded envelope."""
        found = recorded_answer("treat-tests-held", "GetQueryResults")
        body = json.loads(found["body"])
        cells = [str(cell).lower() if isinstance(cell, bool) else str(cell) for cell in row]
        body["ResultSet"]["Rows"][1] = {"Data": [{"VarCharValue": cell} for cell in cells]}
        body["ResultSet"]["ResultRows"][1] = {"Data": cells}
        return found, json.dumps(body)

    def _run(self, sql: str, space: str = "") -> Execution:
        if self.refuse(sql):
            return Execution(sql, failed=True)
        sized = SNAPSHOTS.match(sql)
        if sized is not None:
            return Execution(sql, failed=False, rows=[(self._size(*sized.groups()),)])
        drop = DROP.match(sql)
        if drop is not None:
            if self.catalog.table_exists((space, drop.group(1))):
                self.catalog.drop_table((space, drop.group(1)))
            return Execution(sql, failed=False)
        if self.keep_raw and sql.startswith('DELETE FROM "raw"'):
            return Execution(sql, failed=False)
        connection = duckdb.connect()
        for (space,) in self.catalog.list_namespaces():
            connection.execute(f'CREATE SCHEMA "{space}"')
            for _, name in self.catalog.list_tables(space):
                table = self.catalog.load_table((space, name))
                connection.register("loaded", table.scan().to_arrow())
                connection.execute(f'CREATE TABLE "{space}"."{name}" AS SELECT * FROM loaded')
                connection.unregister("loaded")
        statement = sql.split("\n", 1)[1] if sql.startswith(DBT) else sql
        ctas = CTAS.search(statement)
        # dbt names a model's relation with its catalog, which this DuckDB has not.
        statement = CATALOG.sub("", statement)
        try:
            if ctas is not None:
                return self._created(connection, sql, ctas)
            if _matched_twice(connection, statement):
                return Execution(sql, failed=True)
            result = connection.execute(statement)
            rows = result.fetchall() if statement.lstrip().upper().startswith("SELECT") else []
        except duckdb.Error:
            return Execution(sql, failed=True)
        changed = TARGET.match(sql)
        if changed is not None:
            space, name = changed.groups()
            table = self.catalog.load_table((space, name))
            after = connection.sql(f'SELECT * FROM "{space}"."{name}"').to_arrow_table()
            with table.transaction() as transaction:
                if table.current_snapshot() is not None:
                    transaction.delete(AlwaysTrue())
                if after.num_rows:
                    transaction.append(after.cast(pa.schema(table.schema().as_arrow())))
        return Execution(sql, failed=False, rows=rows)

    def _size(self, space: str, name: str) -> str | None:
        newest = self.catalog.load_table((space, name)).current_snapshot()
        if newest is None or self.unsized:
            return None
        return t.cast("str | None", newest.summary["total-files-size"]) if newest.summary else None

    def _created(
        self, connection: duckdb.DuckDBPyConnection, sql: str, ctas: re.Match[str]
    ) -> Execution:
        space, name, select = ctas.groups()
        written = connection.sql(CATALOG.sub("", select)).to_arrow_table()
        self.catalog.create_table((space, name), schema=written.schema).append(written)
        return Execution(sql, failed=False, rows=[(written.num_rows,)])
