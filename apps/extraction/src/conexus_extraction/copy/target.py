from __future__ import annotations

import base64
import contextlib
import copy
import functools
import itertools
import json
import os
import threading
import typing as t
from collections.abc import Iterator, Mapping, Sequence
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Context, Decimal
from pathlib import Path
from types import FrameType

import boto3
import pyarrow as pa
from pyiceberg.catalog import Catalog, load_catalog
from pyiceberg.io.pyarrow import pyarrow_to_schema
from pyiceberg.schema import Schema
from pyiceberg.table import Table
from pyiceberg.table.name_mapping import create_mapping_from_schema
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
from singer_sdk import BatchSink, Target
from singer_sdk import typing as th

from conexus_extraction.contract import ChangedColumn, ColumnKind
from conexus_extraction.lake.layers import CURRENT, RAW

# Each row says which round brought it and its place among that task's rows (0079, L2 and L5).
ROUND = "_conexus_rodada"
ARRIVAL = "_conexus_ordem"
# `raw` holds one record per round not yet applied: its complete generation, its reread months, the
# system's counts around a whole pass and the rows the round read.
ROUND_PREFIX = "conexus.rodada."

DECIMAL = pa.decimal128(38, 9)
ROUNDING = Context(prec=2 * 38, rounding=ROUND_HALF_UP)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class RunClosed(Exception):
    pass


def _decimal_type(prop: Mapping[str, t.Any]) -> pa.DataType:
    # The places sit in the property for `tap-conexus`, and in `x-sql-datatype-properties` for the
    # Singer SDK's SQL taps, the one place its catalog keeps them (`singerlib/schema.py:24-52`).
    places = prop.get("x-sql-datatype-properties") or prop
    precision, scale = places.get("precision"), places.get("scale")
    if precision is None or scale is None:
        return DECIMAL
    return pa.decimal128(precision, scale)


def _arrow_type(prop: Mapping[str, t.Any]) -> pa.DataType:
    types = set(prop.get("type", []))
    fmt = prop.get("format")
    if types & {"object", "array"}:
        return pa.string()
    if "integer" in types:
        return pa.int64()
    if "boolean" in types:
        return pa.bool_()
    if fmt == "x-singer.decimal" or "number" in types:
        return _decimal_type(prop)
    if prop.get("contentEncoding") == "base64":
        return pa.binary()
    if fmt == "date":
        return pa.date32()
    if fmt == "date-time":
        return pa.timestamp("us")
    return pa.string()


def column_type(kind: pa.DataType) -> str:
    """A lake column's type as the Hub's `TableColumnType` names it."""
    if pa.types.is_decimal(kind) or pa.types.is_floating(kind):
        return "numeric"
    if pa.types.is_integer(kind):
        return "bigint"
    if pa.types.is_boolean(kind):
        return "boolean"
    if pa.types.is_date(kind):
        return "date"
    if pa.types.is_timestamp(kind):
        return "timestamp"
    return "binary" if pa.types.is_binary(kind) else "text"


def arrow_schema(schema: Mapping[str, t.Any]) -> pa.Schema:
    return pa.schema(
        [
            *(
                pa.field(name, _arrow_type(prop), nullable=True)
                for name, prop in schema["properties"].items()
            ),
            *(pa.field(name, pa.int64(), nullable=True) for name in (ROUND, ARRIVAL)),
        ]
    )


def _cell(kind: pa.DataType, value: t.Any) -> tuple[t.Any, bool]:
    """The value as Arrow takes it, and whether rounding it to the default scale changed it."""
    if value is None:
        return None, False
    if pa.types.is_decimal(kind):
        number = Decimal(value) if isinstance(value, str) else value
        if kind != DECIMAL or not isinstance(number, Decimal):
            return number, False
        fitted = number.quantize(Decimal(1).scaleb(-DECIMAL.scale), context=ROUNDING)
        return fitted, fitted != number
    if pa.types.is_binary(kind):
        return base64.b64decode(value), False
    if pa.types.is_string(kind) and not isinstance(value, str):
        return json.dumps(value, default=str, ensure_ascii=False), False
    return value, False


Change = t.Literal["SAME", "WIDEN", "KEEP", "CHANGED"]


