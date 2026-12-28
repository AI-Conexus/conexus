"""Version 3: the five stories and the Portuguese questions over them (card #2614)."""

from __future__ import annotations

import dataclasses
import json
import re
import shutil
import typing as t
from collections import defaultdict
from dataclasses import fields
from datetime import date
from pathlib import Path

import jsonschema
import pytest

from lab.g1 import (
    G1Failure,
    Stories,
    World,
    build_items,
    build_pt_items,
    build_world,
    check_two_paths,
    plant,
    write_version,
)
from lab.g1.stories import INVARIANTS, check_stories
from lab.g1.templates import analysis

SEED = 20261211
OTHER_SEED = 7
SCHEMA = Path(__file__).parents[3] / "packages/evals/dataset.schema.json"
# The Hub refuses a longer query; its contract owns the number.
CONTRACT = Path(__file__).parents[3] / "packages/contracts/src/data/company-data.ts"


@pytest.fixture(scope="module")
def base() -> World:
    return build_world(SEED, "small")


@pytest.fixture(scope="module")
def planted(base: World) -> tuple[World, Stories]:
    return plant(base)


@pytest.fixture(scope="module")
def version(planted: tuple[World, Stories], tmp_path_factory: pytest.TempPathFactory) -> Path:
    world, stories = planted
    out = tmp_path_factory.mktemp("g1") / "version"
    write_version(
        world,
        build_items(world, per_cell=1),
        out,
        commit="test",
        pt_items=build_pt_items(world, stories),
    )
    return out


def questions(out: Path) -> list[dict[str, t.Any]]:
    return t.cast(
        "list[dict[str, t.Any]]", json.loads((out / "dataset-pt.json").read_text())["items"]
    )


def relations(world: World) -> dict[str, tuple[t.Any, ...]]:
    return {f.name: getattr(world, f.name) for f in fields(world) if f.name != "seed"}


def test_planting_changes_no_earlier_row(base: World, planted: tuple[World, Stories]) -> None:
    world, _ = planted
    added = relations(world)

    for name, rows in relations(base).items():
        assert added[name][: len(rows)] == rows, name
    for name in ("product", "customer", "supplier", "stock_move", "sales_return"):
        ids = [dataclasses.astuple(row)[0] for row in added[name]]
        assert len(ids) == len(set(ids)), name


def test_another_seed_draws_other_rows_and_the_stories_still_hold() -> None:
    first, stories = plant(build_world(SEED, "small"))
    other, others = plant(build_world(OTHER_SEED, "small"))

    def rows(world: World, s: Stories) -> list[tuple[date, str, int]]:
        return [
            (m.move_date, m.product_id, m.qty)
            for m in world.stock_move
            if m.product_id in s.products
        ]

    assert stories.products == others.products
    assert rows(first, stories) != rows(other, others)
    check_stories(other, others)
    assert len(build_pt_items(other, others)) == 35


def test_no_planted_product_moves_the_same_quantity_every_month(
    planted: tuple[World, Stories],
) -> None:
    world, stories = planted
    monthly: dict[tuple[str, str], dict[tuple[int, int], int]] = defaultdict(
        lambda: defaultdict(int)
    )
    for move in world.stock_move:
        if move.product_id in stories.products and move.kind in ("purchase_in", "sale_out"):
            monthly[move.product_id, move.kind][move.move_date.year, move.move_date.month] += (
                move.qty
            )

    assert {product for product, _ in monthly} == set(stories.products)
    for key, months in monthly.items():
        assert len(set(months.values())) > 1, key


def first_of(rows: tuple[t.Any, ...], keep: t.Callable[[t.Any], bool]) -> int:
    return next(i for i, row in enumerate(rows) if keep(row))


def changed(world: World, name: str, keep: t.Callable[[t.Any], bool], **values: t.Any) -> World:
    rows = list(getattr(world, name))
    at = first_of(tuple(rows), keep)
    rows[at] = dataclasses.replace(rows[at], **values)
    return dataclasses.replace(world, **t.cast("dict[str, t.Any]", {name: tuple(rows)}))


