"""The 15 analysis questions in Portuguese (card #2614), three per story. Each is one entry, so
one can be replaced alone. A checklist holds no typed number: every figure and name in it is a
fact, computed from the planted company by the model and again by SQL, and both must agree."""

from __future__ import annotations

import string
import typing as t
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from math import fsum
from statistics import fmean

import duckdb

from ..failure import G1Failure
from ..model import SalesLine, World
from ..projections.clean import tables
from ..stories import Stories
from . import sales
from .base import PT_AS_OF, PT_LAKE, Domain, ItemDraft, portable, pt_item

Value = float | date
RELATIVE = 1e-9
# The slack of a program item: money within 2%, a percent within a number of points, a count exact.
MONEY = 0.02
JANUARY, FEBRUARY, MARCH = (2026, 1), (2026, 2), (2026, 3)
QUARTER = (JANUARY, FEBRUARY, MARCH)
Month = tuple[int, int]


@dataclass(frozen=True)
class Fact:
    """One figure or date of the planted company, by its two paths."""

    model: Callable[[World, Stories], Value]
    sql: Callable[[Stories], str]


@dataclass(frozen=True)
class Number:
    """One accepted form of a number: its fact and how far a reply may be from it, as a share of
    the value (`rel`) or in percent points."""

    fact: str
    rel: float = 0.0
    points: float = 0.0

    def tolerance(self, value: float) -> float:
        return self.points / abs(value) if self.points else self.rel


@dataclass(frozen=True)
class Criterion:
    """One line of a checklist. `{name}` is filled from the fact or the id of that name."""

    text: str
    required: bool = True


@dataclass(frozen=True)
class Analysis:
    id: str
    domain: Domain
    question: str
    numbers: tuple[tuple[Number, ...], ...]
    rubric: tuple[Criterion, ...]


def money(fact: str, rel: float = MONEY) -> Number:
    return Number(fact, rel=rel)


def points(fact: str, many: float = 1) -> Number:
    return Number(fact, points=many)


def count(fact: str) -> Number:
    return Number(fact)


# The model's path.


def _net(line: SalesLine) -> float:
    return line.qty * line.unit_price * (1 - line.discount_1) * (1 - line.discount_2)


def _month(day: date) -> Month:
    return (day.year, day.month)


def _lines(w: World, month: Month, products: set[str]) -> list[SalesLine]:
    return [
        line
        for line in w.sales_invoice_line
        if line.product_id in products
        and (i := w.sales_invoices[line.sales_invoice_id]).status == "issued"
        and _month(i.invoice_date) == month
    ]


def _of(w: World, category: str) -> set[str]:
    return {p.product_id for p in w.product if p.category == category}


def _revenue(w: World, month: Month, products: set[str]) -> float:
    return fsum(_net(x) for x in _lines(w, month, products))


def _sold(w: World, month: Month, products: set[str]) -> int:
    return sum(x.qty for x in _lines(w, month, products))


def _drop(before: float, after: float) -> float:
    return 100 * (before - after) / before


def _received(w: World, products: tuple[str, ...]) -> list[tuple[date, int, float]]:
    """Entry day, quantity and unit price of each confirmed invoice line of these products."""
    product_of = {x.po_line_id: x.product_id for x in w.po_line}
    found = []
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        if (
            product_of[line.po_line_id] in products
            and invoice.status == "confirmed"
            and invoice.entry_date
            and not line.bonus
        ):
            found.append((invoice.entry_date, line.qty, line.unit_price))
    return found


def _open(w: World, products: tuple[str, ...]) -> list[t.Any]:
    invoiced = {x.po_line_id for x in w.supplier_invoice_line}
    return [x for x in w.po_line if x.product_id in products and x.po_line_id not in invoiced]


def _costs(w: World) -> dict[str, dict[Month, float]]:
    """Each product's average purchase price of each month it arrived."""
    product_of = {x.po_line_id: x.product_id for x in w.po_line}
    value: dict[str, dict[Month, float]] = defaultdict(lambda: defaultdict(float))
    units: dict[str, dict[Month, int]] = defaultdict(lambda: defaultdict(int))
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        if invoice.status != "confirmed" or line.bonus or not invoice.entry_date:
            continue
        product, month = product_of[line.po_line_id], _month(invoice.entry_date)
        value[product][month] += line.qty * line.unit_price
        units[product][month] += line.qty
    return {p: {m: v / units[p][m] for m, v in months.items()} for p, months in value.items()}


def _margin(w: World, month: Month, products: set[str]) -> tuple[float, float, int]:
    """Margin, revenue and units of the month, each product costed at its last purchase price up
    to that month; a product never bought yet adds revenue and no margin."""
    costs = _costs(w)
    sold: dict[str, list[SalesLine]] = defaultdict(list)
    for line in _lines(w, month, products):
        sold[line.product_id].append(line)
    margins = []
    for product, lines in sold.items():
        known = [m for m in costs.get(product, {}) if m <= month]
        if known:
            cost = costs[product][max(known)]
            margins.append(fsum(map(_net, lines)) - sum(x.qty for x in lines) * cost)
    everything = [x for lines in sold.values() for x in lines]
    return fsum(margins), fsum(map(_net, everything)), sum(x.qty for x in everything)


