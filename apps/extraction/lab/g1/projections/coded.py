"""The coded projection: one movement header and one movement line for every document, told apart by
an operation code, with generic columns whose meaning per operation lives in the glossary.

One spec per canonical object drives both the encoding of the rows and the SQL that decodes them,
so the coded lake and its reading cannot drift apart.
"""

from __future__ import annotations

import re
import typing as t

import pyarrow as pa

from ..model import World
from .clean import RELATIONS, Column, relation, table

Codes = dict[t.Any, str]
Target = str | tuple[str, Codes]

STATUS: Codes = {
    "confirmed": "C",
    "unconfirmed": "U",
    "issued": "I",
    "posted": "P",
    "deleted": "D",
    "open": "O",
    "won": "W",
    "lost": "L",
    "cancelled": "X",
    "consumed": "K",
}
FLAG: Codes = {True: "B", False: "N"}
KIND: Codes = {
    "opening": "E0",
    "purchase_in": "E1",
    "transfer_in": "E2",
    "sale_out": "S1",
    "transfer_out": "S2",
    "adjustment": "A1",
}
WAREHOUSE: Codes = {"resale": "R", "showroom": "M", "damaged": "D", "repair": "X"}

# relation: (coded table, discriminator column, discriminator value, meaning, columns)
SPECS: dict[str, tuple[str, str, str, str, dict[str, Target]]] = {
    "supplier": ("party", "party_type", "S", "supplier", {
        "supplier_id": "party_id", "name": "name", "parent_id": "parent_id"}),
    "product": ("item", "item_type", "P", "product", {
        "product_id": "item_id", "name": "name", "category": "group_code",
        "main_supplier_id": "party_id", "unit_cost": "cost"}),
    "warehouse": ("location", "location_type", "W", "warehouse", {
        "warehouse_id": "location_id", "name": "name", "kind": ("type_code", WAREHOUSE)}),
    "purchase_order": ("movement", "op_code", "101", "purchase order", {
        "po_id": "mov_id", "supplier_id": "party_id", "order_date": "date_1",
        "status": ("status_code", STATUS)}),
    "po_line": ("movement_line", "op_code", "101", "purchase order line", {
        "po_line_id": "line_id", "po_id": "mov_id", "product_id": "item_id", "qty": "qty",
        "unit_price": "price", "bonus": ("flag", FLAG), "first_promised_date": "date_2",
        "promised_date": "date_1", "cancelled_qty": "qty_2"}),
    "supplier_invoice": ("movement", "op_code", "102", "supplier invoice", {
        "invoice_id": "mov_id", "supplier_id": "party_id", "issue_date": "date_1",
        "entry_date": "date_2", "confirmed_date": "date_3", "status": ("status_code", STATUS),
        "reissue_of": "ref_id", "freight": "amount"}),
    "supplier_invoice_line": ("movement_line", "op_code", "102", "supplier invoice line", {
        "invoice_line_id": "line_id", "invoice_id": "mov_id", "po_line_id": "ref_id",
        "qty": "qty", "unit_price": "price", "bonus": ("flag", FLAG), "freight": "amount"}),
    "receipt_count": ("movement_line", "op_code", "103", "warehouse count", {
        "count_id": "line_id", "invoice_line_id": "ref_id", "warehouse_id": "location_id",
        "count_date": "date_1", "count_no": "qty_2", "counted_qty": "qty"}),
    "customer": ("party", "party_type", "C", "customer", {
        "customer_id": "party_id", "name": "name", "parent_id": "parent_id"}),
    "customer_territory": ("party_area", "area_type", "T", "customer territory over time", {
        "customer_id": "party_id", "territory": "area", "valid_from": "valid_from",
        "valid_to": "valid_to"}),
    "quote": ("movement", "op_code", "201", "sales quote", {
        "quote_id": "mov_id", "customer_id": "party_id", "quote_date": "date_1",
        "status": ("status_code", STATUS), "amount": "amount"}),
    "sales_order": ("movement", "op_code", "202", "sales order", {
        "order_id": "mov_id", "quote_id": "ref_id", "customer_id": "party_id",
        "order_date": "date_1", "status": ("status_code", STATUS)}),
    "sales_invoice": ("movement", "op_code", "203", "sales invoice", {
        "sales_invoice_id": "mov_id", "order_id": "ref_id", "customer_id": "party_id",
        "invoice_date": "date_1", "status": ("status_code", STATUS)}),
    "sales_invoice_line": ("movement_line", "op_code", "203", "sales invoice line", {
        "line_id": "line_id", "sales_invoice_id": "mov_id", "product_id": "item_id",
        "qty": "qty", "unit_price": "price", "discount_1": "disc_1", "discount_2": "disc_2"}),
    "sales_return": ("movement", "op_code", "204", "sales return", {
        "return_id": "mov_id", "sales_invoice_id": "ref_id", "return_date": "date_1",
        "amount": "amount"}),
    "transfer": ("movement_line", "op_code", "302", "transfer between warehouses", {
        "transfer_id": "line_id", "product_id": "item_id", "from_warehouse_id": "location_id",
        "to_warehouse_id": "ref_id", "qty": "qty", "ship_date": "date_1",
        "arrival_date": "date_2"}),
    "stock_move": ("movement_line", "op_code", "301", "stock movement", {
        "move_id": "line_id", "move_date": "date_1", "product_id": "item_id",
        "warehouse_id": "location_id", "kind": ("type_code", KIND), "qty": "qty",
        "transfer_id": "ref_id"}),
    "reservation": ("movement_line", "op_code", "303", "stock reservation", {
        "reservation_id": "line_id", "product_id": "item_id", "warehouse_id": "location_id",
        "qty": "qty", "status": ("status_code", STATUS)}),
}  # fmt: skip
assert set(SPECS) == set(RELATIONS)