def broken(world: World, s: Stories, invariant: str) -> World:
    """The planted world with one row changed so that one story no longer holds."""
    if invariant == "stock_below_zero":
        return changed(world, "stock_move", lambda m: m.product_id == s.fixture, qty=-100_000)
    if invariant == "lamps":

        def march(m: t.Any) -> bool:
            return bool(m.product_id == s.champions[0] and m.move_date.month == 3)

        return changed(world, "stock_move", march, qty=0)
    if invariant == "cables":
        sold = {
            i.sales_invoice_id for i in world.sales_invoice if i.invoice_date >= date(2026, 1, 1)
        }

        def cable(line: t.Any) -> bool:
            return line.product_id == s.cables[0] and line.sales_invoice_id in sold

        return changed(world, "sales_invoice_line", cable, discount_1=0.5)
    if invariant == "panels":
        late = next(
            i.sales_invoice_id
            for i in world.sales_invoice
            if i.invoice_date >= date(2026, 3, 1)
            and any(
                line.sales_invoice_id == i.sales_invoice_id and line.product_id in s.panels
                for line in world.sales_invoice_line
            )
        )
        return changed(
            world, "sales_invoice", lambda i: i.sales_invoice_id == late, customer_id=s.head
        )
    if invariant == "tools":
        received = {x.po_line_id for x in world.po_line if x.product_id in s.tools}
        lines = {
            x.invoice_line_id: x.qty
            for x in world.supplier_invoice_line
            if x.po_line_id in received
        }
        last = [c for c in world.receipt_count if c.invoice_line_id in lines][-1]
        return changed(
            world,
            "receipt_count",
            lambda c: c.count_id == last.count_id,
            counted_qty=lines[last.invoice_line_id],
        )
    returned = {r.sales_invoice_id for r in world.sales_return}
    own = {x.sales_invoice_id for x in world.sales_invoice_line if x.product_id == s.fixture}
    back = next(
        r for r in world.sales_return if r.sales_invoice_id in own and r.return_date.month == 3
    )
    kept = tuple(
        r
        for r in world.sales_return
        if r.sales_invoice_id not in own & returned or r.return_date.month < 3 or r == back
    )
    return dataclasses.replace(world, sales_return=kept)


@pytest.mark.parametrize("invariant", list(INVARIANTS))
def test_a_story_that_does_not_hold_refuses_the_version(
    planted: tuple[World, Stories], invariant: str
) -> None:
    world, stories = planted

    with pytest.raises(G1Failure) as raised:
        check_stories(broken(world, stories, invariant), stories)

    assert raised.value.code == "STORY_INVARIANT"
    assert raised.value.external_id == invariant


def test_the_portuguese_set_is_twenty_numbers_and_fifteen_analyses(version: Path) -> None:
    items = questions(version)
    kinds = [item["groundTruth"]["gold"]["kind"] for item in items]

    assert kinds.count("analysis") == 15 and len(items) == 35
    assert len({item["externalId"] for item in items}) == 35
    assert {item["metadata"]["lake"] for item in items} == {"g1-clean"}
    assert all(item["input"].startswith("Hoje é 31/03/2026. ") for item in items)
    assert check_two_paths(version) == []


def test_every_reference_sql_fits_the_query_the_hub_accepts(version: Path) -> None:
    found = re.search(r"export const QUERY_SQL_MAX = (\d+)\n", CONTRACT.read_text())
    assert found, "QUERY_SQL_MAX left company-data.ts"
    lengths = [
        (len(sql), item["externalId"])
        for path in sorted(version.glob("dataset*.json"))
        for item in json.loads(path.read_text())["items"]
        for sql in [
            item["groundTruth"]["referenceSql"],
            *(n["referenceSql"] for n in item["groundTruth"]["gold"].get("numbers", [])),
        ]
        if sql
    ]

    assert [pair for pair in lengths if pair[0] > int(found[1])] == []


def test_the_portuguese_set_validates_against_the_dataset_schema(version: Path) -> None:
    data = json.loads((version / "dataset-pt.json").read_text())

    jsonschema.Draft202012Validator(json.loads(SCHEMA.read_text())).validate(data)


def test_a_wrong_checklist_number_is_named(version: Path, tmp_path: Path) -> None:
    copy = tmp_path / "copy"
    shutil.copytree(version, copy)
    data = json.loads((copy / "dataset-pt.json").read_text())
    item = next(i for i in data["items"] if i["groundTruth"]["gold"]["kind"] == "analysis")
    item["groundTruth"]["gold"]["numbers"][0]["anyOf"][-1]["value"] += 1
    (copy / "dataset-pt.json").write_text(json.dumps(data))

    assert [m.external_id for m in check_two_paths(copy)] == [item["externalId"]]


def test_a_number_typed_into_a_checklist_is_refused(planted: tuple[World, Stories]) -> None:
    world, stories = planted
    typed = dataclasses.replace(
        analysis.QUESTIONS[0], rubric=(analysis.Criterion("Diz que caiu 24% na {lamp_supplier}."),)
    )

    with pytest.raises(G1Failure) as raised:
        analysis.build(world, stories, (typed,))

    assert raised.value.code == "TYPED_NUMBER"
    assert raised.value.external_id == typed.id


def test_a_fact_whose_sql_disagrees_is_refused(
    planted: tuple[World, Stories], monkeypatch: pytest.MonkeyPatch
) -> None:
    world, stories = planted
    fact = analysis.FACTS["lamps_open_units"]
    wrong = dataclasses.replace(fact, sql=lambda s: "SELECT 0")
    monkeypatch.setitem(analysis.FACTS, "lamps_open_units", wrong)

    with pytest.raises(G1Failure) as raised:
        analysis.build(world, stories)

    assert raised.value.code == "TWO_PATHS_DISAGREE"
