"""Path 2 of the gold: each item's reference SQL run by DuckDB over the version's Parquet files.

DuckDB is not Athena: this proves the gold against the model, and the portable subset only by its
list; the same SQL on the lake through the Hub (U3) proves the dialect.
"""

from __future__ import annotations

import json
import typing as t
from dataclasses import dataclass
from pathlib import Path

import duckdb

RELATIVE = 1e-9


@dataclass(frozen=True)
class Mismatch:
    external_id: str
    expected: dict[str, t.Any]
    got: t.Any


def _lake(folder: Path) -> duckdb.DuckDBPyConnection:
    connection = duckdb.connect()
    for path in sorted(folder.glob("*.parquet")):
        connection.read_parquet(str(path)).create_view(path.stem)
    return connection


def _close(value: float, got: t.Any) -> bool:
    return got is not None and bool(abs(float(got) - value) <= RELATIVE * abs(value))


def _same(gold: dict[str, t.Any], rows: list[tuple[t.Any, ...]]) -> bool:
    if gold["kind"] == "list":
        return bool([row[0] for row in rows] == gold["items"])
    got = rows[0][0] if rows else None
    if got is None:
        return False
    if gold["kind"] == "month":
        return bool(got == gold["value"])
    if gold["kind"] == "count":
        return bool(got == gold["value"])
    return _close(gold["value"], got)


def _readings(item: dict[str, t.Any]) -> list[tuple[str, dict[str, t.Any]]]:
    """Each SQL of an item with what it must read: the gold, or one group of an analysis's
    numbers, whose SQL returns one column per accepted form."""
    truth = item["groundTruth"]
    if truth["gold"]["kind"] == "analysis":
        return [(n["referenceSql"], n) for n in truth["gold"]["numbers"]]
    return [(truth["referenceSql"], truth["gold"])] if truth["referenceSql"] else []


def check_two_paths(out: Path) -> list[Mismatch]:
    items = [
        item
        for path in sorted(out.glob("dataset*.json"))
        for item in json.loads(path.read_text())["items"]
    ]
    lakes: dict[str, duckdb.DuckDBPyConnection] = {}
    mismatches = []
    for item in items:
        for sql, gold in _readings(item):
            lake = item["metadata"]["lake"]
            connection = lakes.setdefault(lake, _lake(out / lake))
            rows = connection.execute(sql).fetchall()
            if "anyOf" in gold:
                got: t.Any = list(rows[0])
                agrees = len(got) == len(gold["anyOf"]) and all(
                    _close(a["value"], x) for a, x in zip(gold["anyOf"], got, strict=True)
                )
            else:
                got = rows[0][0] if rows else None
                agrees = _same(gold, rows)
            if not agrees:
                mismatches.append(Mismatch(item["externalId"], gold, got))
    return mismatches
