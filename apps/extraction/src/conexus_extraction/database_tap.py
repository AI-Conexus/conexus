"""The thin tap over a company's database (#2277, U2): the Singer SDK's `SQLTap` over SQLAlchemy's
`postgresql+psycopg`, which reads only where the task tells it (`reach.py`). It adds what the lake
needs: the scale of a decimal, a version in milliseconds, and the `ACTIVATE_VERSION` after the
table's last row, so that a read that stops removes nothing. A failure leaves only its code."""

from __future__ import annotations

import functools
import json
import sys
import time
import typing as t
from pathlib import Path

import psycopg
import sqlalchemy as sa
from singer_sdk import typing as th
from singer_sdk.io_base import SingerWriter
from singer_sdk.singerlib import ActivateVersionMessage, Message, RecordMessage
from singer_sdk.sql import SQLConnector, SQLStream, SQLTap
from singer_sdk.sql.connector import SQLToJSONSchema

if t.TYPE_CHECKING:
    from singer_sdk.helpers.types import Context

PASSWORD_REFUSED = ("password authentication failed", "autenticação do tipo senha falhou")
READABLE = (
    "SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
    "WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_table_privilege(c.oid, 'SELECT')"
)


_READING = "conexus_table"


class NothingReadable(Exception):
    pass


class Types(SQLToJSONSchema):
    @functools.singledispatchmethod
    def to_jsonschema(self, column_type: sa.types.TypeEngine[t.Any]) -> dict[str, t.Any]:
        return super().to_jsonschema(column_type)

    @to_jsonschema.register
    def _numeric(self, column_type: sa.types.Numeric[t.Any]) -> dict[str, t.Any]:
        said = super().to_jsonschema(column_type)
        if column_type.precision is None or column_type.scale is None:
            return said
        # The target reads the places here (`target.py`, `_decimal_type`).
        held = {"precision": column_type.precision, "scale": column_type.scale}
        return {**said, "x-sql-datatype-properties": held}


class Connector(SQLConnector):
    sql_to_jsonschema_converter = Types

    def get_sqlalchemy_url(self, config: dict[str, t.Any]) -> str:
        login = json.loads(Path(config["secret_path"]).read_text())
        url = sa.URL.create(
            config["dialect"],
            username=login["user"],
            password=login["password"],
            host=config["host"],
            port=config["port"],
            database=login["database"],
            query={
                "hostaddr": config["hostaddr"],
                "sslmode": config["sslmode"],
                "connect_timeout": "5",
                # The session lets go of a transaction a drop left open, in the company's database.
                "options": "-c idle_in_transaction_session_timeout=5min",
            },
        )
        return url.render_as_string(hide_password=False)

    def create_engine(self) -> sa.Engine:
        return sa.create_engine(
            self.sqlalchemy_url, execution_options={"postgresql_readonly": True}
        )

    def discover_catalog_entries(self, **asked: t.Any) -> list[dict[str, t.Any]]:
        entries = super().discover_catalog_entries(**asked)
        with self._connect() as db:
            readable = {(schema, table) for schema, table in db.execute(sa.text(READABLE))}
        found = [
            entry
            for entry in entries
            if (_whole_of(entry)["schema-name"], entry["table_name"]) in readable
        ]
        if not found:
            raise NothingReadable
        return found


def _whole_of(entry: dict[str, t.Any]) -> dict[str, t.Any]:
    """The metadata of the stream itself (breadcrumb empty), not of a column."""
    return t.cast(
        "dict[str, t.Any]",
        next(each["metadata"] for each in entry["metadata"] if each["breadcrumb"] == []),
    )