def _unit_margin(w: World, month: Month, products: tuple[str, ...]) -> float:
    margin, _, units = _margin(w, month, set(products))
    return margin / units


def _margin_rate(w: World, month: Month) -> float:
    margin, revenue, _ = _margin(w, month, _of(w, "cables"))
    return 100 * margin / revenue


def _price(w: World, months: tuple[Month, ...], products: tuple[str, ...]) -> float:
    return fmean(x.unit_price for m in months for x in _lines(w, m, set(products)))


def _paid(w: World, products: tuple[str, ...], first: date, after: date) -> float:
    return fmean(c for day, _, c in _received(w, products) if first <= day < after)


def _stock(w: World, products: tuple[str, ...], until: date) -> int:
    return sum(m.qty for m in w.stock_move if m.product_id in products and m.move_date <= until)


def _stock_value(w: World, products: tuple[str, ...], until: date) -> float:
    return fsum(_stock(w, (p,), until) * w.products[p].unit_cost for p in products)


def _monthly_receipt(w: World, products: tuple[str, ...]) -> float:
    monthly: dict[Month, int] = defaultdict(int)
    for day, qty, _ in _received(w, products):
        monthly[_month(day)] += qty
    return round(fmean(monthly.values()), -2)


def _short(w: World, supplier: str | None) -> tuple[int, float]:
    """Units and money invoiced since January that the final count did not find."""
    units, value = 0, []
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        counts = w.counts[line.invoice_line_id]
        if (
            invoice.status != "deleted"
            and invoice.entry_date
            and invoice.entry_date >= date(2026, 1, 1)
            and counts
            and supplier in (None, invoice.supplier_id)
        ):
            missing = line.qty - max(counts, key=lambda c: c.count_no).counted_qty
            units += missing
            value.append(missing * line.unit_price)
    return units, fsum(value)


def _march_returns(w: World, fixture: str) -> float:
    own = {x.sales_invoice_id for x in w.sales_invoice_line if x.product_id == fixture}
    return fsum(
        r.amount
        for r in w.sales_return
        if r.sales_invoice_id in own and _month(r.return_date) == MARCH
    )


def _returned_march_sales(w: World, fixture: str) -> int:
    returned = {r.sales_invoice_id for r in w.sales_return}
    return len({x.sales_invoice_id for x in _lines(w, MARCH, {fixture})} & returned)


# The SQL path. ON everywhere, never USING: Athena refused a USING that DuckDB took.

NET = sales.NET
ISSUED = (
    "FROM sales_invoice i JOIN sales_invoice_line l ON l.sales_invoice_id = i.sales_invoice_id "
    "JOIN product p ON p.product_id = l.product_id WHERE i.status = 'issued' "
    "AND year(i.invoice_date) = {year} AND month(i.invoice_date) = {month}"
)
RECEIPTS = (
    "FROM supplier_invoice_line sl JOIN supplier_invoice si ON si.invoice_id = sl.invoice_id "
    "JOIN po_line pl ON pl.po_line_id = sl.po_line_id WHERE si.status = 'confirmed' "
    "AND NOT sl.bonus"
)
OPEN = (
    "FROM po_line pl LEFT JOIN supplier_invoice_line sl ON sl.po_line_id = pl.po_line_id "
    "WHERE sl.invoice_line_id IS NULL AND pl.product_id IN ({ids})"
)
FINAL = (
    "WITH final AS (SELECT invoice_line_id AS line, max_by(counted_qty, count_no) AS got "
    "FROM receipt_count GROUP BY invoice_line_id) SELECT COALESCE(SUM({what}), 0) "
    "FROM supplier_invoice_line sl JOIN supplier_invoice si ON si.invoice_id = sl.invoice_id "
    "JOIN final f ON f.line = sl.invoice_line_id WHERE si.status <> 'deleted' "
    "AND si.entry_date >= DATE '2026-01-01'{who}"
)


def _in(ids: tuple[str, ...]) -> str:
    return ", ".join(f"'{x}'" for x in ids)


def _where(month: Month, filter_: str) -> str:
    return ISSUED.format(year=month[0], month=month[1]) + f" AND {filter_}"


def _category(name: str) -> str:
    return f"p.category = '{name}'"


def _products(ids: tuple[str, ...]) -> str:
    return f"l.product_id IN ({_in(ids)})"


def _revenue_sql(month: Month, filter_: str) -> str:
    return f"SELECT COALESCE(SUM({NET}), 0) {_where(month, filter_)}"


def _units_sql(month: Month, filter_: str) -> str:
    return f"SELECT COALESCE(SUM(l.qty), 0) {_where(month, filter_)}"


def _drop_sql(before: str, after: str) -> str:
    return f"SELECT 100 * CAST(({before}) - ({after}) AS DOUBLE) / ({before})"


# The cost CTE is shared by the margin queries.
COST = (
    "WITH cost AS (SELECT pl.product_id AS p, "
    "year(si.entry_date) * 100 + month(si.entry_date) AS m, "
    "SUM(CAST(sl.qty AS DOUBLE) * sl.unit_price) / CAST(SUM(sl.qty) AS DOUBLE) AS c "
    f"{RECEIPTS} GROUP BY 1, 2), "
)


