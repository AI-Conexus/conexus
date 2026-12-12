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


def _same(gold: dict[str, t.Any], got: t.Any) -> bool:
    if got is None:
        return False
    if gold["kind"] == "count":
        return bool(got == gold["value"])
    return bool(abs(float(got) - gold["value"]) <= RELATIVE * abs(gold["value"]))


def check_two_paths(out: Path) -> list[Mismatch]:
    items = json.loads((out / "dataset.json").read_text())["items"]
    lakes: dict[str, duckdb.DuckDBPyConnection] = {}
    mismatches = []
    for item in items:
        sql, gold = item["groundTruth"]["referenceSql"], item["groundTruth"]["gold"]
        if sql is None:
            continue
        lake = item["metadata"]["lake"]
        connection = lakes.setdefault(lake, _lake(out / lake))
        row = connection.execute(sql).fetchone()
        got = row[0] if row else None
        if not _same(gold, got):
            mismatches.append(Mismatch(item["externalId"], gold, got))
    return mismatches
