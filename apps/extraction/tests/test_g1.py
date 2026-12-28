from __future__ import annotations

import dataclasses
import hashlib
import json
import re
import shutil
import subprocess
import sys
import typing as t
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from pathlib import Path

import duckdb
import jsonschema
import pytest

from lab.g1 import (
    G1Failure,
    World,
    build_items,
    build_world,
    check_two_paths,
    version_of,
    write_version,
)
from lab.g1.projections import PROJECTIONS
from lab.g1.templates import TEMPLATES, Template, TrapSpec
from lab.g1.vocabularies import VOCABULARIES

SEED = 20261211
SCHEMA = Path(__file__).parents[3] / "packages/evals/dataset.schema.json"
BANDS = {
    "single_metric",
    "cross_domain",
    "temporal_state",
    "glossary",
    "dirty_data",
    "row_permission",
    "ambiguous",
    "refusal",
}
DOMAINS = {"purchasing", "sales", "inventory"}
CLI = [sys.executable, "-m", "lab.g1", "generate"]


@pytest.fixture(scope="module")
def world() -> World:
    return build_world(SEED, "small")


@pytest.fixture(scope="module")
def version(world: World, tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp("g1") / "version"
    write_version(world, build_items(world), out, commit="test")
    return out


def items_of(out: Path) -> list[dict[str, t.Any]]:
    return t.cast("list[dict[str, t.Any]]", json.loads((out / "dataset.json").read_text())["items"])


def hashes(out: Path) -> dict[str, str]:
    return {
        str(path.relative_to(out)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(out.rglob("*"))
        if path.is_file()
    }


def generate(seed: int, out: Path) -> str:
    done = subprocess.run(
        [*CLI, "--seed", str(seed), "--out", str(out), "--commit", "test"],
        capture_output=True,
        text=True,
        check=True,
        timeout=600,
        cwd=Path(__file__).parents[1],
    )
    return done.stdout.strip()


def template(name: str) -> Template:
    return next(entry for entry in TEMPLATES if entry.id == name)


def refusal(world: World, changed: Template) -> G1Failure:
    with pytest.raises(G1Failure) as raised:
        build_items(world, templates=(changed,))
    return raised.value


def test_same_seed_same_bytes(tmp_path: Path) -> None:
    first = generate(SEED, tmp_path / "a")
    second = generate(SEED, tmp_path / "b")
    other = generate(SEED + 1, tmp_path / "c")

    assert first.startswith(f"G1_WRITTEN v{version_of(SEED)} digest=")
    assert first == second
    assert hashes(tmp_path / "a") == hashes(tmp_path / "b")
    assert any(name.endswith(".parquet") for name in hashes(tmp_path / "a"))
    assert other.split(" digest=")[1] != first.split(" digest=")[1]
    assert not [path.name for path in tmp_path.iterdir() if path.name not in {"a", "b", "c"}]


def test_two_paths_agree(version: Path) -> None:
    numeric = [
        item for item in items_of(version) if item["groundTruth"]["gold"]["kind"] != "refusal"
    ]
    numeric = [item for item in numeric if item["groundTruth"]["gold"]["kind"] != "clarify"]

    mismatches = check_two_paths(version)

    assert [m.external_id for m in mismatches] == [], mismatches
    assert len(numeric) >= 120
    assert all(item["groundTruth"]["referenceSql"] for item in numeric)


def test_a_wrong_gold_is_named_by_its_external_id(version: Path, tmp_path: Path) -> None:
    copy = tmp_path / "copy"
    shutil.copytree(version, copy)
    data = json.loads((copy / "dataset.json").read_text())
    counted = next(i for i in data["items"] if i["groundTruth"]["gold"]["kind"] == "count")
    valued = next(i for i in data["items"] if i["groundTruth"]["gold"]["kind"] == "value")
    counted["groundTruth"]["gold"]["value"] += 1
    valued["groundTruth"]["gold"]["value"] *= 1 + 1e-7
    (copy / "dataset.json").write_text(json.dumps(data))

    named = [m.external_id for m in check_two_paths(copy)]

    assert named == [counted["externalId"], valued["externalId"]] or named == [
        valued["externalId"],
        counted["externalId"],
    ]


def test_traps_discriminate(world: World, version: Path) -> None:
    for item in items_of(version):
        gold = item["groundTruth"]["gold"]
        for trap in item["groundTruth"]["traps"]:
            naive = trap["naiveValue"]
            assert naive is not None, item["externalId"]
            if gold["kind"] == "count":
                assert naive != gold["value"], item["externalId"]
            if gold["kind"] == "value":
                slack = gold["tolerance"] * abs(gold["value"])
                assert abs(naive - gold["value"]) > slack, item["externalId"]

    arrived = template("arrived_value_month")
    assert arrived.answer is not None
    blind = TrapSpec("same_as_gold", "answers what the gold answers", arrived.answer)
    failure = refusal(world, dataclasses.replace(arrived, traps=(blind,)))
    assert failure.code == "TRAP_NOT_DISCRIMINATING"
    assert failure.external_id.startswith("g1.purchasing.arrived_value_month.")


def test_traps_discriminate_on_another_seed() -> None:
    other = build_world(7, "small")
    assert len(build_items(other)) >= 150


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT COUNT(*) FROM purchase_order WHERE order_date < date_add('day', 1, DATE '{end}')",
        "SELECT COUNT(*) FROM purchase_order WHERE order_date < date_parse('{end}', '%Y-%m-%d')",
        "SELECT format_datetime(order_date, 'yyyy') FROM purchase_order",
        "SELECT SUM(l.qty) / COUNT(*) FROM po_line l",
        "SELECT SUM(l.qty)/COUNT(*) FROM po_line l",
        "SELECT CAST(SUM(l.qty) AS BIGINT) / CAST(COUNT(*) AS INTEGER) FROM po_line l",
        "SELECT SUM(l.qty) / CAST(COUNT(*) AS BIGINT) FROM po_line l",
        "SELECT 100 * SUM(l.qty) / COUNT(*) FROM po_line l",
        "SELECT COUNT(*) FROM po_line l JOIN purchase_order o USING(po_id)",
    ],
)
def test_reference_sql_portable(world: World, sql: str) -> None:
    failure = refusal(world, dataclasses.replace(template("po_value_month"), sql=sql))

    assert failure.code == "REFERENCE_SQL_NOT_PORTABLE"
    assert failure.external_id.startswith("g1.purchasing.po_value_month.")


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT CAST(SUM(l.qty) AS DOUBLE) / COUNT(*) FROM po_line l",
        "SELECT 100 * CAST(SUM(l.qty) AS DOUBLE) / COUNT(*) FROM po_line l",
        "SELECT SUM(l.qty) / CAST(COUNT(*) AS DECIMAL(18, 2)) FROM po_line l",
    ],
)
def test_a_cast_division_is_portable(world: World, sql: str) -> None:
    changed = dataclasses.replace(template("po_value_month"), sql=sql, traps=())

    assert build_items(world, templates=(changed,))