def change_of(lake: IcebergType, incoming: IcebergType) -> Change:
    """What a column of the lake does with the source's type: the same; a decimal with more digits
    and the same places, which Iceberg widens in place; one with fewer, which the wider type holds,
    as Fivetran keeps a narrowing; anything else, a change of places included, is a new column."""
    if lake == incoming:
        return "SAME"
    match lake, incoming:
        case DecimalType(), DecimalType() if lake.scale == incoming.scale:
            return "WIDEN" if incoming.precision > lake.precision else "KEEP"
    return "CHANGED"


_KINDS: dict[type[IcebergType], t.Any] = {
    LongType: "bigint",
    StringType: "text",
    DateType: "date",
    TimestampType: "timestamp",
    BooleanType: "boolean",
    BinaryType: "binary",
}


def kind_of(type_: IcebergType) -> ColumnKind:
    if not isinstance(type_, DecimalType):
        return {"type": _KINDS[type(type_)], "decimal": None}
    if (type_.precision, type_.scale) == (DECIMAL.precision, DECIMAL.scale):
        return {"type": "numeric", "decimal": None}
    return {"type": "numeric", "decimal": {"precision": type_.precision, "scale": type_.scale}}


class Replaced(t.NamedTuple):
    name: str
    before: IcebergType
    after: IcebergType

    def column(self) -> ChangedColumn:
        return {"name": self.name, "from": kind_of(self.before), "to": kind_of(self.after)}


def changed_columns(lake: Table, incoming: Schema | pa.Schema) -> list[Replaced]:
    """The columns of both, in the incoming order, whose type the lake cannot take in place. An
    Arrow schema is read as the lake would hold it: pyiceberg's public conversion, with the lake's
    names and format version (as `union_by_name` converts it)."""
    schema = lake.schema()
    held = {field.name: field.field_type for field in schema.fields}
    if isinstance(incoming, pa.Schema):
        shared = pa.schema([field for field in incoming if field.name in held])
        mapping = create_mapping_from_schema(schema)
        incoming = pyarrow_to_schema(shared, mapping, format_version=lake.format_version)
    return [
        Replaced(field.name, held[field.name], field.field_type)
        for field in incoming.fields
        if field.name in held and change_of(held[field.name], field.field_type) == "CHANGED"
    ]


def replace_columns(table: Table, columns: t.Sequence[Replaced]) -> None:
    """Each column deleted and added again with its new type, same name and a new id, in one commit:
    Airbyte's truncate refresh into Iceberg (`IcebergTableSynchronizer.kt:147-163`). Old rows read
    null in it until they are written again."""
    with table.update_schema() as update:
        for column in columns:
            update.delete_column(column.name)
            update.add_column(column.name, column.after)


class Batch(t.NamedTuple):
    table: pa.Table
    rounded: int


def arrow_table(schema: pa.Schema, records: Sequence[Mapping[str, t.Any]]) -> Batch:
    columns: dict[str, pa.Array] = {}
    rounded = 0
    for field in schema:
        cells = [_cell(field.type, record.get(field.name)) for record in records]
        rounded += sum(changed for _, changed in cells)
        columns[field.name] = pa.array([cell for cell, _ in cells], type=field.type)
    return Batch(pa.Table.from_pydict(columns, schema=schema), rounded)


