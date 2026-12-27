"""The apps' published data (0079): each table of the round's plan, from the tip of `bronze`, into
the app's `dados_<projectId>` of the company's database, one transaction per table."""

from __future__ import annotations

import io
import time
import typing as t
from collections.abc import Callable, Iterator, Mapping, Sequence
from datetime import UTC, datetime

import psycopg
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv
from psycopg import sql
from pyiceberg.catalog import Catalog
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import AlwaysTrue, BooleanExpression, GreaterThanOrEqual, Reference
from pyiceberg.expressions.literals import literal
from pyiceberg.io.pyarrow import ArrowScan
from pyiceberg.table import DataScan
from pyiceberg.types import (
    BinaryType,
    BooleanType,
    DateType,
    DecimalType,
    IcebergType,
    LongType,
    StringType,
    TimestampType,
)

from conexus_extraction.contract import Failed, Interrupted, PublishPlan, PublishTable
from conexus_extraction.lake.layers import CURRENT

Log = Callable[..., None]

# N5: the swap waits this long for its lock, then gives the readers the table back and tries again.
LOCK_TIMEOUT = "50ms"
SWAP_ATTEMPTS = 20
SWAP_PAUSE_SECONDS = 0.5
CONNECT_SECONDS = 30


class Shape(t.NamedTuple):
    """A table as PostgreSQL types it: each column and its `format_type`, and the key."""

    columns: tuple[tuple[str, str], ...]
    key: tuple[str, ...]


