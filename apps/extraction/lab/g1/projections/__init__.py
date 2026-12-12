"""The two physical projections of one canonical company, each the lake of one test company."""

from __future__ import annotations

import typing as t
from collections.abc import Callable
from dataclasses import dataclass

import pyarrow as pa

from ..model import World
from . import clean, coded


@dataclass(frozen=True)
class Projection:
    id: t.Literal["clean", "coded"]
    lake: str
    tables: Callable[[World], dict[str, pa.Table]]
    sql: Callable[[str], str]
    glossary: Callable[[], dict[str, t.Any]]


PROJECTIONS = (
    Projection("clean", "g1-clean", clean.tables, clean.sql, clean.glossary),
    Projection("coded", "g1-coded", coded.tables, coded.sql, coded.glossary),
)
