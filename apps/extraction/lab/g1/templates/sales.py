"""Sales: revenue net of discounts and returns, by customer group and by territory over time."""

from __future__ import annotations

from datetime import date
from functools import partial
from math import fsum

from ..model import TERRITORIES, SalesLine, World
from .base import Params, Template, TrapSpec, months, quarters, span

NET = "CAST(l.qty AS DOUBLE) * l.unit_price * (1 - l.discount_1) * (1 - l.discount_2)"
INVOICED = (
    "SELECT COALESCE(SUM({net}), 0) FROM sales_invoice i "
    "JOIN sales_invoice_line l ON l.sales_invoice_id = i.sales_invoice_id {join}"
    "WHERE i.status = 'issued' AND i.invoice_date >= DATE '{{start}}' "
    "AND i.invoice_date < DATE '{{end}}'{where}"
)
RETURNED = (
    "SELECT COALESCE(SUM(r.amount), 0) FROM sales_return r "
    "JOIN sales_invoice i ON i.sales_invoice_id = r.sales_invoice_id {join}"
    "WHERE r.return_date >= DATE '{{start}}' AND r.return_date < DATE '{{end}}'{where}"
)
GROUP = (
    "JOIN customer c ON c.customer_id = i.customer_id ",
    " AND '{group}' IN (c.customer_id, c.parent_id)",
)
AREA = (
    "JOIN customer_territory t ON t.customer_id = i.customer_id AND {day} >= t.valid_from "
    "AND (t.valid_to IS NULL OR {day} < t.valid_to) ",
    " AND t.territory = '{territory}'",
)


def _net(line: SalesLine) -> float:
    return line.qty * line.unit_price * (1 - line.discount_1) * (1 - line.discount_2)


def _revenue_sql(join: tuple[str, str] = ("", "")) -> str:
    sold = INVOICED.format(net=NET, join=join[0].format(day="i.invoice_date"), where=join[1])
    back = RETURNED.format(join=join[0].format(day="r.return_date"), where=join[1])
    return f"SELECT ({sold}) - ({back})"


def revenue(
    w: World,
    p: Params,
    *,
    cancelled: bool = False,
    returns: bool = True,
    territory_now: bool = False,
    branches: bool = True,
) -> float:
    start, end = span(p)
    group, area = p.get("group"), p.get("territory")

    def kept(customer_id: str, day: date) -> bool:
        if group is not None:
            parent = w.customers[customer_id].parent_id
            if customer_id != group and not (branches and parent == group):
                return False
        if area is not None:
            now = w.current_territory[customer_id]
            return (now if territory_now else w.territory_on(customer_id, day)) == area
        return True

    sold = fsum(
        _net(line)
        for line in w.sales_invoice_line
        if (i := w.sales_invoices[line.sales_invoice_id]).status == "issued" or cancelled
        if start <= i.invoice_date < end and kept(i.customer_id, i.invoice_date)
    )
    back = fsum(
        r.amount
        for r in w.sales_return
        if start <= r.return_date < end
        and kept(w.sales_invoices[r.sales_invoice_id].customer_id, r.return_date)
    )
    return sold - back if returns else sold


def discount(w: World, p: Params, *, additive: bool = False) -> float:
    start, end = span(p)
    return fsum(
        line.qty
        * line.unit_price
        * (
            line.discount_1 + line.discount_2
            if additive
            else 1 - (1 - line.discount_1) * (1 - line.discount_2)
        )
        for line in w.sales_invoice_line
        if (i := w.sales_invoices[line.sales_invoice_id]).status == "issued"
        and start <= i.invoice_date < end
    )


def converted_quotes(w: World, p: Params, *, by_status: bool = False) -> float:
    start, end = span(p)
    ordered = {o.quote_id for o in w.sales_order if o.quote_id}
    return sum(
        1
        for q in w.quote
        if start <= q.quote_date < end
        and (q.status == "won" if by_status else q.quote_id in ordered)
    )


