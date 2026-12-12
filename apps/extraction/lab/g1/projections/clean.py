"""The clean projection: one table per canonical object, named as it, with its fields as columns."""

from __future__ import annotations

import types
import typing as t
from dataclasses import fields
from datetime import date

import pyarrow as pa

from ..model import World

Column = tuple[str, pa.DataType, list[t.Any]]
ARROW: dict[type, pa.DataType] = {
    str: pa.string(),
    int: pa.int64(),
    float: pa.float64(),
    bool: pa.bool_(),
    date: pa.date32(),
}
RELATIONS = tuple(f.name for f in fields(World) if f.name != "seed")


def _arrow(hint: t.Any) -> pa.DataType:
    if t.get_origin(hint) is t.Literal:
        return pa.string()
    if isinstance(hint, types.UnionType):
        (inner,) = [arg for arg in t.get_args(hint) if arg is not type(None)]
        return _arrow(inner)
    return ARROW[hint]


def relation(world: World, name: str) -> list[Column]:
    row_type = t.get_args(t.get_type_hints(World)[name])[0]
    rows = getattr(world, name)
    return [
        (column, _arrow(hint), [getattr(row, column) for row in rows])
        for column, hint in t.get_type_hints(row_type).items()
    ]


def table(columns: list[Column]) -> pa.Table:
    schema = pa.schema([(name, kind) for name, kind, _ in columns])
    return pa.Table.from_arrays([pa.array(v, type=k) for _, k, v in columns], schema=schema)


def tables(world: World) -> dict[str, pa.Table]:
    return {name: table(relation(world, name)) for name in RELATIONS}


def sql(body: str) -> str:
    return body


def glossary() -> dict[str, t.Any]:
    hints = t.get_type_hints(World)
    return {
        "tables": {name: list(t.get_type_hints(t.get_args(hints[name])[0])) for name in RELATIONS}
    }