class LakeSink(BatchSink):
    def __init__(
        self,
        target: TargetConexus,
        stream_name: str,
        schema: dict[str, t.Any],
        key_properties: Sequence[str] | None,
    ) -> None:
        self.lake = target
        # A column whose type changed, outside a whole read of the table: its rows are dropped.
        self._refused = False
        super().__init__(target, stream_name, schema, key_properties)

    def setup(self) -> None:
        super().setup()
        # The source starts the table here, so its time counts from before the first row.
        self.lake.count(self.stream_name)
        self._arrow = arrow_schema(self.schema)
        self.lake.described(self.stream_name, self._arrow)
        properties = self.lake.properties_of(self.stream_name)
        with self.lake.writing(self.stream_name):
            self.lake.confirm_run()
            catalog = self.lake.catalog
            for namespace in (CURRENT, RAW):
                catalog.create_table_if_not_exists(
                    (namespace, self.stream_name),
                    schema=self._arrow,
                    properties=properties,
                )
            raw = catalog.load_table((RAW, self.stream_name))
            replaced = changed_columns(raw, self._arrow)
            self._refused = bool(replaced) and not self.lake.reads_whole(self.stream_name)
            if self._refused:
                # Nothing is written: the round names the first column and the others go on.
                self.lake.refuse(self.stream_name, replaced[0].column())
            else:
                if replaced:
                    replace_columns(raw, replaced)
                with raw.update_schema() as update:
                    update.union_by_name(self._arrow)
        self._raw = raw
        # Before any row, and with none: the update reads the round from this record.
        if not self._refused and self._round not in raw.properties:
            self.mark()

    @property
    def _round(self) -> str:
        return f"{ROUND_PREFIX}{self.lake.config['order']}"

    def get_validator(self) -> None:
        # Arrow refuses at the write a value that does not fit its column.
        return None

    def _parse_timestamps_in_record(self, *args: t.Any, **kwargs: t.Any) -> None:
        # The SDK reads a date as the row arrives, ahead of the write that names a table's failure.
        with self.lake.writing(self.stream_name):
            super()._parse_timestamps_in_record(*args, **kwargs)

    def process_record(self, record: dict[str, t.Any], context: dict[str, t.Any]) -> None:
        if self._refused:
            return
        record[ROUND] = self.lake.config["order"]
        record[ARRIVAL] = next(self.lake.arrivals)
        super().process_record(record, context)
        self.lake.count(self.stream_name, read=1)

    def process_batch(self, context: dict[str, t.Any]) -> None:
        records = context.get("records", [])
        if not records:
            return
        with self.lake.writing(self.stream_name):
            batch = arrow_table(self._arrow, records)
            self.lake.confirm_run()
            self._raw.append(batch.table)
        self.lake.count(self.stream_name, written=len(records), rounded=batch.rounded)

    def activate_version(self, new_version: int) -> None:
        if self._refused:
            return
        # The SDK calls this without draining the sink (target_base.py:448).
        self.lake.drain_one(self)
        self.mark(complete=new_version)

    def mark(self, **said: t.Any) -> None:
        if self._refused:
            return
        with (
            self.lake.writing(self.stream_name),
            self._raw.transaction() as transaction,
        ):
            held = self._raw.properties.get(self._round)
            record = {"complete": None, "reread": None} if held is None else json.loads(held)
            read = self.lake.read_of(self.stream_name)
            transaction.set_properties({self._round: json.dumps({**record, **said, "read": read})})