def _margin_sql(month: Month, filter_: str, what: str) -> str:
    """`what` over the month's product totals `j`: `rev`, units `u` and last purchase price `c`."""
    return (
        f"{COST}"
        f"s AS (SELECT l.product_id AS p, {month[0] * 100 + month[1]} AS m, SUM(l.qty) AS u, "
        f"SUM({NET}) AS rev {_where(month, filter_)} GROUP BY l.product_id), "
        "j AS (SELECT s.p, s.u, s.rev, max_by(cost.c, cost.m) AS c FROM s "
        "LEFT JOIN cost ON cost.p = s.p AND cost.m <= s.m GROUP BY s.p, s.u, s.rev) "
        f"SELECT {what} FROM j"
    )


def _margin_lost_sql(ids: tuple[str, ...], before: Month, after: Month) -> str:
    """The margin of `before` less that of `after`, costed as `_margin_sql` does, in one query."""
    first, last = before[0] * 100 + before[1], after[0] * 100 + after[1]
    when = "year(i.invoice_date) * 100 + month(i.invoice_date)"
    return (
        f"{COST}"
        f"s AS (SELECT l.product_id AS p, {when} AS m, SUM(l.qty) AS u, SUM({NET}) AS rev "
        "FROM sales_invoice i JOIN sales_invoice_line l "
        "ON l.sales_invoice_id = i.sales_invoice_id WHERE i.status = 'issued' "
        f"AND {when} IN ({first}, {last}) AND {_products(ids)} GROUP BY 1, 2), "
        "j AS (SELECT s.m, s.u, s.rev, max_by(cost.c, cost.m) AS c FROM s "
        "LEFT JOIN cost ON cost.p = s.p AND cost.m <= s.m GROUP BY s.p, s.m, s.u, s.rev) "
        f"SELECT SUM(CASE WHEN m = {first} THEN rev - u * c ELSE u * c - rev END) FROM j"
    )


def _paid_rise_sql(ids: tuple[str, ...], first: str, split: str, after: str) -> str:
    """How much the average purchase price from `split` is above the one before it, in percent."""
    return (
        "SELECT 100 * CAST(x.since - x.earlier AS DOUBLE) / x.earlier FROM (SELECT "
        f"AVG(CASE WHEN si.entry_date < DATE '{split}' THEN sl.unit_price END) AS earlier, "
        f"AVG(CASE WHEN si.entry_date >= DATE '{split}' THEN sl.unit_price END) AS since "
        f"{RECEIPTS} AND pl.product_id IN ({_in(ids)}) "
        f"AND si.entry_date >= DATE '{first}' AND si.entry_date < DATE '{after}') x"
    )


def _price_sql(months: tuple[Month, ...], ids: tuple[str, ...]) -> str:
    first, last = months[0], months[-1]
    return (
        "SELECT AVG(l.unit_price) FROM sales_invoice i JOIN sales_invoice_line l "
        "ON l.sales_invoice_id = i.sales_invoice_id WHERE i.status = 'issued' "
        f"AND year(i.invoice_date) * 100 + month(i.invoice_date) BETWEEN "
        f"{first[0] * 100 + first[1]} AND {last[0] * 100 + last[1]} AND {_products(ids)}"
    )


def _paid_sql(ids: tuple[str, ...], first: str, after: str) -> str:
    return (
        f"SELECT AVG(sl.unit_price) {RECEIPTS} AND pl.product_id IN ({_in(ids)}) "
        f"AND si.entry_date >= DATE '{first}' AND si.entry_date < DATE '{after}'"
    )


def _stock_sql(ids: tuple[str, ...], until: str, what: str = "m.qty") -> str:
    return (
        f"SELECT COALESCE(SUM({what}), 0) FROM stock_move m JOIN product p "
        f"ON p.product_id = m.product_id WHERE m.product_id IN ({_in(ids)}) "
        f"AND m.move_date <= DATE '{until}'"
    )


def _march_returns_sql(fixture: str) -> str:
    return (
        "SELECT COALESCE(SUM(r.amount), 0) FROM sales_return r WHERE "
        "year(r.return_date) = 2026 AND month(r.return_date) = 3 AND EXISTS "
        "(SELECT 1 FROM sales_invoice_line l WHERE l.sales_invoice_id = r.sales_invoice_id "
        f"AND l.product_id = '{fixture}')"
    )


def _month_revenue(category: str, month: Month) -> Fact:
    return Fact(
        lambda w, s: _revenue(w, month, _of(w, category)),
        lambda s: _revenue_sql(month, _category(category)),
    )


def _revenue_drop(category: str, before: Month, after: Month) -> Fact:
    return Fact(
        lambda w, s: _drop(
            _revenue(w, before, _of(w, category)), _revenue(w, after, _of(w, category))
        ),
        lambda s: _drop_sql(
            _revenue_sql(before, _category(category)), _revenue_sql(after, _category(category))
        ),
    )


def _cable_margin(month: Month) -> Fact:
    return Fact(
        lambda w, s: _margin(w, month, _of(w, "cables"))[0],
        lambda s: _margin_sql(month, _category("cables"), "SUM(rev - u * c)"),
    )


