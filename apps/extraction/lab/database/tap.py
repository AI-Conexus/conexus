"""The draft of the thin database tap (U1 of #2277): the Singer SDK's `SQLTap` over SQLAlchemy's
`postgresql+psycopg` dialect, with the two changes the card names, each behind a setting so the
laboratory can compare it with the SDK's own behaviour."""

from __future__ import annotations

import functools
import typing as t

import sqlalchemy as sa
from singer_sdk import typing as th
from singer_sdk.singerlib import SchemaMessage
from singer_sdk.sql import SQLConnector, SQLStream, SQLTap
from singer_sdk.sql.connector import SQLToJSONSchema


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


class Stream(SQLStream):
    connector_class = Connector

    def __init__(self, *args: t.Any, **kwargs: t.Any) -> None:
        super().__init__(*args, **kwargs)
        # Lowered only to keep the recordings small; the proofs run the SDK's 10,000.
        self.STATE_MSG_FREQUENCY = self.config.get("state_every", self.STATE_MSG_FREQUENCY)
        if self.config.get("version_ms"):
            # The SDK's version is this over 1000 (`streams/core.py:1344`): seconds become ms.
            self._initialized_at *= 1000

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
        th.Property("state_every", th.IntegerType),
        th.Property("emit_activate_version_messages", th.BooleanType, default=True),
    ).to_dict()


if __name__ == "__main__":
    DatabaseTap.cli()
