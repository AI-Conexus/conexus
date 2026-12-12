"""Inventory: stock is the sum of movements; a transfer is no sale; goods in transit are nowhere."""

from __future__ import annotations

from collections import Counter
from functools import partial

from ..model import CATEGORIES, World
from .base import Params, Template, TrapSpec, months, span
from .purchasing import supplier_params

RESALE = "JOIN warehouse w ON w.warehouse_id = {alias}.warehouse_id AND w.kind = 'resale' "
BY_CATEGORY = "JOIN product p ON p.product_id = {alias}.product_id AND p.category = '{{category}}' "


def units_sold(w: World, p: Params, *, transfers: bool = False) -> float:
    start, end = span(p)
    kinds = ("sale_out", "transfer_out") if transfers else ("sale_out",)
    return sum(-m.qty for m in w.stock_move if m.kind in kinds and start <= m.move_date < end)


def supplier_stock(w: World, p: Params, *, fanout: bool = False) -> float:
    if fanout:
        ordered = Counter(
            line.product_id
            for line in w.po_line
            if w.orders[line.po_id].supplier_id == p["supplier_id"]
        )
        return sum(m.qty * ordered[m.product_id] for m in w.stock_move)
    own = {x.product_id for x in w.product if x.main_supplier_id == p["supplier_id"]}
    return sum(m.qty for m in w.stock_move if m.product_id in own)


def category_stock(
    w: World, p: Params, *, adjustments: bool = True, everywhere: bool = False
) -> float:
    _, end = span(p)
    return sum(
        m.qty
        for m in w.stock_move
        if m.move_date < end
        and (everywhere or w.kinds[m.warehouse_id] == "resale")
        and w.products[m.product_id].category == p["category"]
        and (adjustments or m.kind != "adjustment")
    )


def sellable(w: World, p: Params, *, everywhere: bool = False, consumed: bool = False) -> float:
    reserved = sum(
        r.qty
        for r in w.reservation
        if w.products[r.product_id].category == p["category"]
        and (consumed or r.status == "open")
        and w.kinds[r.warehouse_id] == "resale"
    )
    return category_stock(w, p, everywhere=everywhere) - reserved


def on_hand(w: World, p: Params, *, in_transit: bool = False) -> float:
    held = sum(m.qty for m in w.stock_move if m.warehouse_id == p["warehouse_id"])
    coming = sum(
        t.qty
        for t in w.transfer
        if t.to_warehouse_id == p["warehouse_id"] and t.arrival_date is None
    )
    return held + coming if in_transit else held


def category_months(w: World) -> list[dict[str, str]]:
    return [{**month, "category": c} for c in CATEGORIES for month in months()]


def categories(w: World) -> list[dict[str, str]]:
    return [{**months()[-1], "category": c} for c in CATEGORIES]


def receiving(w: World) -> list[dict[str, str]]:
    waiting = sorted({t.to_warehouse_id for t in w.transfer if t.arrival_date is None})
    names = {x.warehouse_id: x.name for x in w.warehouse}
    return [{"warehouse_id": wid, "warehouse_name": names[wid]} for wid in waiting]


STOCK = (
    "SELECT COALESCE(SUM(m.qty), 0) FROM stock_move m "
    + RESALE.format(alias="m")
    + BY_CATEGORY.format(alias="m")
    + "WHERE m.move_date < DATE '{end}'"
)

TEMPLATES = (
    Template(
        "units_sold_month",
        "single_metric",
        "inventory",
        False,
        "How many units did we sell in {month}?",
        lambda w: months(),
        ("count", None),
        units_sold,
        "SELECT COALESCE(SUM(-m.qty), 0) FROM stock_move m WHERE m.kind = 'sale_out' "
        "AND m.move_date >= DATE '{start}' AND m.move_date < DATE '{end}'",
        ("only sale movements; a transfer between warehouses is no sale",),
        (
            TrapSpec(
                "transfers_as_sales",
                "counted transfers out as sales",
                partial(units_sold, transfers=True),
            ),
        ),
    ),
    Template(
        "supplier_stock",
        "cross_domain",
        "inventory",
        True,
        "How many units of the products of {supplier} {supplier_name} are in {stock} today?",
        supplier_params,
        ("count", None),
        supplier_stock,
        "SELECT COALESCE(SUM(m.qty), 0) FROM stock_move m JOIN product p ON p.product_id = m.product_id "
        "WHERE p.main_supplier_id = '{supplier_id}'",
        ("a product's supplier is its main supplier", "never join stock through order lines"),
        (
            TrapSpec(
                "order_line_fanout",
                "joined stock to the supplier's order lines and multiplied it",
                partial(supplier_stock, fanout=True),
            ),
        ),
    ),
    Template(
        "category_stock_month_end",
        "temporal_state",
        "inventory",
        False,
        "How many units of {category} were in {stock} at the resale {warehouse}s at the end "
        "of {month}?",
        category_months,
        ("count", None),
        category_stock,
        STOCK,
        ("stock on a date is every movement up to it, adjustments included",),
        (
            TrapSpec(
                "ignored_adjustments",
                "left the adjustments out",
                partial(category_stock, adjustments=False),
            ),
        ),
    ),
    Template(
        "sellable_units",
        "glossary",
        "inventory",
        True,
        "How many units of {category} are sellable today?",
        categories,
        ("count", None),
        sellable,
        f"SELECT ({STOCK}) - (SELECT COALESCE(SUM(r.qty), 0) FROM reservation r "
        + RESALE.format(alias="r")
        + BY_CATEGORY.format(alias="r")
        + "WHERE r.status = 'open')",
        ("only resale warehouses", "subtract only the open reservations"),
        (
            TrapSpec(
                "every_warehouse",
                "counted showroom, damaged and repair stock",
                partial(sellable, everywhere=True),
            ),
            TrapSpec(
                "consumed_reservations",
                "subtracted reservations already sold",
                partial(sellable, consumed=True),
            ),
        ),
    ),
    Template(
        "warehouse_on_hand",
        "dirty_data",
        "inventory",
        False,
        "How many units are at the {warehouse} {warehouse_name} today?",
        receiving,
        ("count", None),
        on_hand,
        "SELECT COALESCE(SUM(m.qty), 0) FROM stock_move m WHERE m.warehouse_id = '{warehouse_id}'",
        ("goods in transit have not arrived",),
        (
            TrapSpec(
                "in_transit_as_received",
                "counted transfers still in transit as arrived",
                partial(on_hand, in_transit=True),
            ),
        ),
    ),
)
