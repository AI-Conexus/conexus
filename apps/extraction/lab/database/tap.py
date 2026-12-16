"""The draft of the thin database tap (U1 of #2277): the Singer SDK's `SQLTap` over SQLAlchemy's
`postgresql+psycopg` dialect, with its changes each behind a setting so the laboratory can compare
it with the SDK's own behaviour."""

from __future__ import annotations

import functools
import time
import typing as t

import sqlalchemy as sa
from singer_sdk import typing as th
from singer_sdk.io_base import SingerWriter
from singer_sdk.singerlib import ActivateVersionMessage, Message, RecordMessage, SchemaMessage
from singer_sdk.sql import SQLConnector, SQLStream, SQLTap
from singer_sdk.sql.connector import SQLToJSONSchema

if t.TYPE_CHECKING:
    from singer_sdk.helpers.types import Context


class Types(SQLToJSONSchema):
    def __init__(self, *, scale: bool, **kwargs: t.Any) -> None:
        super().__init__(**kwargs)
        self.scale = scale

    @classmethod
    def from_config(cls, config: dict[str, t.Any]) -> Types:
        return cls(
            scale=config.get("decimal_scale", False),
            use_singer_decimal=config.get("use_singer_decimal", False),
        )

    @functools.singledispatchmethod
    def to_jsonschema(self, column_type: sa.types.TypeEngine[t.Any]) -> dict[str, t.Any]:
        return super().to_jsonschema(column_type)

    @to_jsonschema.register
    def _numeric(self, column_type: sa.types.Numeric[t.Any]) -> dict[str, t.Any]:
        said = super().to_jsonschema(column_type)
        if not self.scale or column_type.precision is None or column_type.scale is None:
            return said
        # The catalog's `Schema` keeps only its standard keys (`singerlib/schema.py:24-52`).
        held = {"precision": column_type.precision, "scale": column_type.scale}
        return {**said, "x-sql-datatype-properties": held}


class Connector(SQLConnector):
    sql_to_jsonschema_converter = Types

    def get_sqlalchemy_url(self, config: dict[str, t.Any]) -> str:
        url = sa.URL.create(
            "postgresql+psycopg",
            username=config["user"],
            password=config["password"],
            host=config["host"],
            port=config["port"],
            database=config["database"],
            query={"sslmode": config["sslmode"], "connect_timeout": "5"},
        )
        return url.render_as_string(hide_password=False)

    def create_engine(self) -> sa.Engine:
        return sa.create_engine(
            self.sqlalchemy_url, execution_options={"postgresql_readonly": True}
        )


class Writer(SingerWriter):
    """The tap's message writer (the SDK's `message_writer_class`). The SDK sends
    `ACTIVATE_VERSION` before a stream's first RECORD, in seconds (`streams/core.py:1338-1345`);
    our target reads it as "the table was read whole" (`target.py:275-280`), as `tap-conexus`
    sends it, after the pass (`tap/src/pass.ts:254-255`). With `at_end` the writer holds it until
    the stream's `get_records` ends; with `ms` it gives the stream its own version in milliseconds,
    on the message and on every RECORD."""

    at_end = False
    ms = False

    def __init__(self) -> None:
        super().__init__()
        self.versions: dict[str, int] = {}
        self.held: dict[str, ActivateVersionMessage] = {}

    def write_message(self, message: Message) -> None:
        if isinstance(message, ActivateVersionMessage):
            if self.ms:
                message = ActivateVersionMessage(
                    stream=message.stream, version=time.time_ns() // 1_000_000
                )
            self.versions[message.stream] = message.version
            if self.at_end:
                self.held[message.stream] = message
                return
        elif isinstance(message, RecordMessage) and message.stream in self.versions:
            message.version = self.versions[message.stream]
        super().write_message(message)

    def release(self, stream: str) -> None:
        if held := self.held.pop(stream, None):
            super().write_message(held)


class Stream(SQLStream):
    connector_class = Connector

    def __init__(self, tap: DatabaseTap, *args: t.Any, **kwargs: t.Any) -> None:
        super().__init__(tap, *args, **kwargs)
        self.writer = t.cast("Writer", tap.message_writer)
        # Lowered only to keep the recordings small; the proofs run the SDK's 10,000.
        self.STATE_MSG_FREQUENCY = self.config.get("state_every", self.STATE_MSG_FREQUENCY)

    def get_records(self, context: Context | None) -> t.Iterable[dict[str, t.Any]]:
        yield from super().get_records(context)
        # Reached only once the last row was written: a tap that dies in the middle sends none.
        self.writer.release(self.name)

    def _generate_schema_messages(self) -> t.Generator[SchemaMessage]:
        # The message comes from the stream maps, which read the catalog's `Schema`: the scale is
        # lifted here, where the target reads it (`target.py:60-64`).
        for message in super()._generate_schema_messages():
            for prop in message.schema["properties"].values():
                prop.update(prop.get("x-sql-datatype-properties") or {})
            yield message


class DatabaseTap(SQLTap):
    name = "tap-conexus-banco-rascunho"
    default_stream_class = Stream
    message_writer_class = Writer
    exclude_schemas = ("information_schema", "pg_catalog")
    config_jsonschema = th.PropertiesList(
        th.Property("host", th.StringType, required=True),
        th.Property("port", th.IntegerType, required=True),
        th.Property("database", th.StringType, required=True),
        th.Property("user", th.StringType, required=True),
        th.Property("password", th.StringType, required=True, secret=True),
        th.Property("sslmode", th.StringType, default="require"),
        th.Property("decimal_scale", th.BooleanType, default=False),
        th.Property("version_ms", th.BooleanType, default=False),
        th.Property("version_at_end", th.BooleanType, default=False),
        th.Property("state_every", th.IntegerType),
        th.Property("emit_activate_version_messages", th.BooleanType, default=True),
    ).to_dict()

    def __init__(self, *args: t.Any, **kwargs: t.Any) -> None:
        super().__init__(*args, **kwargs)
        writer = t.cast("Writer", self.message_writer)
        writer.at_end = self.config.get("version_at_end", False)
        writer.ms = self.config.get("version_ms", False)


if __name__ == "__main__":
    DatabaseTap.cli()