def test_coverage_and_held_out(version: Path) -> None:
    items = items_of(version)
    cells = {
        tuple(i["metadata"][key] for key in ("band", "domain", "projection", "vocabulary"))
        for i in items
    }
    projections = {p.id for p in PROJECTIONS}
    vocabularies = {v.id for v in VOCABULARIES}
    held = {i["metadata"]["template"]: i["metadata"]["heldOut"] for i in items}

    assert len(projections) == 2 and len(vocabularies) == 2
    assert cells == set(product(BANDS, DOMAINS, projections, vocabularies))
    assert all(held[i["metadata"]["template"]] == i["metadata"]["heldOut"] for i in items)
    assert abs(2 * sum(held.values()) - len(held)) <= 1
    for band, domain in product(BANDS, DOMAINS):
        assert {i["metadata"]["lake"] for i in items} == {"g1-clean", "g1-coded"}, (band, domain)
    assert 25 <= len(held) <= 35


def test_dataset_validates_against_the_u1_schema(version: Path) -> None:
    data = json.loads((version / "dataset.json").read_text())

    jsonschema.Draft202012Validator(json.loads(SCHEMA.read_text())).validate(data)
    assert data["generator"] == {"commit": "test", "seed": SEED}
    assert len({i["externalId"] for i in data["items"]}) == len(data["items"])


def test_coded_lake_decodes_to_the_clean_lake(version: Path) -> None:
    clean, coded = PROJECTIONS
    connection = duckdb.connect()
    for path in sorted((version / coded.lake).glob("*.parquet")):
        connection.read_parquet(str(path)).create_view(path.stem)
    for path in sorted((version / clean.lake).glob("*.parquet")):
        expected = duckdb.read_parquet(str(path)).fetchall()
        decoded = connection.sql(coded.sql(f"SELECT * FROM {path.stem}")).fetchall()
        assert sorted(decoded, key=repr) == sorted(expected, key=repr), path.stem
    glossary = json.loads((version / coded.lake / "glossary.json").read_text())
    assert glossary["codes"] and glossary["metrics"]


def test_an_empty_sum_is_zero_on_both_paths(tmp_path: Path) -> None:
    other = build_world(3, "small")
    out = tmp_path / "version"

    write_version(other, build_items(other), out, commit="test")

    zero = [i for i in items_of(out) if i["groundTruth"]["gold"].get("value") == 0]
    assert zero and all(i["groundTruth"]["referenceSql"] for i in zero)
    assert check_two_paths(out) == []


def test_a_question_that_reads_the_clock_says_the_day(version: Path) -> None:
    dated = [
        i
        for i in items_of(version)
        if "DATE '2026-03-31'" in (i["groundTruth"]["referenceSql"] or "")
    ]
    today = [i for i in items_of(version) if re.search(r"today|last \d+ days", i["input"])]

    assert {i["metadata"]["template"] for i in dated} >= {"on_time_rate", "late_open_lines"}
    for item in dated + today:
        assert item["input"].startswith("As of 31 March 2026: "), item["externalId"]
        assert item["metadata"]["asOf"] == "2026-03-31", item["externalId"]


def test_a_version_whose_paths_disagree_leaves_nothing(world: World, tmp_path: Path) -> None:
    ordered = template("po_value_month")
    assert ordered.answer is not None
    answer = ordered.answer
    wrong = dataclasses.replace(ordered, answer=lambda w, p: answer(w, p) + 1000, traps=())
    items = build_items(world, templates=(wrong,))

    with pytest.raises(G1Failure) as raised:
        write_version(world, items, tmp_path / "version", commit="test")

    assert raised.value.code == "TWO_PATHS_DISAGREE"
    assert raised.value.external_id == items[0].external_id
    assert list(tmp_path.iterdir()) == []


def test_two_generations_to_one_out(world: World, tmp_path: Path) -> None:
    items = build_items(world, per_cell=1)
    out = tmp_path / "version"
    with ThreadPoolExecutor(2) as pool:
        runs = [pool.submit(write_version, world, items, out, commit="test") for _ in range(2)]
    errors = [run.exception() for run in runs]
    written = hashes(out)

    assert sum(error is None for error in errors) == 1
    assert any(isinstance(error, FileExistsError) for error in errors)
    with pytest.raises(FileExistsError):
        write_version(world, items, out, commit="test")
    assert hashes(out) == written and check_two_paths(out) == []
    assert [path.name for path in tmp_path.iterdir()] == ["version"]