class Gave(Exception):
    """A table that is not published this round, the reason named for the log."""

    def __init__(self, reason: str, sqlstate: str | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.sqlstate = sqlstate


def _type(field: IcebergType) -> str:
    """The lake's types as the target writes them (`target.py`); another is not guessed."""
    match field:
        case LongType():
            return "bigint"
        case BooleanType():
            return "boolean"
        case DecimalType(precision=precision, scale=scale):
            return f"numeric({precision},{scale})"
        case BinaryType():
            return "bytea"
        case DateType():
            return "date"
        case TimestampType():
            return "timestamp without time zone"
        case StringType():
            return "text"
    raise Gave("TYPE_UNMAPPED")


def _wanted(table: PublishTable, key: Sequence[str], types: Mapping[str, IcebergType]) -> Shape:
    names = list(dict.fromkeys([*key, *table["columns"]]))
    if any(name not in types for name in names):
        raise Gave("COLUMN_NOT_IN_LAKE")
    return Shape(tuple((name, _type(types[name])) for name in names), tuple(key))


def _held(cursor: psycopg.Cursor[t.Any], schema: str, table: str) -> Shape | None:
    relation = sql.Identifier(schema, table).as_string(cursor)
    found = cursor.execute(
        "SELECT a.attname, format_type(a.atttypid, a.atttypmod) FROM pg_attribute a"
        " WHERE a.attrelid = to_regclass(%s) AND a.attnum > 0 AND NOT a.attisdropped"
        " ORDER BY a.attnum",
        (relation,),
    ).fetchall()
    if not found:
        return None
    key = cursor.execute(
        "SELECT a.attname FROM pg_index i CROSS JOIN unnest(i.indkey) WITH ORDINALITY k(n, o)"
        " JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.n"
        " WHERE i.indrelid = to_regclass(%s) AND i.indisprimary ORDER BY k.o",
        (relation,),
    ).fetchall()
    return Shape(tuple((name, kind) for name, kind in found), tuple(name for (name,) in key))


def _create(schema: str, table: str, shape: Shape) -> sql.Composed:
    columns = sql.SQL(", ").join(
        sql.SQL("{} {}").format(sql.Identifier(name), sql.SQL(kind)) for name, kind in shape.columns
    )
    key = sql.SQL(", ").join(sql.Identifier(name) for name in shape.key)
    return sql.SQL("CREATE TABLE {} ({}, CONSTRAINT {} PRIMARY KEY ({}))").format(
        sql.Identifier(schema, table), columns, sql.Identifier(f"{table}_pkey"), key
    )


def _since(table: PublishTable, types: Mapping[str, IcebergType]) -> BooleanExpression:
    since = table["since"]
    if since is None:
        return AlwaysTrue()
    column, day = since["column"], since["from"]
    match types.get(column):
        case TimestampType():
            return GreaterThanOrEqual(term=Reference(column), value=literal(f"{day}T00:00:00"))
        case DateType():
            return GreaterThanOrEqual(term=Reference(column), value=literal(day))
    raise Gave("WINDOW_COLUMN_UNTYPED")


def _read(scan: DataScan) -> Iterator[pa.RecordBatch]:
    """The window one data file at a time. pyiceberg 0.12's `to_arrow_batch_reader` submits every
    file to its executor at once and holds each whole (`io/pyarrow.py:1856`), so its peak is the
    window. This is the loop its own `count` runs: `ArrowScan` given one task at a time
    (`table/__init__.py:2519`)."""
    reader = ArrowScan(
        scan.table_metadata, scan.io, scan.projection(), scan.row_filter, scan.case_sensitive
    )
    for task in scan.plan_files():
        yield from reader.to_record_batches([task])


def _clean(batch: pa.RecordBatch) -> tuple[pa.RecordBatch, int]:
    """N7, Conexus's rule for every published text, of any connector: the NUL, which PostgreSQL's
    text refuses (22021), leaves the value and the rest stays, as Airbyte's Postgres destination
    strips it (`PostgresValueCoercer.kt`, `stripNullCharacters`) and Mastra's Postgres store does
    (`toPgText`). Unlike Airbyte, each changed value is counted. The lake keeps the true value."""
    columns: list[pa.Array] = []
    stripped = 0
    for column in batch.columns:
        if pa.types.is_string(column.type) or pa.types.is_large_string(column.type):
            stripped += pc.sum(pc.match_substring(column, "\x00")).as_py() or 0
            column = pc.replace_substring(column, "\x00", "")
        if pa.types.is_binary(column.type) or pa.types.is_large_binary(column.type):
            # COPY's text form of `bytea` is its hex escape.
            hexed = [None if value is None else "\\x" + value.hex() for value in column.to_pylist()]
            column = pa.array(hexed, pa.string())
        columns.append(column)
    return pa.RecordBatch.from_arrays(columns, names=batch.schema.names), stripped


def _copied(
    cursor: psycopg.Cursor[t.Any],
    into: sql.Composable,
    names: Sequence[str],
    batches: Iterator[pa.RecordBatch],
) -> tuple[int, int]:
    """The window, batch by batch, into `into` by `COPY`: never the whole window in memory."""
    statement = sql.SQL("COPY {} ({}) FROM STDIN (FORMAT csv)").format(
        into, sql.SQL(", ").join(sql.Identifier(name) for name in names)
    )
    rows = stripped = 0
    with cursor.copy(statement) as copy:
        for batch in batches:
            # COPY's CSV is positional, and the scan keeps the lake's order of the columns.
            clean, changed = _clean(batch.select(names))
            out = io.BytesIO()
            pacsv.write_csv(clean, out, pacsv.WriteOptions(include_header=False))
            copy.write(out.getvalue())
            rows, stripped = rows + batch.num_rows, stripped + changed
    return rows, stripped


def _merged(cursor: psycopg.Cursor[t.Any], target: sql.Identifier, shape: Shape) -> dict[str, int]:
    """N2: the app's table becomes the window, and a row that did not change is not written."""
    names = [name for name, _ in shape.columns]
    rest = [name for name in names if name not in shape.key]
    on = sql.SQL(" AND ").join(
        sql.SQL("d.{0} = s.{0}").format(sql.Identifier(name)) for name in shape.key
    )
    changed: sql.Composable = sql.SQL("")
    if rest:
        mine = sql.SQL(", ").join(sql.SQL("d.{}").format(sql.Identifier(name)) for name in rest)
        theirs = sql.SQL(", ").join(sql.SQL("s.{}").format(sql.Identifier(name)) for name in rest)
        sets = sql.SQL(", ").join(
            sql.SQL("{0} = s.{0}").format(sql.Identifier(name)) for name in rest
        )
        changed = sql.SQL(
            " WHEN MATCHED AND ROW({}) IS DISTINCT FROM ROW({}) THEN UPDATE SET {}"
        ).format(mine, theirs, sets)
    columns = sql.SQL(", ").join(sql.Identifier(name) for name in names)
    values = sql.SQL(", ").join(sql.SQL("s.{}").format(sql.Identifier(name)) for name in names)
    statement = sql.SQL(
        "WITH m AS (MERGE INTO {target} d USING src s ON ({on}){changed}"
        " WHEN NOT MATCHED THEN INSERT ({columns}) VALUES ({values})"
        " WHEN NOT MATCHED BY SOURCE THEN DELETE RETURNING merge_action() AS action)"
        " SELECT action, count(*) FROM m GROUP BY action"
    ).format(target=target, on=on, changed=changed, columns=columns, values=values)
    return {action: count for action, count in cursor.execute(statement).fetchall()}


def _aged(cursor: psycopg.Cursor[t.Any], target: sql.Identifier, at: datetime) -> None:
    """When the data is from: the round that read it, in the same transaction as the data."""
    stamp = at.astimezone(UTC).isoformat(timespec="seconds")
    cursor.execute(sql.SQL("COMMENT ON TABLE {} IS {}").format(target, sql.Literal(stamp)))


class Publisher:
    """One connection as the company's publisher, for every table of the round's plan."""

    def __init__(
        self,
        connection: psycopg.Connection[t.Any],
        catalog: Catalog,
        at: datetime,
        log: Log,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._connection = connection
        self._catalog = catalog
        self._at = at
        self._log = log
        self._sleep = sleep

    def table(self, table: PublishTable, key: Sequence[str]) -> None:
        """The table is the unit that fails, whatever fails under it, as `Updater.update` does."""
        try:
            self._table(table, key)
        except Gave:
            raise
        except psycopg.Error as error:
            raise Gave(type(error).__name__, error.sqlstate) from error
        except Exception as error:
            raise Gave(type(error).__name__) from error

    def _table(self, table: PublishTable, key: Sequence[str]) -> None:
        try:
            lake = self._catalog.load_table((CURRENT, table["lake"]))
        except NoSuchTableError:
            raise Gave("LAKE_TABLE_MISSING") from None
        types = {field.name: field.field_type for field in lake.schema().fields}
        wanted = _wanted(table, key, types)
        names = [name for name, _ in wanted.columns]
        scan = lake.scan(row_filter=_since(table, types), selected_fields=tuple(names))
        schema, alias, shadow = table["schema"], table["table"], table["shadow"]
        target = sql.Identifier(schema, alias)
        with self._connection.cursor() as cursor:
            # N4: a shadow a fallen task left goes before anything else.
            cursor.execute(
                sql.SQL("DROP TABLE IF EXISTS {}").format(sql.Identifier(schema, shadow))
            )
            held = _held(cursor, schema, alias)
        if held is not None and held.key != wanted.key:
            raise Gave("KEY_CHANGED")
        batches = _read(scan)
        if held is None:
            counts = self._first(schema, alias, wanted, names, batches)
        elif dict(held.columns) == dict(wanted.columns):
            counts = self._merge(target, wanted, names, batches)
        else:
            counts = self._swap(table, wanted, names, batches)
        self._log("PUBLISHED", table=table["lake"], schema=schema, **counts)

    def _first(
        self,
        schema: str,
        alias: str,
        shape: Shape,
        names: Sequence[str],
        batches: Iterator[pa.RecordBatch],
    ) -> dict[str, int]:
        """The first publication: the table is born with the lake's types and key, filled whole."""
        target = sql.Identifier(schema, alias)
        with self._connection.transaction(), self._connection.cursor() as cursor:
            cursor.execute(_create(schema, alias, shape))
            rows, stripped = _copied(cursor, target, names, batches)
            _aged(cursor, target, self._at)
        return {"inserted": rows, "updated": 0, "deleted": 0, "stripped": stripped}

    def _merge(
        self,
        target: sql.Identifier,
        shape: Shape,
        names: Sequence[str],
        batches: Iterator[pa.RecordBatch],
    ) -> dict[str, int]:
        with self._connection.transaction(), self._connection.cursor() as cursor:
            cursor.execute(sql.SQL("CREATE TEMP TABLE src (LIKE {}) ON COMMIT DROP").format(target))
            _, stripped = _copied(cursor, sql.Identifier("src"), names, batches)
            actions = _merged(cursor, target, shape)
            _aged(cursor, target, self._at)
        return {
            "inserted": actions.get("INSERT", 0),
            "updated": actions.get("UPDATE", 0),
            "deleted": actions.get("DELETE", 0),
            "stripped": stripped,
        }

    def _swap(
        self,
        table: PublishTable,
        shape: Shape,
        names: Sequence[str],
        batches: Iterator[pa.RecordBatch],
    ) -> dict[str, int]:
        """N4: a new shape loads its shadow and commits, then the swap takes the lock briefly."""
        schema, alias, shadow = table["schema"], table["table"], table["shadow"]
        loaded = sql.Identifier(schema, shadow)
        with self._connection.transaction(), self._connection.cursor() as cursor:
            cursor.execute(_create(schema, shadow, shape))
            rows, stripped = _copied(cursor, loaded, names, batches)
            _aged(cursor, loaded, self._at)
        for attempt in range(1, SWAP_ATTEMPTS + 1):
            try:
                with self._connection.transaction(), self._connection.cursor() as cursor:
                    cursor.execute(
                        sql.SQL("SET LOCAL lock_timeout = {}").format(sql.Literal(LOCK_TIMEOUT))
                    )
                    cursor.execute(sql.SQL("DROP TABLE {}").format(sql.Identifier(schema, alias)))
                    cursor.execute(
                        sql.SQL("ALTER TABLE {} RENAME TO {}").format(loaded, sql.Identifier(alias))
                    )
                    cursor.execute(
                        sql.SQL("ALTER INDEX {} RENAME TO {}").format(
                            sql.Identifier(schema, f"{shadow}_pkey"),
                            sql.Identifier(f"{alias}_pkey"),
                        )
                    )
                return {
                    "inserted": rows,
                    "updated": 0,
                    "deleted": 0,
                    "stripped": stripped,
                    "swaps": attempt,
                }
            except psycopg.errors.LockNotAvailable:
                self._sleep(SWAP_PAUSE_SECONDS)
        raise Gave("SWAP_GAVE_UP", "55P03")


def publish(
    database: str,
    plan: PublishPlan,
    catalog: Catalog,
    keys: Mapping[str, Sequence[str]],
    at: datetime,
    log: Log,
    stopped: Callable[[], bool] = lambda: False,
    sleep: Callable[[float], None] = time.sleep,
) -> Failed | Interrupted | None:
    """Every table of the plan is tried, each in its own transactions, until a stop is asked; the
    first failure is the round's, naming its lake table, and the lake stays as the update left
    it."""
    first: Failed | None = None

    def failed(table: PublishTable, reason: str, sqlstate: str | None) -> None:
        nonlocal first
        log(
            "PUBLISH_FAILED",
            table=table["lake"],
            schema=table["schema"],
            reason=reason,
            sqlstate=sqlstate,
        )
        first = first or {
            "kind": "ERROR",
            "code": "COPY_PUBLISH_FAILED",
            "table": table["lake"],
            "system": None,
        }

    try:
        connection = psycopg.connect(database, autocommit=True, connect_timeout=CONNECT_SECONDS)
    except psycopg.Error as error:
        failed(plan["tables"][0], "CONNECT", error.sqlstate)
        return first
    with connection:
        publisher = Publisher(connection, catalog, at, log, sleep)
        for table in plan["tables"]:
            if stopped():
                return {"kind": "INTERRUPTED"}
            key = keys.get(table["lake"])
            if key is None:
                failed(table, "KEY_UNKNOWN", None)
                continue
            try:
                publisher.table(table, key)
            except Gave as gave:
                failed(table, gave.reason, gave.sqlstate)
    return first