def _target(target: Target) -> tuple[str, Codes | None]:
    return (target, None) if isinstance(target, str) else target


def tables(world: World) -> dict[str, pa.Table]:
    coded: dict[str, dict[str, tuple[pa.DataType, list[t.Any]]]] = {}
    sizes: dict[str, int] = {}
    for name, (into, key, value, _, columns) in SPECS.items():
        found = {column: (kind, values) for column, kind, values in relation(world, name)}
        rows = len(next(iter(found.values()))[1])
        out = coded.setdefault(into, {key: (pa.string(), [])})
        before = sizes.get(into, 0)
        out[key][1].extend([value] * rows)
        for column, target in columns.items():
            kind, values = found[column]
            field, codes = _target(target)
            if codes is not None:
                kind, values = pa.string(), [codes[v] for v in values]
            held = out.setdefault(field, (kind, [None] * before))
            assert held[0] == kind, (into, field)
            held[1].extend(values)
        sizes[into] = before + rows
        for _, values in out.values():
            values.extend([None] * (sizes[into] - len(values)))
    result = {
        into: table([(c, kind, values) for c, (kind, values) in out.items()])
        for into, out in coded.items()
    }
    meaning = [(n, s[2], s[3]) for n, s in SPECS.items() if s[1] == "op_code"]
    result["op_code"] = table(_code_columns(meaning))
    return result


def _code_columns(meaning: list[tuple[str, str, str]]) -> list[Column]:
    return [
        ("op_code", pa.string(), [code for _, code, _ in meaning]),
        ("meaning", pa.string(), [text for _, _, text in meaning]),
    ]


def _literal(value: t.Any) -> str:
    return ("TRUE" if value else "FALSE") if isinstance(value, bool) else f"'{value}'"


def _decode(name: str) -> str:
    into, key, value, _, columns = SPECS[name]
    picked = []
    for column, target in columns.items():
        field, codes = _target(target)
        if codes is None:
            picked.append(f"{field} AS {column}")
        else:
            whens = " ".join(f"WHEN '{c}' THEN {_literal(v)}" for v, c in codes.items())
            picked.append(f"CASE {field} {whens} END AS {column}")
    return f"{name} AS (SELECT {', '.join(picked)} FROM {into} WHERE {key} = '{value}')"


def sql(body: str) -> str:
    """The reference SQL over the coded lake: each object the body reads, decoded in a WITH."""
    used = [name for name in RELATIONS if re.search(rf"\b{name}\b", body)]
    prelude = "WITH " + ",\n".join(_decode(name) for name in used)
    if body.lstrip().upper().startswith("WITH "):
        return f"{prelude},\n{body.lstrip()[5:]}"
    return f"{prelude}\n{body}"


def glossary() -> dict[str, t.Any]:
    return {
        "codes": [
            {
                "object": meaning,
                "table": into,
                "where": {key: value},
                "columns": {_target(target)[0]: column for column, target in columns.items()},
                "values": {
                    _target(target)[0]: {code: str(v) for v, code in codes.items()}
                    for target in columns.values()
                    if (codes := _target(target)[1]) is not None
                },
            }
            for into, key, value, meaning, columns in SPECS.values()
        ]
    }
