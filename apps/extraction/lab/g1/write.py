"""One version of G1 on disk: a lake folder per projection (Parquet per table and a glossary), the
`dataset.json` of U1 and a manifest, written beside the target and renamed into it once path 2
agrees, so a version either exists whole and checked or not at all."""

from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
import typing as t
from pathlib import Path

import pyarrow.parquet as pq

from .check import check_two_paths
from .failure import G1Failure
from .model import World
from .projections import PROJECTIONS
from .templates import ItemDraft
from .vocabularies import metrics

GENERATOR_VERSION = 3
# Pinned so the bytes depend on the data alone; pyarrow writes no time into a file.
PARQUET: dict[str, t.Any] = {
    "compression": "zstd",
    "compression_level": 3,
    "version": "2.6",
    "data_page_version": "1.0",
    "use_dictionary": True,
    "write_statistics": True,
    "row_group_size": 1 << 20,
}


def version_of(seed: int) -> str:
    return f"{GENERATOR_VERSION}.{seed}"


def _json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _hashes(folder: Path) -> dict[str, str]:
    return {
        path.relative_to(folder).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(folder.rglob("*"))
        if path.is_file()
    }


def write_version(
    world: World,
    items: list[ItemDraft],
    out: Path,
    *,
    commit: str,
    pt_items: list[ItemDraft] | None = None,
) -> str:
    """Writes the version and returns its digest, the SHA-256 over every file's own hash. Each
    generation writes in a folder of its own and removes it on any failure."""
    if out.exists():
        raise FileExistsError(f"{out} exists: a version is written once")
    out.parent.mkdir(parents=True, exist_ok=True)
    partial = Path(tempfile.mkdtemp(dir=out.parent, prefix=f".{out.name}.partial-"))
    try:
        digest = _write(world, items, pt_items, partial, commit)
        try:
            partial.rename(out)
        except OSError as error:
            raise FileExistsError(f"{out} exists: a version is written once") from error
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    return digest


def _dataset(path: Path, name: str, world: World, items: list[ItemDraft], commit: str) -> None:
    dataset = {
        "name": name,
        "version": version_of(world.seed),
        "generator": {"commit": commit, "seed": world.seed},
        "items": [item.as_json() for item in items],
    }
    _json(path, dataset)


def _write(
    world: World,
    items: list[ItemDraft],
    pt_items: list[ItemDraft] | None,
    partial: Path,
    commit: str,
) -> str:
    for projection in PROJECTIONS:
        lake = partial / projection.lake
        lake.mkdir()
        for name, table in projection.tables(world).items():
            pq.write_table(table, lake / f"{name}.parquet", **PARQUET)
        glossary = {"lake": projection.lake, **projection.glossary(), "metrics": metrics()}
        _json(lake / "glossary.json", glossary)
    version = version_of(world.seed)
    _dataset(partial / "dataset.json", "g1", world, items, commit)
    if pt_items:
        _dataset(partial / "dataset-pt.json", "g1-pt", world, pt_items, commit)
    mismatches = check_two_paths(partial)
    if mismatches:
        first = mismatches[0]
        raise G1Failure("TWO_PATHS_DISAGREE", first.external_id, f"SQL gave {first.got}")
    files = _hashes(partial)
    lines = "".join(f"{name}\0{sha}\n" for name, sha in files.items())
    digest = hashlib.sha256(lines.encode()).hexdigest()
    manifest = {"version": version, "seed": world.seed, "commit": commit, "digest": digest}
    _json(partial / "manifest.json", {**manifest, "files": files})
    return digest