class Writer(SingerWriter):
    """The SDK sends `ACTIVATE_VERSION` before a stream's first RECORD, in seconds. Our target
    reads it as "the table was read whole", as `tap-conexus` sends it, after the last page: this
    holds it until the stream's `get_records` ends, and gives the stream a version in milliseconds
    on the message and on every RECORD (two rounds in one second then differ)."""

    def __init__(self) -> None:
        super().__init__()
        self.versions: dict[str, int] = {}
        self.held: dict[str, ActivateVersionMessage] = {}

    def write_message(self, message: Message) -> None:
        if isinstance(message, ActivateVersionMessage):
            version = time.time_ns() // 1_000_000
            self.versions[message.stream] = version
            self.held[message.stream] = ActivateVersionMessage(
                stream=message.stream, version=version
            )
            return
        if isinstance(message, RecordMessage) and message.stream in self.versions:
            message.version = self.versions[message.stream]
        super().write_message(message)

    def release(self, stream: str) -> None:
        if held := self.held.pop(stream, None):
            super().write_message(held)


class Stream(SQLStream):
    connector_class: type[SQLConnector] = Connector

    def __init__(self, tap: TapConexusBanco, *args: t.Any, **kwargs: t.Any) -> None:
        super().__init__(tap, *args, **kwargs)
        self.writer = t.cast("Writer", tap.message_writer)

    def get_records(self, context: Context | None) -> t.Iterable[dict[str, t.Any]]:
        try:
            yield from super().get_records(context)
        except Exception as error:
            # What `main` says of the failure: the table that was being read.
            setattr(error, _READING, self.name)
            raise
        # Reached only after the last row: a read that stops in the middle sends none.
        self.writer.release(self.name)


class TapConexusBanco(SQLTap):
    name = "tap-conexus-banco"
    default_stream_class = Stream
    message_writer_class = Writer
    exclude_schemas = ("information_schema", "pg_catalog")
    config_jsonschema = th.PropertiesList(
        th.Property("dialect", th.StringType, required=True),
        th.Property("host", th.StringType, required=True),
        th.Property("hostaddr", th.StringType, required=True),
        th.Property("port", th.IntegerType, required=True),
        th.Property("sslmode", th.StringType, required=True),
        th.Property("secret_path", th.StringType, required=True),
        th.Property("result_path", th.StringType, required=True),
        th.Property("emit_activate_version_messages", th.BooleanType, default=True),
    ).to_dict()


def code_of(error: Exception) -> str | None:
    """The code of a failure the tap knows, from the class of what psycopg raised and its own words
    ("connection failed:" opens every failure to connect; one after it is a drop). libpq's text,
    which follows its locale, is read only for a refused login and a refused TLS."""
    if isinstance(error, NothingReadable):
        return "COPY_SOURCE_NOTHING_READABLE"
    cause = error.orig if isinstance(error, sa.exc.DBAPIError) else error
    if not isinstance(cause, psycopg.OperationalError):
        return None
    if isinstance(cause, psycopg.errors.ConnectionTimeout):
        return "COPY_SOURCE_UNREACHABLE"
    text = str(cause)
    if "connection failed:" not in text:
        return "COPY_SOURCE_CONNECTION_DROPPED"
    if any(each in text for each in PASSWORD_REFUSED):
        return "COPY_SOURCE_LOGIN_REFUSED"
    if "does not support SSL" in text:
        return "COPY_SOURCE_TLS_REFUSED"
    # The server answered and said no, in words the tap does not know: a login or a database.
    return "COPY_SOURCE_REFUSED" if "FATAL" in text else "COPY_SOURCE_UNREACHABLE"


def main() -> None:
    """What goes out of a failure is its code and its table, in `result_path`: libpq's text and a
    traceback carry the address and the user."""
    try:
        TapConexusBanco.cli()
    except Exception as error:  # noqa: BLE001
        code = code_of(error)
        if code is None:
            print(type(error).__name__, file=sys.stderr)
            sys.exit(1)
        argv = sys.argv
        config = json.loads(Path(argv[argv.index("--config") + 1]).read_text())
        failure = {"code": code, "table": getattr(error, _READING, None)}
        Path(config["result_path"]).write_text(json.dumps(failure))
        sys.exit(1)


if __name__ == "__main__":
    main()
