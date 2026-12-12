"""Purchasing, receiving and supplier invoices: each answer computed from the model, and its traps
computed by the same function with the one rule broken."""

from __future__ import annotations

import typing as t
from datetime import date, timedelta
from functools import partial
from math import fsum

from ..model import TODAY, World
from .base import Params, Template, TrapSpec, months, span

ENTERED = ("posted", "confirmed")
MIN_SAMPLES = 30


def ordered_value(w: World, p: Params, *, cancelled: bool = False, bonus: bool = False) -> float:
    start, end = span(p)
    supplier = p.get("supplier_id")
    return fsum(
        (line.qty - (0 if cancelled else line.cancelled_qty)) * line.unit_price
        for line in w.po_line
        if start <= (order := w.orders[line.po_id]).order_date < end
        and (bonus or not line.bonus)
        and supplier in (None, order.supplier_id)
    )


def entered_invoices(w: World, p: Params, *, deleted: bool = False) -> float:
    start, end = span(p)
    kept = (*ENTERED, "deleted") if deleted else ENTERED
    return sum(
        1
        for i in w.supplier_invoice
        if i.entry_date and start <= i.entry_date < end and i.status in kept
    )


def arrived_value(w: World, p: Params, *, on: str = "entry_date", fanout: bool = False) -> float:
    start, end = span(p)
    return fsum(
        line.qty * line.unit_price * (len(w.counts[line.invoice_line_id]) if fanout else 1)
        for line in w.supplier_invoice_line
        if (invoice := w.invoices[line.invoice_id]).status == "confirmed"
        and not line.bonus
        and start <= getattr(invoice, on) < end
    )


def lines_in_transit(w: World, p: Params, *, not_entered: bool = False) -> float:
    found = 0
    for line in w.po_line:
        order = w.orders[line.po_id]
        statuses = {invoice.status for _, invoice in w.invoiced_lines[line.po_line_id]}
        if not_entered:
            open_line = order.status == "confirmed" and line.cancelled_qty < line.qty
            found += open_line and not statuses & set(ENTERED)
        else:
            found += "issued" in statuses
    return found


def on_time(
    w: World, p: Params, *, due: str = "promised_date", cancelled: bool = False
) -> tuple[int, int]:
    """The lines on time and the samples, by the glossary's rule."""
    since = TODAY - timedelta(days=int(p["days"]) - 1)
    on_time = samples = 0
    for line in w.po_line:
        order = w.orders[line.po_id]
        if order.supplier_id != p["supplier_id"] or order.status != "confirmed":
            continue
        if line.promised_date == order.order_date or (
            line.cancelled_qty >= line.qty and not cancelled
        ):
            continue
        if not since <= line.promised_date <= TODAY:
            continue
        promised: date = getattr(line, due)
        arrivals = [
            i.entry_date
            for _, i in w.invoiced_lines[line.po_line_id]
            if i.status == "confirmed" and i.entry_date
        ]
        if arrivals:
            samples += 1
            on_time += min(arrivals) <= promised
        elif line.promised_date < TODAY:
            samples += 1
    return on_time, samples


def on_time_rate(w: World, p: Params, **rule: t.Any) -> float:
    on_time_lines, samples = on_time(w, p, **rule)
    return 100 * on_time_lines / samples


def late_open_lines(w: World, p: Params, *, default_is_late: bool = False) -> float:
    found = 0
    for line in w.po_line:
        order = w.orders[line.po_id]
        entered = any(i.status in ENTERED for _, i in w.invoiced_lines[line.po_line_id])
        if order.status != "confirmed" or line.cancelled_qty >= line.qty or entered:
            continue
        found += line.promised_date < TODAY and (
            default_is_late or line.promised_date != order.order_date
        )
    return found


def freight(w: World, p: Params, *, per_line: bool = False) -> float:
    start, end = span(p)
    confirmed = [
        i
        for i in w.supplier_invoice
        if i.status == "confirmed" and i.entry_date and start <= i.entry_date < end
    ]
    if per_line:
        kept = {i.invoice_id for i in confirmed}
        return fsum(line.freight for line in w.supplier_invoice_line if line.invoice_id in kept)
    return fsum(i.freight for i in confirmed)


def counted_units(w: World, p: Params, *, read: str = "final") -> float:
    start, end = span(p)
    total = 0
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        entered = invoice.entry_date if invoice.status in ENTERED else None
        if entered is None or not start <= entered < end:
            continue
        counts = w.counts[line.invoice_line_id]
        if read == "invoiced":
            total += line.qty
        elif read == "all":
            total += sum(c.counted_qty for c in counts)
        elif counts:
            total += max(counts, key=lambda c: c.count_no).counted_qty
    return total