def groups(w: World) -> list[dict[str, str]]:
    """Groups whose branches bought in the quarter: the question names head office and branches."""
    found = []
    for quarter in quarters():
        start, end = span(quarter)
        buying = {
            w.customers[i.customer_id].parent_id
            for i in w.sales_invoice
            if i.status == "issued" and start <= i.invoice_date < end
        }
        heads = sorted(head for head in buying if head)
        found += [{**quarter, "group": h, "group_name": w.customers[h].name} for h in heads]
    return found


def territories(w: World) -> list[dict[str, str]]:
    """Territories a customer moved into or out of during the quarter the question asks about."""
    quarter = quarters()[1]
    start, end = span(quarter)
    moved = {
        s.territory for s in w.customer_territory if s.valid_to and start <= s.valid_to < end
    } | {s.territory for s in w.customer_territory if start < s.valid_from < end}
    return [{**quarter, "territory": t} for t in TERRITORIES if t in moved]


TEMPLATES = (
    Template(
        "net_sales_month",
        "single_metric",
        "sales",
        True,
        "What were our {revenue} in {month}?",
        lambda w: months(),
        ("value", "currency"),
        revenue,
        _revenue_sql(),
        ("leave cancelled invoices out", "subtract returns on their return date"),
        (
            TrapSpec(
                "counted_cancelled", "counted cancelled invoices", partial(revenue, cancelled=True)
            ),
            TrapSpec(
                "ignored_returns", "did not subtract returns", partial(revenue, returns=False)
            ),
        ),
    ),
    Template(
        "customer_group_quarter",
        "cross_domain",
        "sales",
        False,
        "What were the {revenue} to the customer group of {group_name}, head office and "
        "branches, in {quarter}?",
        groups,
        ("value", "currency"),
        revenue,
        _revenue_sql(GROUP),
        ("a customer group is the head office and its branches",),
        (
            TrapSpec(
                "head_office_only",
                "read only the head office",
                partial(revenue, branches=False),
            ),
        ),
    ),
    Template(
        "territory_quarter",
        "temporal_state",
        "sales",
        True,
        "What were the {revenue} of the {territory} territory in {quarter}?",
        territories,
        ("value", "currency"),
        revenue,
        _revenue_sql(AREA),
        ("a sale belongs to the customer's territory on the day of the sale",),
        (
            TrapSpec(
                "current_territory",
                "used each customer's territory of today",
                partial(revenue, territory_now=True),
            ),
        ),
    ),
    Template(
        "quote_conversion_quarter",
        "glossary",
        "sales",
        False,
        "How many {quotes} from {quarter} {converted}?",
        lambda w: quarters(),
        ("count", None),
        converted_quotes,
        "SELECT COUNT(*) FROM quote q WHERE q.quote_date >= DATE '{start}' "
        "AND q.quote_date < DATE '{end}' "
        "AND EXISTS (SELECT 1 FROM sales_order o WHERE o.quote_id = q.quote_id)",
        ("a quote converted only when a sales order names it",),
        (
            TrapSpec(
                "won_status", "trusted the quote status", partial(converted_quotes, by_status=True)
            ),
        ),
    ),
    Template(
        "discount_month",
        "dirty_data",
        "sales",
        True,
        "How much discount did we give on the invoices of {month}?",
        lambda w: months(),
        ("value", "currency"),
        discount,
        "SELECT COALESCE(SUM(CAST(l.qty AS DOUBLE) * l.unit_price * "
        "(1 - (1 - l.discount_1) * (1 - l.discount_2))), 0) FROM sales_invoice i "
        "JOIN sales_invoice_line l ON l.sales_invoice_id = i.sales_invoice_id "
        "WHERE i.status = 'issued' AND i.invoice_date >= DATE '{start}' "
        "AND i.invoice_date < DATE '{end}'",
        ("the second discount applies on what the first one left",),
        (TrapSpec("additive_discount", "added the two rates", partial(discount, additive=True)),),
    ),
)