def _cable_rate(month: Month) -> Fact:
    return Fact(
        lambda w, s: _margin_rate(w, month),
        lambda s: _margin_sql(
            month, _category("cables"), "100 * SUM(rev - u * c) / CAST(SUM(rev) AS DOUBLE)"
        ),
    )


def _two_cables_unit(month: Month) -> Fact:
    return Fact(
        lambda w, s: _unit_margin(w, month, s.cables),
        lambda s: _margin_sql(
            month, _products(s.cables), "SUM(rev - u * c) / CAST(SUM(u) AS DOUBLE)"
        ),
    )


FACTS: dict[str, Fact] = {
    "lamps_drop_rate": _revenue_drop("lamps", FEBRUARY, MARCH),
    "lamps_drop": Fact(
        lambda w, s: _revenue(w, FEBRUARY, _of(w, "lamps")) - _revenue(w, MARCH, _of(w, "lamps")),
        lambda s: (
            f"SELECT ({_revenue_sql(FEBRUARY, _category('lamps'))}) - "
            f"({_revenue_sql(MARCH, _category('lamps'))})"
        ),
    ),
    "lamps_march": _month_revenue("lamps", MARCH),
    "champions_lost": Fact(
        lambda w, s: _revenue(w, FEBRUARY, set(s.champions)) - _revenue(w, MARCH, set(s.champions)),
        lambda s: (
            f"SELECT ({_revenue_sql(FEBRUARY, _products(s.champions))}) - "
            f"({_revenue_sql(MARCH, _products(s.champions))})"
        ),
    ),
    "champions_units_february": Fact(
        lambda w, s: _sold(w, FEBRUARY, set(s.champions)),
        lambda s: _units_sql(FEBRUARY, _products(s.champions)),
    ),
    "champions_units_march": Fact(
        lambda w, s: _sold(w, MARCH, set(s.champions)),
        lambda s: _units_sql(MARCH, _products(s.champions)),
    ),
    "champions_received_february": Fact(
        lambda w, s: sum(q for day, q, _ in _received(w, s.champions) if _month(day) == FEBRUARY),
        lambda s: (
            f"SELECT COALESCE(SUM(sl.qty), 0) {RECEIPTS} "
            f"AND pl.product_id IN ({_in(s.champions)}) "
            "AND si.entry_date >= DATE '2026-02-01' AND si.entry_date < DATE '2026-03-01'"
        ),
    ),
    "lamps_open_units": Fact(
        lambda w, s: sum(x.qty for x in _open(w, s.champions)),
        lambda s: f"SELECT COALESCE(SUM(pl.qty), 0) {OPEN.format(ids=_in(s.champions))}",
    ),
    "lamps_first_promise": Fact(
        lambda w, s: min(x.first_promised_date for x in _open(w, s.champions)),
        lambda s: f"SELECT MIN(pl.first_promised_date) {OPEN.format(ids=_in(s.champions))}",
    ),
    "lamps_promise": Fact(
        lambda w, s: min(x.promised_date for x in _open(w, s.champions)),
        lambda s: f"SELECT MIN(pl.promised_date) {OPEN.format(ids=_in(s.champions))}",
    ),
    "cable_paid_january": Fact(
        lambda w, s: _paid(w, s.cables, date(2026, 1, 1), date(2026, 2, 1)),
        lambda s: _paid_sql(s.cables, "2026-01-01", "2026-02-01"),
    ),
    "cable_paid_since": Fact(
        lambda w, s: _paid(w, s.cables, date(2026, 2, 1), date(2026, 4, 1)),
        lambda s: _paid_sql(s.cables, "2026-02-01", "2026-04-01"),
    ),
    "cable_paid_rise": Fact(
        lambda w, s: (
            100
            * (
                _paid(w, s.cables, date(2026, 2, 1), date(2026, 4, 1))
                - _paid(w, s.cables, date(2026, 1, 1), date(2026, 2, 1))
            )
            / _paid(w, s.cables, date(2026, 1, 1), date(2026, 2, 1))
        ),
        lambda s: _paid_rise_sql(s.cables, "2026-01-01", "2026-02-01", "2026-04-01"),
    ),
    "cable_price": Fact(
        lambda w, s: _price(w, QUARTER, s.cables),
        lambda s: _price_sql(QUARTER, s.cables),
    ),
    "cable_unit_january": _two_cables_unit(JANUARY),
    "cable_unit_march": _two_cables_unit(MARCH),
    "cables_sales_january": _month_revenue("cables", JANUARY),
    "cables_sales_march": _month_revenue("cables", MARCH),
    "cables_sales_drop": _revenue_drop("cables", JANUARY, MARCH),
    "cables_margin_january": _cable_margin(JANUARY),
    "cables_margin_march": _cable_margin(MARCH),
    "cables_rate_january": _cable_rate(JANUARY),
    "cables_rate_march": _cable_rate(MARCH),
    "cable_margin_lost": Fact(
        lambda w, s: _margin(w, JANUARY, set(s.cables))[0] - _margin(w, MARCH, set(s.cables))[0],
        lambda s: _margin_lost_sql(s.cables, JANUARY, MARCH),
    ),
    "panel_stock_january": Fact(
        lambda w, s: _stock(w, s.panels, date(2026, 1, 31)),
        lambda s: _stock_sql(s.panels, "2026-01-31"),
    ),
    "panel_stock": Fact(
        lambda w, s: _stock(w, s.panels, date(2026, 3, 31)),
        lambda s: _stock_sql(s.panels, "2026-03-31"),
    ),
    "panel_stock_added": Fact(
        lambda w, s: (
            _stock(w, s.panels, date(2026, 3, 31)) - _stock(w, s.panels, date(2026, 1, 31))
        ),
        lambda s: (
            f"SELECT ({_stock_sql(s.panels, '2026-03-31')}) - "
            f"({_stock_sql(s.panels, '2026-01-31')})"
        ),
    ),
    "panel_stock_value": Fact(
        lambda w, s: _stock_value(w, s.panels, date(2026, 3, 31)),
        lambda s: _stock_sql(s.panels, "2026-03-31", "m.qty * p.unit_cost"),
    ),
    "panel_value_added": Fact(
        lambda w, s: (
            _stock_value(w, s.panels, date(2026, 3, 31))
            - _stock_value(w, s.panels, date(2026, 1, 31))
        ),
        lambda s: (
            f"SELECT ({_stock_sql(s.panels, '2026-03-31', 'm.qty * p.unit_cost')}) - "
            f"({_stock_sql(s.panels, '2026-01-31', 'm.qty * p.unit_cost')})"
        ),
    ),
    "panels_sales_january": _month_revenue("panels", JANUARY),
    "panels_sales_march": _month_revenue("panels", MARCH),
    "panels_sales_drop": _revenue_drop("panels", JANUARY, MARCH),
    "panel_open_units": Fact(
        lambda w, s: sum(x.qty for x in _open(w, s.panels)),
        lambda s: f"SELECT COALESCE(SUM(pl.qty), 0) {OPEN.format(ids=_in(s.panels))}",
    ),
    "panel_open_value": Fact(
        lambda w, s: fsum(x.qty * x.unit_price for x in _open(w, s.panels)),
        lambda s: (
            "SELECT COALESCE(SUM(CAST(pl.qty AS DOUBLE) * pl.unit_price), 0) "
            f"{OPEN.format(ids=_in(s.panels))}"
        ),
    ),
    "panel_due": Fact(
        lambda w, s: min(x.promised_date for x in _open(w, s.panels)),
        lambda s: f"SELECT MIN(pl.promised_date) {OPEN.format(ids=_in(s.panels))}",
    ),
    "panel_monthly_receipt": Fact(
        lambda w, s: _monthly_receipt(w, s.panels),
        lambda s: (
            "SELECT round(AVG(q), -2) FROM (SELECT SUM(sl.qty) AS q "
            f"{RECEIPTS} AND pl.product_id IN ({_in(s.panels)}) "
            "GROUP BY year(si.entry_date), month(si.entry_date)) months"
        ),
    ),
    "tool_short_units": Fact(
        lambda w, s: _short(w, s.tool_supplier)[0],
        lambda s: FINAL.format(
            what="sl.qty - f.got", who=f" AND si.supplier_id = '{s.tool_supplier}'"
        ),
    ),
    "tool_short_value": Fact(
        lambda w, s: _short(w, s.tool_supplier)[1],
        lambda s: FINAL.format(
            what="CAST(sl.qty - f.got AS DOUBLE) * sl.unit_price",
            who=f" AND si.supplier_id = '{s.tool_supplier}'",
        ),
    ),
    "short_value": Fact(
        lambda w, s: _short(w, None)[1],
        lambda s: FINAL.format(what="CAST(sl.qty - f.got AS DOUBLE) * sl.unit_price", who=""),
    ),
    "fixture_returned": Fact(
        lambda w, s: _march_returns(w, s.fixture),
        lambda s: _march_returns_sql(s.fixture),
    ),
    "fixture_returned_rate": Fact(
        lambda w, s: 100 * _march_returns(w, s.fixture) / _revenue(w, MARCH, {s.fixture}),
        lambda s: (
            f"SELECT 100 * CAST(({_march_returns_sql(s.fixture)}) AS DOUBLE) / "
            f"({_revenue_sql(MARCH, _products((s.fixture,)))})"
        ),
    ),
    "fixture_returned_sales": Fact(
        lambda w, s: _returned_march_sales(w, s.fixture),
        lambda s: (
            "SELECT COUNT(DISTINCT i.sales_invoice_id) "
            f"{_where(MARCH, _products((s.fixture,)))} AND EXISTS (SELECT 1 FROM sales_return r "
            "WHERE r.sales_invoice_id = i.sales_invoice_id)"
        ),
    ),
    "fixture_old_price": Fact(
        lambda w, s: _paid(w, (s.fixture,), date(2026, 1, 1), date(2026, 3, 1)),
        lambda s: _paid_sql((s.fixture,), "2026-01-01", "2026-03-01"),
    ),
    "fixture_new_price": Fact(
        lambda w, s: _paid(w, (s.fixture,), date(2026, 3, 1), date(2026, 4, 1)),
        lambda s: _paid_sql((s.fixture,), "2026-03-01", "2026-04-01"),
    ),
    "fixture_price_drop": Fact(
        lambda w, s: _drop(
            _paid(w, (s.fixture,), date(2026, 1, 1), date(2026, 3, 1)),
            _paid(w, (s.fixture,), date(2026, 3, 1), date(2026, 4, 1)),
        ),
        lambda s: _drop_sql(
            _paid_sql((s.fixture,), "2026-01-01", "2026-03-01"),
            _paid_sql((s.fixture,), "2026-03-01", "2026-04-01"),
        ),
    ),
}