def supplier_params(w: World) -> list[dict[str, str]]:
    return [{"supplier_id": s.supplier_id, "supplier_name": s.name} for s in w.supplier]


def on_time_params(w: World) -> list[dict[str, str]]:
    """Suppliers with enough samples, and a wholly cancelled line due in the window: the case the
    question's trap names."""
    found = []
    for supplier in supplier_params(w):
        params = {**supplier, "days": "180"}
        samples = on_time(w, params)[1]
        if samples >= MIN_SAMPLES and on_time(w, params, cancelled=True)[1] > samples:
            found.append(params)
    return found


def single(w: World) -> list[dict[str, str]]:
    return [{}]


WINDOW = "{alias}.{column} >= DATE '{{start}}' AND {alias}.{column} < DATE '{{end}}'"
ORDER_DATE = WINDOW.format(alias="o", column="order_date")
ENTRY_DATE = WINDOW.format(alias="i", column="entry_date")

TEMPLATES = (
    Template(
        "po_value_month",
        "single_metric",
        "purchasing",
        False,
        "What is the total value of the {orders} placed in {month}?",
        lambda w: months(),
        ("value", "currency"),
        ordered_value,
        "SELECT COALESCE(SUM(CAST(l.qty - l.cancelled_qty AS DOUBLE) * l.unit_price), 0) "
        "FROM purchase_order o "
        f"JOIN po_line l ON l.po_id = o.po_id WHERE NOT l.bonus AND {ORDER_DATE}",
        ("subtract cancelled quantities", "leave bonus lines out"),
        (
            TrapSpec(
                "counted_cancelled",
                "counted cancelled quantities",
                partial(ordered_value, cancelled=True),
            ),
            TrapSpec("counted_bonus", "counted bonus lines", partial(ordered_value, bonus=True)),
        ),
    ),
    Template(
        "invoice_count_month",
        "single_metric",
        "purchasing",
        True,
        "How many {bills} were entered in {month}?",
        lambda w: months(),
        ("count", None),
        entered_invoices,
        "SELECT COUNT(*) FROM supplier_invoice i "
        f"WHERE i.status IN ('posted', 'confirmed') AND {ENTRY_DATE}",
        ("leave deleted invoices out", "count by entry date"),
        (
            TrapSpec(
                "counted_deleted",
                "counted a deleted invoice and its reissue",
                partial(entered_invoices, deleted=True),
            ),
        ),
    ),
    Template(
        "arrived_value_month",
        "cross_domain",
        "purchasing",
        False,
        "What is the value of the goods that {arrived} in {month}?",
        lambda w: months(),
        ("value", "currency"),
        arrived_value,
        "SELECT COALESCE(SUM(CAST(l.qty AS DOUBLE) * l.unit_price), 0) FROM supplier_invoice i "
        "JOIN supplier_invoice_line l ON l.invoice_id = i.invoice_id "
        f"WHERE i.status = 'confirmed' AND NOT l.bonus AND {ENTRY_DATE}",
        ("use the entry date, not the issue date", "only confirmed invoices", "no bonus lines"),
        (
            TrapSpec("issue_date", "used the issue date", partial(arrived_value, on="issue_date")),
            TrapSpec(
                "receipt_fanout",
                "joined invoice lines to warehouse counts and summed each recount again",
                partial(arrived_value, fanout=True),
            ),
        ),
    ),
    Template(
        "lines_in_transit",
        "temporal_state",
        "purchasing",
        True,
        "How many lines of {orders} are in transit today?",
        single,
        ("count", None),
        lines_in_transit,
        "SELECT COUNT(DISTINCT l.po_line_id) FROM purchase_order o "
        "JOIN po_line l ON l.po_id = o.po_id "
        "JOIN supplier_invoice_line il ON il.po_line_id = l.po_line_id "
        "JOIN supplier_invoice i ON i.invoice_id = il.invoice_id "
        "WHERE i.status = 'issued'",
        ("in transit means invoiced and not yet entered",),
        (
            TrapSpec(
                "not_entered",
                "counted every line with nothing entered, invoiced or not",
                partial(lines_in_transit, not_entered=True),
            ),
        ),
    ),
    Template(
        "on_time_rate",
        "glossary",
        "purchasing",
        False,
        "What is the {on_time} of {supplier} {supplier_name} over the last {days} days, "
        "in percent?",
        on_time_params,
        ("value", "percent"),
        on_time_rate,
        """WITH arrival AS (
  SELECT il.po_line_id, MIN(i.entry_date) AS arrived FROM supplier_invoice_line il
  JOIN supplier_invoice i ON i.invoice_id = il.invoice_id
  WHERE i.status = 'confirmed' GROUP BY il.po_line_id),
samples AS (
  SELECT l.promised_date, a.arrived FROM purchase_order o JOIN po_line l ON l.po_id = o.po_id
  LEFT JOIN arrival a ON a.po_line_id = l.po_line_id
  WHERE o.supplier_id = '{supplier_id}' AND o.status = 'confirmed'
  AND l.promised_date <> o.order_date AND l.cancelled_qty < l.qty
  AND date_diff('day', l.promised_date, DATE '{today}') < {days}
  AND l.promised_date <= DATE '{today}'
  AND (a.arrived IS NOT NULL OR l.promised_date < DATE '{today}'))
SELECT 100 * CAST(SUM(CASE WHEN arrived <= promised_date THEN 1 ELSE 0 END) AS DOUBLE) / COUNT(*)
FROM samples""",
        (
            "a promised date equal to the order date is no supplier date",
            "arrival is the entry of the first confirmed invoice of the line",
            "compare with the current promised date",
            "a line pending past its date is late",
        ),
        (
            TrapSpec(
                "original_date",
                "compared with the first promised date",
                partial(on_time_rate, due="first_promised_date"),
            ),
            TrapSpec(
                "counted_cancelled",
                "counted wholly cancelled lines",
                partial(on_time_rate, cancelled=True),
            ),
        ),
    ),
    Template(
        "late_open_lines",
        "dirty_data",
        "purchasing",
        True,
        "How many open lines of {orders} are late today?",
        single,
        ("count", None),
        late_open_lines,
        "SELECT COUNT(*) FROM purchase_order o JOIN po_line l ON l.po_id = o.po_id "
        "WHERE o.status = 'confirmed' AND l.cancelled_qty < l.qty "
        "AND l.promised_date < DATE '{today}' AND l.promised_date <> o.order_date "
        "AND NOT EXISTS (SELECT 1 FROM supplier_invoice_line il "
        "JOIN supplier_invoice i ON i.invoice_id = il.invoice_id "
        "WHERE il.po_line_id = l.po_line_id AND i.status IN ('posted', 'confirmed'))",
        ("a promised date equal to the order date is the system default, not lateness",),
        (
            TrapSpec(
                "default_date_late",
                "took the system default date as a late promise",
                partial(late_open_lines, default_is_late=True),
            ),
        ),
    ),
    Template(
        "freight_month",
        "dirty_data",
        "purchasing",
        False,
        "How much freight came on the {bills} confirmed with entry in {month}?",
        lambda w: months(),
        ("value", "currency"),
        freight,
        "SELECT COALESCE(SUM(i.freight), 0) FROM supplier_invoice i "
        f"WHERE i.status = 'confirmed' AND {ENTRY_DATE}",
        ("freight is on the invoice, once",),
        (
            TrapSpec(
                "freight_per_line",
                "summed the freight each line repeats",
                partial(freight, per_line=True),
            ),
        ),
    ),
    Template(
        "counted_units_month",
        "dirty_data",
        "purchasing",
        True,
        "How many units were counted at the {warehouse} for the {bills} entered in {month}?",
        lambda w: months(),
        ("count", None),
        counted_units,
        "SELECT COALESCE(SUM(c.counted_qty), 0) FROM receipt_count c "
        "JOIN supplier_invoice_line il ON il.invoice_line_id = c.invoice_line_id "
        "JOIN supplier_invoice i ON i.invoice_id = il.invoice_id "
        f"WHERE i.status IN ('posted', 'confirmed') AND {ENTRY_DATE} "
        "AND c.count_no = (SELECT MAX(c2.count_no) FROM receipt_count c2 "
        "WHERE c2.invoice_line_id = c.invoice_line_id)",
        ("a recount replaces the count before it", "counted, not invoiced, quantities"),
        (
            TrapSpec(
                "invoiced_qty",
                "used the invoiced quantity",
                partial(counted_units, read="invoiced"),
            ),
            TrapSpec("every_count", "summed every count", partial(counted_units, read="all")),
        ),
    ),
)