class TargetConexus(Target):
    name = "target-conexus"
    default_sink_class = LakeSink
    config_jsonschema = th.PropertiesList(
        # Text, not an object: Meltano drops an object's dotted keys, such as rest.sigv4-enabled.
        th.Property("catalog", th.StringType, required=True),
        th.Property(
            "tables",
            th.ObjectType(
                additional_properties=th.ObjectType(
                    th.Property("origin", th.StringType, required=True),
                    th.Property("label", th.StringType, required=True),
                    th.Property("meanings", th.ObjectType(additional_properties=th.StringType)),
                    # The round reads the table from its start, so a changed column is replaced.
                    th.Property("whole", th.BooleanType, default=False),
                )
            ),
            required=True,
        ),
        th.Property("run_parameter", th.StringType, required=True),
        th.Property("order", th.IntegerType, required=True),
        th.Property("region", th.StringType, required=True),
        th.Property("report_path", th.StringType, required=True),
        # Each write leaves a snapshot that slows the table's next writes. A page is about 1 MiB,
        # so the pages held bound the memory.
        th.Property("pages_per_write", th.IntegerType, default=32),
    ).to_dict()

    def __init__(self, *args: t.Any, **kwargs: t.Any) -> None:
        super().__init__(*args, **kwargs)
        self.arrivals = itertools.count()
        self._pages = 0
        self._ssm = boto3.client("ssm", region_name=self.config["region"])
        self._lock = threading.Lock()
        self._report: dict[str, t.Any] = {
            "tables": {},
            "closed": False,
            "failed": None,
            "changed": {},
            "ended": [],
            "times": {},
            "columns": {},
        }

    def _process_state_message(self, message_dict: dict[str, t.Any]) -> None:
        super()._process_state_message(message_dict)
        self._pages += 1
        bookmarks = message_dict["value"].get("bookmarks", {})
        ended = [name for name, held in bookmarks.items() if self._pass_just_ended(name, held)]
        if not ended and self._pages < self.config["pages_per_write"]:
            # The task's beat reads the rows read from this file.
            self.report()
            return
        # Without this the SDK hands a state on at the input's end or past 5 minutes, and a stopped
        # round loses the point of the rows it wrote.
        self._drain_sinks()
        for stream in ended:
            held = bookmarks[stream]
            said = {name: held[name] for name in ("reread", "source") if name in held}
            if said:
                t.cast("LakeSink", self.get_sink(stream)).mark(**said)
            self.ended(stream)
        # The state goes on only now: a point handed on ahead of the round's record would lose the
        # months it reread, which the updater replaces by that record.
        if self._latest_state:
            self._write_state_message(copy.deepcopy(self._latest_state))
        self._reset_max_record_age()

    def _drain_sinks(self) -> None:
        # The SDK's drain_all (target_base.py:479-490 in singer-sdk 0.54.9), which is final, without
        # writing the state.
        self._drain_all(self._sinks_to_clear, 1)
        self._sinks_to_clear = []
        self._drain_all(self._sinks_active.values(), self.max_parallelism)

    def _reset_max_record_age(self) -> None:
        # Every drain of all sinks ends here, the SDK's own past 5 minutes included.
        super()._reset_max_record_age()
        self._pages = 0

    def _handle_termination(self, signum: int, frame: FrameType | None) -> None:
        # The SDK drains here, over a write the signal interrupted: it finds that batch already
        # taken and hands its state on with the rows in no table.
        super(Target, self)._handle_termination(signum, frame)

    def _pass_just_ended(self, stream: str, bookmark: Mapping[str, t.Any]) -> bool:
        unmarked = stream not in self._report["ended"]
        return "pass" not in bookmark and unmarked and self.sink_exists(stream)

    @functools.cached_property
    def catalog(self) -> Catalog:
        return load_catalog("lake", **json.loads(self.config["catalog"]))

    @contextlib.contextmanager
    def writing(self, stream: str) -> Iterator[None]:
        try:
            yield
        except RunClosed:
            self.report(closed=True)
            raise
        except Exception as error:
            self.report(failed={"table": stream, "cause": type(error).__name__})
            raise

    def properties_of(self, stream: str) -> dict[str, str]:
        table = self.config["tables"][stream]
        meanings = table.get("meanings") or {}
        return {
            "conexus.origem": table["origin"],
            "conexus.rotulo": table["label"],
            **{f"conexus.significado.{column.lower()}": m for column, m in meanings.items()},
        }

    def described(self, stream: str, schema: pa.Schema) -> None:
        """The source's columns: a name starting with `_` is the engine's (T.41)."""
        columns = [
            {"name": field.name, "type": column_type(field.type)}
            for field in schema
            if not field.name.startswith("_")
        ]
        with self._lock:
            self._report["columns"][stream] = columns

    def reads_whole(self, stream: str) -> bool:
        return bool(self.config["tables"][stream].get("whole"))

    def refuse(self, stream: str, column: ChangedColumn) -> None:
        with self._lock:
            self._report["changed"][stream] = column
            self._write_report()

    def confirm_run(self) -> None:
        try:
            self._ssm.get_parameter(Name=self.config["run_parameter"])
        except self._ssm.exceptions.ParameterNotFound as gone:
            raise RunClosed from gone

    def count(self, stream: str, *, read: int = 0, written: int = 0, rounded: int = 0) -> None:
        with self._lock:
            first = stream not in self._report["tables"]
            if first:
                self._report["times"][stream] = {"startedAt": _now(), "endedAt": None}
            counts = self._report["tables"].setdefault(
                stream, {"read": 0, "written": 0, "rounded": 0}
            )
            counts["read"] += read
            counts["written"] += written
            counts["rounded"] += rounded
            if first or written:
                self._write_report()

    def read_of(self, stream: str) -> int:
        with self._lock:
            return t.cast("int", self._report["tables"][stream]["read"])

    def ended(self, stream: str) -> None:
        with self._lock:
            self._report["ended"].append(stream)
            self._report["times"][stream]["endedAt"] = _now()
            self._write_report()

    def report(self, **fields: t.Any) -> None:
        with self._lock:
            self._report.update(fields)
            self._write_report()

    def _write_report(self) -> None:
        # The task's beat reads this file while it is written.
        path = Path(self.config["report_path"])
        whole = path.with_suffix(".tmp")
        whole.write_text(json.dumps(self._report))
        os.replace(whole, path)