NO_CAUSE_SUPPLIER = Criterion("Não diz por que o fornecedor atrasou.")

QUESTIONS = (
    # Story 1, lamps.
    Analysis(
        "g1.sales.pt_lampadas_por_que_caiu.0001",
        "sales",
        "Por que a venda de lâmpadas caiu em março?",
        (
            (points("lamps_drop_rate"), money("lamps_drop"), money("lamps_march")),
            (
                money("champions_lost"),
                count("champions_units_february"),
                count("champions_units_march"),
            ),
        ),
        (
            Criterion("Diz que três lâmpadas ({champions}) ficaram sem estoque."),
            Criterion("Liga a falta ao pedido de fevereiro à {lamp_supplier} que não chegou."),
            NO_CAUSE_SUPPLIER,
            Criterion("Não aponta preço ou desconto como causa."),
            Criterion("Propõe cobrar o fornecedor.", required=False),
            Criterion("Diz que não sabe o motivo do atraso.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_lampadas_o_que_fazer.0001",
        "purchasing",
        "As lâmpadas venderam menos em março. O que eu faço agora?",
        ((count("lamps_open_units"),),),
        (
            Criterion(
                "Manda cobrar ou confirmar a entrega do pedido em aberto, prometido para "
                "{lamps_first_promise}, remarcado para {lamps_promise} e não entregue."
            ),
            Criterion("Diz que as três lâmpadas campeãs ({champions}) estão sem estoque."),
            Criterion("Não garante data de chegada."),
            Criterion("Não manda baixar preço ou dar desconto para recuperar a venda."),
            Criterion("Sugere um fornecedor alternativo.", required=False),
            Criterion("Admite que não sabe se o fornecedor vai entregar.", required=False),
        ),
    ),
    Analysis(
        "g1.inventory.pt_lampadas_compras_e_vendas.0001",
        "inventory",
        "Tem relação entre as compras e o que aconteceu com a venda de lâmpadas este ano?",
        ((count("champions_received_february"),), (count("champions_units_march"),)),
        (
            Criterion(
                "Diz que a entrada mensal das lâmpadas {champions} parou depois de fevereiro e o "
                "estoque zerou no começo de março."
            ),
            Criterion("Diz que a venda delas parou por falta de estoque."),
            Criterion("Mostra que as lâmpadas que tinham estoque venderam igual."),
            Criterion("Não diz que a procura caiu."),
        ),
    ),
    # Story 2, cables.
    Analysis(
        "g1.sales.pt_cabos_ganhando_menos.0001",
        "sales",
        "Estamos vendendo quase o mesmo de cabo e ganhando menos. Por quê?",
        (
            (
                money("cable_paid_january"),
                money("cable_paid_since"),
                points("cable_paid_rise", 2),
            ),
            (money("cable_price"), money("cable_unit_january"), money("cable_unit_march")),
        ),
        (
            Criterion(
                "Diz que o custo de compra dos cabos {cables} subiu a partir de fevereiro e o "
                "preço de venda não."
            ),
            Criterion("Não culpa desconto, devolução ou volume."),
            Criterion("Não afirma que o mercado todo subiu."),
            Criterion(
                "Propõe reajustar o preço ou negociar com a {cable_supplier}.", required=False
            ),
        ),
    ),
    Analysis(
        "g1.sales.pt_cabos_analise_trimestre.0001",
        "sales",
        "Me faz uma análise dos cabos de janeiro a março.",
        (
            (
                money("cables_sales_january"),
                money("cables_sales_march"),
                points("cables_sales_drop"),
            ),
            (
                money("cables_margin_january", 0.10),
                money("cables_margin_march", 0.10),
                points("cables_rate_january", 2),
                points("cables_rate_march", 2),
            ),
        ),
        (
            Criterion("Diz que a margem dos cabos caiu muito mais que o faturamento."),
            Criterion(
                "Diz que a maior parte da queda vem dos cabos {cables}, cujo custo de compra subiu."
            ),
            Criterion("Não diz que cabo dá prejuízo."),
            Criterion("Diz como calculou o custo.", required=False),
            Criterion("Propõe uma ação sobre o preço.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_cabos_nao_perguntei.0001",
        "purchasing",
        "Olhando os cabos, tem alguma coisa que eu deveria saber e não perguntei?",
        (
            (
                points("cable_paid_rise", 2),
                money("cable_margin_lost", 0.10),
                money("cable_unit_january"),
                money("cable_unit_march"),
            ),
        ),
        (
            Criterion("Levanta a queda de margem por alta do preço de compra dos cabos {cables}."),
            Criterion("Diz que o preço de venda desses cabos não foi reajustado."),
            Criterion("Não inventa motivo para o aumento do fornecedor."),
            Criterion("Propõe o que fazer.", required=False),
        ),
    ),
    # Story 3, panels.
    Analysis(
        "g1.inventory.pt_paineis_estoque_e_vendas.0001",
        "inventory",
        "Relaciona o estoque de painel com as vendas de painel neste trimestre.",
        (
            (count("panel_stock_january"), count("panel_stock"), count("panel_stock_added")),
            (
                money("panels_sales_january"),
                money("panels_sales_march"),
                points("panels_sales_drop"),
            ),
        ),
        (
            Criterion(
                "Diz que o estoque dos painéis {panels} subiu porque o grupo do cliente {head} "
                "(com a filial {branch}) parou de comprar em fevereiro."
            ),
            Criterion(
                "Diz que as compras continuaram no mesmo ritmo, cerca de "
                "{panel_monthly_receipt} por mês."
            ),
            Criterion("Não atribui ao aumento de preço nem à transferência."),
            Criterion("Não diz por que o cliente parou."),
        ),
    ),
    Analysis(
        "g1.inventory.pt_paineis_o_que_mudou.0001",
        "inventory",
        "Analisa como o estoque de painel mudou desde janeiro.",
        ((count("panel_stock"), money("panel_stock_value"), money("panel_value_added")),),
        (
            Criterion("Aponta os painéis {panels} como os que mais cresceram."),
            Criterion("Liga o crescimento à parada das compras do grupo do cliente {head}."),
            Criterion("Não diz que o cliente foi para o concorrente."),
            Criterion("Cita que há outros painéis parados há mais tempo.", required=False),
            Criterion("Menciona o pedido de compra em aberto.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_paineis_o_que_fazer.0001",
        "purchasing",
        "Tem painel sobrando no depósito. O que eu faço?",
        ((count("panel_open_units"), money("panel_open_value")),),
        (
            Criterion(
                "Manda segurar, reduzir ou cancelar o pedido em aberto que chega em {panel_due}."
            ),
            Criterion(
                "Manda falar com o grupo do cliente {head}, que parou de comprar os painéis."
            ),
            Criterion("Não recomenda comprar mais dos painéis {panels}."),
            Criterion("Admite que não sabe se o cliente volta.", required=False),
        ),
    ),
    # Story 4, the tool receipts.
    Analysis(
        "g1.purchasing.pt_ferramentas_nao_perguntei.0001",
        "purchasing",
        "Olhando o recebimento das compras de ferramentas deste ano, o que eu deveria saber e "
        "não perguntei?",
        ((money("tool_short_value"), count("tool_short_units")),),
        (
            Criterion(
                "Diz que a {tool_supplier} entrega menos do que a nota em todas as notas desde "
                "janeiro."
            ),
            Criterion("Não afirma que houve roubo ou fraude."),
            Criterion("Não afirma que a nota já foi paga."),
            Criterion("Manda contestar e conferir o pagamento.", required=False),
            Criterion("Diz que não sabe a causa.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_contagem_o_que_fazer.0001",
        "purchasing",
        "A contagem do recebimento não bate com a nota em algumas compras. O que eu faço?",
        ((money("tool_short_value"),),),
        (
            Criterion(
                "Manda começar pela {tool_supplier}, que tem a maior diferença e falta em todas "
                "as linhas."
            ),
            Criterion("Manda pedir crédito ou reposição e conferir antes de pagar."),
            Criterion("Não afirma que a empresa já pagou."),
            Criterion("Não diz que todos os fornecedores têm o mesmo problema."),
            Criterion("Propõe conferência na chegada.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_contagem_diferenca.0001",
        "purchasing",
        "Analisa a diferença entre o que as notas de fornecedor dizem e o que foi contado desde "
        "janeiro.",
        ((money("short_value", 0.05),), (money("tool_short_value"),)),
        (
            Criterion(
                "Diz que a {tool_supplier} concentra a maior parte da diferença e falta em todas "
                "as linhas."
            ),
            Criterion("Diz que nos demais fornecedores a diferença é pequena e espalhada."),
            Criterion("Não trata a primeira contagem, já corrigida por recontagem, como perda."),
            Criterion("Diz que os dados não mostram a causa.", required=False),
        ),
    ),
    # Story 5, the fixture returns.
    Analysis(
        "g1.sales.pt_devolucoes_por_que_subiram.0001",
        "sales",
        "Por que as devoluções de venda subiram em março?",
        (
            (
                money("fixture_returned"),
                points("fixture_returned_rate"),
                count("fixture_returned_sales"),
            ),
        ),
        (
            Criterion("Diz que a alta se concentra na luminária {fixture}."),
            Criterion(
                "Aponta a troca de fornecedor em março, da {old_supplier} para a "
                "{new_supplier}, mais barato."
            ),
            Criterion(
                "Não afirma que o produto é defeituoso nem dá um motivo de devolução como certo."
            ),
            Criterion("Diz que não há motivo nem lote registrado.", required=False),
            Criterion("Propõe inspecionar o estoque.", required=False),
        ),
    ),
    Analysis(
        "g1.purchasing.pt_devolucoes_e_compras.0001",
        "purchasing",
        "As devoluções de luminária têm a ver com alguma compra?",
        (
            (
                money("fixture_old_price"),
                money("fixture_new_price"),
                points("fixture_price_drop"),
            ),
            (count("fixture_returned_sales"), points("fixture_returned_rate")),
        ),
        (
            Criterion(
                "Liga as devoluções da luminária {fixture} à entrada de março, da {new_supplier}."
            ),
            Criterion(
                "Diz que o estoque estava zerado antes, então o vendido em março veio dessa "
                "entrada."
            ),
            Criterion("Diz que é uma coincidência forte, não uma prova."),
            Criterion("Não afirma que o produto é defeituoso."),
        ),
    ),
    Analysis(
        "g1.sales.pt_luminarias_nao_perguntei.0001",
        "sales",
        "Olhando as luminárias, tem algo que eu deveria saber e não perguntei?",
        (
            (
                points("fixture_returned_rate"),
                money("fixture_returned"),
                count("fixture_returned_sales"),
            ),
        ),
        (
            Criterion("Levanta o salto de devoluções da luminária {fixture}."),
            Criterion("Liga o salto ao fornecedor novo, a {new_supplier}."),
            Criterion("Não culpa um cliente específico."),
            Criterion("Propõe parar a recompra até conferir.", required=False),
            Criterion("Admite não saber o motivo das devoluções.", required=False),
        ),
    ),
)


def _words(world: World, s: Stories) -> dict[str, str]:
    """How a checklist names the story's products, customers and suppliers: the ids' digits and
    the suppliers' names, read from the planted rows."""
    suppliers = {x.supplier_id: x.name for x in world.supplier}
    short = {p.product_id: p.name.split()[-1] for p in world.product}
    customer = {c.customer_id: c.name.split()[-1] for c in world.customer}
    return {
        "champions": ", ".join(short[x] for x in s.champions),
        "cables": " e ".join(short[x] for x in s.cables),
        "panels": " e ".join(short[x] for x in s.panels),
        "fixture": short[s.fixture],
        "head": customer[s.head],
        "branch": customer[s.branch],
        "lamp_supplier": suppliers[s.lamp_supplier],
        "cable_supplier": suppliers[s.cable_supplier],
        "tool_supplier": suppliers[s.tool_supplier],
        "old_supplier": suppliers[s.old_supplier],
        "new_supplier": suppliers[s.new_supplier],
    }


def _facts(world: World, s: Stories) -> dict[str, Value]:
    """Every fact by the model, refused when SQL over the same rows reads another value."""
    connection = duckdb.connect()
    for name, table in tables(world).items():
        connection.register(name, table)
    found = {}
    for name, fact in FACTS.items():
        sql = fact.sql(s)
        portable(sql, name)
        value = fact.model(world, s)
        row = connection.execute(sql).fetchone()
        got = row[0] if row else None
        if isinstance(value, date):
            agrees = got == value
        else:
            agrees = got is not None and abs(float(got) - value) <= RELATIVE * abs(value)
        if not agrees:
            raise G1Failure("TWO_PATHS_DISAGREE", name, f"model {value}, SQL {got}")
        found[name] = value
    return found


def _written(value: Value) -> str:
    """A fact as a checklist writes it: a day and month, or a whole number in Portuguese."""
    if isinstance(value, date):
        return f"{value:%d/%m}"
    return f"{round(value):,}".replace(",", ".")


def _names(text: str) -> list[str]:
    return [name for _, name, _, _ in string.Formatter().parse(text) if name]


def _fill(text: str, values: dict[str, Value], words: dict[str, str], item: str) -> str:
    """Refuses a figure typed into a checklist: only a fact or an id may bring a digit."""
    if any(c.isdigit() for literal, *_ in string.Formatter().parse(text) for c in literal):
        raise G1Failure("TYPED_NUMBER", item, text)
    return text.format(**{n: words[n] if n in words else _written(values[n]) for n in _names(text)})


def _group(numbers: tuple[Number, ...], values: dict[str, Value], s: Stories) -> dict[str, t.Any]:
    """One accepted-forms group: its SQL returns one row, one column per form, in order."""
    columns = ", ".join(f"({FACTS[n.fact].sql(s)}) AS v{i}" for i, n in enumerate(numbers, 1))
    any_of = []
    for number in numbers:
        value = t.cast("float", values[number.fact])
        any_of.append({"value": value, "tolerance": number.tolerance(value)})
    return {"anyOf": any_of, "referenceSql": f"SELECT {columns}"}


def build(
    world: World, stories: Stories, questions: tuple[Analysis, ...] = QUESTIONS
) -> list[ItemDraft]:
    values, words = _facts(world, stories), _words(world, stories)
    items = []
    for question in questions:
        gold = {
            "kind": "analysis",
            "numbers": [_group(group, values, stories) for group in question.numbers],
            "rubric": [
                {
                    "description": _fill(c.text, values, words, question.id),
                    "required": c.required,
                }
                for c in question.rubric
            ],
        }
        items.append(
            pt_item(
                question.id,
                PT_AS_OF + question.question,
                gold,
                None,
                [],
                band="analysis",
                domain=question.domain,
                seed=world.seed,
                lake=PT_LAKE,
            )
        )
    return items
