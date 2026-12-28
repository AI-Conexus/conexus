"""Version 3: the frozen company plus the rows of five stories, each with one cause the data can
prove (card #2614). Quantities and days come from a random stream of their own, so no earlier row
shifts; the cause is not drawn, and `check_stories` refuses a company where it does not hold."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date, timedelta
from random import Random
from statistics import fmean

from .failure import G1Failure
from .model import (
    START,
    TERRITORIES,
    TODAY,
    Customer,
    InvoiceLine,
    MoveKind,
    PoLine,
    Product,
    PurchaseOrder,
    ReceiptCount,
    SalesInvoice,
    SalesLine,
    SalesOrder,
    SalesReturn,
    StockMove,
    Supplier,
    SupplierInvoice,
    TerritorySpan,
    Transfer,
    World,
)

MONTHS = ((2025, 10), (2025, 11), (2025, 12), (2026, 1), (2026, 2), (2026, 3))
# The lamp order that never arrives, and the two dates its supplier gave.
ORDERED = date(2026, 2, 2)
FIRST_PROMISE = date(2026, 2, 20)
PROMISE = date(2026, 3, 25)
# The panel order still to arrive.
PANEL_DUE = date(2026, 4, 6)


@dataclass(frozen=True)
class Stories:
    """Which rows of the planted company belong to which story: ids continue the base company's."""

    lamp_supplier: str
    champions: tuple[str, ...]
    other_lamps: tuple[str, ...]
    cable_supplier: str
    cables: tuple[str, ...]
    panel_supplier: str
    panels: tuple[str, ...]
    head: str
    branch: str
    tool_supplier: str
    tools: tuple[str, ...]
    old_supplier: str
    new_supplier: str
    fixture: str
    walk_ins: tuple[str, ...]

    @property
    def group(self) -> tuple[str, str]:
        return (self.head, self.branch)

    @property
    def products(self) -> tuple[str, ...]:
        return (
            *self.champions,
            *self.other_lamps,
            *self.cables,
            *self.panels,
            *self.tools,
            self.fixture,
        )

    @classmethod
    def after(cls, base: World) -> Stories:
        supplier = [f"S{len(base.supplier) + n:04d}" for n in range(1, 7)]
        product = [f"P{len(base.product) + n:05d}" for n in range(1, 13)]
        customer = [f"C{len(base.customer) + n:05d}" for n in range(1, 23)]
        return cls(
            lamp_supplier=supplier[0],
            champions=tuple(product[0:3]),
            other_lamps=tuple(product[3:5]),
            cable_supplier=supplier[1],
            cables=tuple(product[5:7]),
            panel_supplier=supplier[2],
            panels=tuple(product[7:9]),
            walk_ins=tuple(customer[:20]),
            head=customer[20],
            branch=customer[21],
            tool_supplier=supplier[3],
            tools=tuple(product[9:11]),
            old_supplier=supplier[4],
            new_supplier=supplier[5],
            fixture=product[11],
        )


class _Plant:
    """The rows one planting appends, numbered after the base company's."""

    def __init__(self, base: World) -> None:
        self.base = base
        self.rng = Random(f"{base.seed}:plant")
        self.suppliers: list[Supplier] = []
        self.products: list[Product] = []
        self.customers: list[Customer] = []
        self.spans: list[TerritorySpan] = []
        self.orders: list[PurchaseOrder] = []
        self.po_lines: list[PoLine] = []
        self.invoices: list[SupplierInvoice] = []
        self.invoice_lines: list[InvoiceLine] = []
        self.counts: list[ReceiptCount] = []
        self.sales_orders: list[SalesOrder] = []
        self.sales: list[SalesInvoice] = []
        self.sales_lines: list[SalesLine] = []
        self.returns: list[SalesReturn] = []
        self.transfers: list[Transfer] = []
        self.moves: list[StockMove] = []
        self.on_hand: dict[str, int] = defaultdict(int)

    # Draws. Every quantity, day and price a planted row holds comes from here.
    def around(self, value: float, spread: float) -> int:
        return round(value * self.rng.uniform(1 - spread, 1 + spread))

    def money(self, value: float, spread: float = 0.015) -> float:
        return round(value * self.rng.uniform(1 - spread, 1 + spread), 2)

    def day(self, year: int, month: int, first: int, last: int) -> date:
        return date(year, month, self.rng.randint(first, last))

    def days(self, year: int, month: int, first: int, last: int, many: int) -> list[date]:
        return sorted(self.day(year, month, first, last) for _ in range(many))

    def parts(self, total: int, many: int) -> list[int]:
        """`total` units split into `many` uneven positive quantities."""
        weights = [self.rng.uniform(0.6, 1.4) for _ in range(many)]
        out = [max(1, int(total * w / sum(weights))) for w in weights]
        out[-1] += total - sum(out)
        return out

    def lead(self, entry: date) -> date:
        return entry - timedelta(self.rng.randint(10, 16))

    # Rows.
    def supplier(self, supplier_id: str) -> str:
        self.suppliers.append(Supplier(supplier_id, f"Firm {supplier_id[1:]}", None))
        return supplier_id

    def product(self, product_id: str, category: str, supplier: str, cost: float) -> None:
        name = f"Product {product_id[1:]}"
        self.products.append(Product(product_id, name, category, supplier, cost))

    def customer(self, customer_id: str, territory: str, parent: str | None = None) -> None:
        self.customers.append(Customer(customer_id, f"Customer {customer_id[1:]}", parent))
        since = START - timedelta(365)
        self.spans.append(TerritorySpan(customer_id, territory, since, None))

    def move(
        self, day: date, product: str, kind: MoveKind, qty: int, transfer: str | None = None
    ) -> None:
        move_id = f"M{len(self.base.stock_move) + len(self.moves) + 1:07d}"
        self.moves.append(StockMove(move_id, day, product, "W1", kind, qty, transfer))
        self.on_hand[product] += qty

    def order(
        self, supplier: str, day: date, lines: list[tuple[str, int, float, date, date]]
    ) -> list[PoLine]:
        po_id = f"PO{len(self.base.purchase_order) + len(self.orders) + 1:06d}"
        self.orders.append(PurchaseOrder(po_id, supplier, day, "confirmed"))
        made = []
        for product, qty, price, first, promised in lines:
            line_id = f"PL{len(self.base.po_line) + len(self.po_lines) + 1:07d}"
            line = PoLine(line_id, po_id, product, qty, price, False, first, promised, 0)
            self.po_lines.append(line)
            made.append(line)
        return made

    def buy(
        self,
        supplier: str,
        ordered: date,
        entry: date,
        lines: list[tuple[str, int, float]],
        counted: int | None = None,
    ) -> None:
        """An order, its confirmed invoice and the receipt count, all received on `entry`."""
        made = self.order(supplier, ordered, [(p, q, c, entry, entry) for p, q, c in lines])
        invoice_id = f"SI{len(self.base.supplier_invoice) + len(self.invoices) + 1:06d}"
        issued = entry - timedelta(2)
        self.invoices.append(
            SupplierInvoice(invoice_id, supplier, issued, entry, entry, "confirmed", None, 0.0)
        )
        for line in made:
            line_id = f"SL{len(self.base.supplier_invoice_line) + len(self.invoice_lines) + 1:07d}"
            self.invoice_lines.append(
                InvoiceLine(
                    line_id, invoice_id, line.po_line_id, line.qty, line.unit_price, False, 0.0
                )
            )
            got = line.qty if counted is None else counted
            count_id = f"RC{len(self.base.receipt_count) + len(self.counts) + 1:07d}"
            self.counts.append(ReceiptCount(count_id, line_id, "W1", entry, 1, got))
            self.move(entry, line.product_id, "purchase_in", got)

    def sell(
        self,
        customer: str,
        day: date,
        product: str,
        qty: int,
        price: float,
        discount: float = 0.0,
    ) -> tuple[str, float]:
        order_id = f"SO{len(self.base.sales_order) + len(self.sales_orders) + 1:06d}"
        invoice_id = f"SV{len(self.base.sales_invoice) + len(self.sales) + 1:06d}"
        line_id = f"SVL{len(self.base.sales_invoice_line) + len(self.sales_lines) + 1:07d}"
        self.sales_orders.append(SalesOrder(order_id, None, customer, day, "open"))
        self.sales.append(SalesInvoice(invoice_id, order_id, customer, day, "issued"))
        self.sales_lines.append(SalesLine(line_id, invoice_id, product, qty, price, discount, 0.0))
        self.move(day, product, "sale_out", -qty)
        return invoice_id, round(qty * price * (1 - discount), 2)

    def give_back(self, invoice_id: str, day: date, amount: float) -> None:
        return_id = f"SR{len(self.base.sales_return) + len(self.returns) + 1:05d}"
        self.returns.append(SalesReturn(return_id, invoice_id, day, amount))

    def world(self) -> World:
        base = self.base
        return replace(
            base,
            supplier=base.supplier + tuple(self.suppliers),
            product=base.product + tuple(self.products),
            customer=base.customer + tuple(self.customers),
            customer_territory=base.customer_territory + tuple(self.spans),
            purchase_order=base.purchase_order + tuple(self.orders),
            po_line=base.po_line + tuple(self.po_lines),
            supplier_invoice=base.supplier_invoice + tuple(self.invoices),
            supplier_invoice_line=base.supplier_invoice_line + tuple(self.invoice_lines),
            receipt_count=base.receipt_count + tuple(self.counts),
            sales_order=base.sales_order + tuple(self.sales_orders),
            sales_invoice=base.sales_invoice + tuple(self.sales),
            sales_invoice_line=base.sales_invoice_line + tuple(self.sales_lines),
            sales_return=base.sales_return + tuple(self.returns),
            transfer=base.transfer + tuple(self.transfers),
            stock_move=base.stock_move + tuple(self.moves),
        )


def _lamps(p: _Plant, s: Stories) -> None:
    """Three champion lamps run out early in March: the February order did not arrive."""
    supplier = p.supplier(s.lamp_supplier)
    for product in s.champions:
        p.product(product, "lamps", supplier, 40.0)
        p.move(START, product, "opening", p.around(110, 0.2))
    for product in s.other_lamps:
        p.product(product, "lamps", supplier, 30.0)
        p.move(START, product, "opening", p.around(1500, 0.1))
    for year, month in MONTHS:
        discount = 0.05 if month == 3 else 0.10
        if month != 3:
            entry = p.day(year, month, 2, 4)
            p.buy(
                supplier,
                p.lead(entry),
                entry,
                [(x, p.around(750, 0.08), p.money(40.0)) for x in s.champions],
            )
        for product in s.champions:
            if month == 3:
                quantities = p.parts(p.on_hand[product], 3)
                for number, qty in zip((2, 3, 4), quantities, strict=True):
                    buyer = p.rng.choice(s.walk_ins)
                    p.sell(buyer, date(year, month, number), product, qty, 64.0, discount)
                continue
            many = p.rng.randint(12, 17)
            days = p.days(year, month, 6, 27, many)
            quantities = p.parts(p.on_hand[product] - p.around(105, 0.25), many)
            for day, qty in zip(days, quantities, strict=True):
                buyer = p.rng.choice(s.walk_ins)
                p.sell(buyer, day, product, qty, p.money(64.0), discount)
        for product in s.other_lamps:
            many = p.rng.randint(3, 5)
            days = p.days(year, month, 3, 28, many)
            quantities = p.parts(p.around(160, 0.06), many)
            for day, qty in zip(days, quantities, strict=True):
                buyer = p.rng.choice(s.walk_ins)
                p.sell(buyer, day, product, qty, p.money(48.0), discount)
    p.order(
        supplier,
        ORDERED,
        [(x, p.around(750, 0.05), p.money(40.0), FIRST_PROMISE, PROMISE) for x in s.champions],
    )


def _cables(p: _Plant, s: Stories) -> None:
    """The supplier of two cables raises the price from February; the sale price stays."""
    supplier = p.supplier(s.cable_supplier)
    for product in s.cables:
        p.product(product, "cables", supplier, 100.0)
    for year, month in MONTHS:
        cost = 118.0 if (year, month) >= (2026, 2) else 100.0
        entry = p.day(year, month, 2, 4)
        p.buy(
            supplier,
            p.lead(entry),
            entry,
            [(x, p.around(600, 0.02), p.money(cost, 0.004)) for x in s.cables],
        )
        for position, product in enumerate(s.cables):
            many = p.rng.randint(17, 23)
            days = p.days(year, month, 6, 27, many)
            quantities = p.parts(p.on_hand[product], many)
            returned = set(p.rng.sample(range(many), 3)) if (month, position) == (3, 0) else set()
            for index, (day, qty) in enumerate(zip(days, quantities, strict=True)):
                buyer = p.rng.choice(s.walk_ins)
                invoice, amount = p.sell(buyer, day, product, qty, p.money(135.0, 0.008))
                if index in returned:
                    p.give_back(invoice, date(2026, 3, 28), p.money(amount * 0.2))


def _panel_cost(base: World) -> float:
    """The planted panels' cost: enough for their stock to grow by more value than any other
    panel's did since January."""
    rises = [
        (_balance(base, x.product_id, TODAY) - _balance(base, x.product_id, date(2026, 1, 31)))
        * x.unit_cost
        for x in base.product
        if x.category == "panels"
    ]
    return max(200.0, float(math.ceil(1.5 * max(rises, default=0) / 1000)))


def _tool_cost(base: World) -> float:
    """The planted tools' cost: enough for their shortfall (about 120 units) to be over three
    times any other supplier's."""
    return max(150.0, float(math.ceil(3.3 * max(_shortfall(base).values(), default=0) / 110)))


def _panels(p: _Plant, s: Stories) -> None:
    """Two panels pile up: one customer group stops buying after January, purchases go on."""
    supplier = p.supplier(s.panel_supplier)
    cost = _panel_cost(p.base)
    p.customer(s.head, "north")
    p.customer(s.branch, "north", s.head)
    for product in s.panels:
        p.product(product, "panels", supplier, cost)
        p.move(START, product, "opening", p.around(60, 0.3))
    for year, month in MONTHS:
        entry = p.day(year, month, 2, 4)
        p.buy(
            supplier,
            p.lead(entry),
            entry,
            [(x, p.around(540, 0.07), p.money(cost)) for x in s.panels],
        )
        price = cost * (1.352 if (year, month) >= (2026, 2) else 1.3)
        for product in s.panels:
            for day in p.days(year, month, 8, 27, p.rng.randint(2, 3)):
                buyer = p.rng.choice(s.walk_ins)
                p.sell(buyer, day, product, p.rng.randint(8, 18), p.money(price, 0.01))
            if (year, month) > (2026, 1):
                continue
            many = p.rng.randint(3, 5)
            days = p.days(year, month, 6, 28, many)
            quantities = p.parts(p.on_hand[product] - p.around(50, 0.3), many)
            for day, qty in zip(days, quantities, strict=True):
                buyer = p.rng.choice(s.group)
                p.sell(buyer, day, product, qty, p.money(price, 0.01))
    p.order(
        supplier,
        date(2026, 3, 12),
        [(x, p.around(540, 0.07), p.money(cost), PANEL_DUE, PANEL_DUE) for x in s.panels],
    )
    transfer_id = f"T{len(p.base.transfer) + 1:05d}"
    qty = p.rng.randint(6, 14)
    shipped = date(2026, 3, 24)
    p.transfers.append(Transfer(transfer_id, s.panels[0], "W1", "W2", qty, shipped, None))
    p.move(shipped, s.panels[0], "transfer_out", -qty, transfer_id)


def _tools(p: _Plant, s: Stories) -> None:
    """One supplier's receipts count short, every receipt since January."""
    supplier = p.supplier(s.tool_supplier)
    cost = _tool_cost(p.base)
    for product in s.tools:
        p.product(product, "tools", supplier, cost)
        p.move(START, product, "opening", p.around(100, 0.2))
    for year, month in MONTHS:
        entry = p.day(year, month, 2, 4)
        ordered = p.lead(entry)
        for product in s.tools:
            qty = p.around(200, 0.12)
            short = round(qty * p.rng.uniform(0.07, 0.13)) if (year, month) >= (2026, 1) else 0
            p.buy(supplier, ordered, entry, [(product, qty, p.money(cost))], qty - short)
            many = p.rng.randint(7, 11)
            days = p.days(year, month, 7, 27, many)
            quantities = p.parts(p.around(175, 0.08), many)
            for day, sold in zip(days, quantities, strict=True):
                p.sell(p.rng.choice(s.walk_ins), day, product, sold, p.money(cost * 1.5))


def _fixture(p: _Plant, s: Stories) -> None:
    """A fixture moves to a cheaper supplier with the March receipt; its returns jump."""
    old, new = p.supplier(s.old_supplier), p.supplier(s.new_supplier)
    p.product(s.fixture, "fixtures", old, 80.0)
    bought: list[int] = []
    rates: list[float] = []
    for year, month in MONTHS:
        moved = (year, month) >= (2026, 3)
        supplier, cost = (new, 70.0) if moved else (old, 80.0)
        entry = p.day(year, month, 2, 4)
        # March sells less than January and February, so more sales cannot explain the returns.
        qty = p.around(min(bought[-2:]) * 0.96, 0.02) if moved else p.around(600, 0.08)
        bought.append(qty)
        p.buy(supplier, p.lead(entry), entry, [(s.fixture, qty, p.money(cost))])
        many = p.rng.randint(18, 23)
        if moved:
            fewest = math.ceil(3 * max(rates[-2:]) * many)
            returned = set(p.rng.sample(range(many), p.rng.randint(max(7, fewest), 9)))
        else:
            returned = set(p.rng.sample(range(many), p.rng.randint(1, 2)))
        rates.append(len(returned) / many)
        days = p.days(year, month, 5, 25, many)
        # Some of March's lot stays on the shelf, so the new supplier's receipt is still in stock.
        left = p.around(40, 0.2) if moved else 0
        quantities = p.parts(p.on_hand[s.fixture] - left, many)
        for index, (day, sold) in enumerate(zip(days, quantities, strict=True)):
            buyer = s.walk_ins[(index * 3 + month) % len(s.walk_ins)]
            discount = 0.05 if month == 3 else 0.0
            invoice, amount = p.sell(buyer, day, s.fixture, sold, p.money(120.0, 0.01), discount)
            if index not in returned:
                continue
            back = p.day(2026, 3, 26, 30) if moved else day + timedelta(p.rng.randint(1, 3))
            p.give_back(invoice, back, amount)


def plant(base: World) -> tuple[World, Stories]:
    """Version 3 of the company: every row of `base`, unchanged, then the five stories' rows."""
    rows, stories = _Plant(base), Stories.after(base)
    for index, customer in enumerate(stories.walk_ins):
        rows.customer(customer, TERRITORIES[index % len(TERRITORIES)])
    for story in (_lamps, _cables, _panels, _tools, _fixture):
        story(rows, stories)
    world = rows.world()
    check_stories(world, stories)
    return world, stories


def _sold(w: World, products: tuple[str, ...], month: tuple[int, int]) -> list[SalesLine]:
    return [
        line
        for line in w.sales_invoice_line
        if line.product_id in products
        and (i := w.sales_invoices[line.sales_invoice_id]).status == "issued"
        and (i.invoice_date.year, i.invoice_date.month) == month
    ]


def _units(w: World, products: tuple[str, ...], month: tuple[int, int]) -> int:
    return sum(line.qty for line in _sold(w, products, month))


def _value(lines: list[SalesLine]) -> float:
    return sum(x.qty * x.unit_price * (1 - x.discount_1) * (1 - x.discount_2) for x in lines)


def _received(w: World, products: tuple[str, ...]) -> list[tuple[date, InvoiceLine, str]]:
    """Each confirmed invoice line of these products: its entry day and its product."""
    product_of = {x.po_line_id: x.product_id for x in w.po_line}
    found = []
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        product = product_of[line.po_line_id]
        if product in products and invoice.status == "confirmed" and invoice.entry_date:
            found.append((invoice.entry_date, line, product))
    return found


def _balance(w: World, product: str, until: date) -> int:
    return sum(m.qty for m in w.stock_move if m.product_id == product and m.move_date <= until)


def _shortfall(w: World) -> dict[str, float]:
    """What each supplier invoiced since January and the final count did not find, in money."""
    found: dict[str, float] = defaultdict(float)
    for line in w.supplier_invoice_line:
        invoice = w.invoices[line.invoice_id]
        if invoice.status == "deleted" or not invoice.entry_date:
            continue
        if invoice.entry_date < date(2026, 1, 1) or not (counts := w.counts[line.invoice_line_id]):
            continue
        got = max(counts, key=lambda c: c.count_no).counted_qty
        found[invoice.supplier_id] += (line.qty - got) * line.unit_price
    return found


def _no_negative_balance(w: World, s: Stories) -> bool:
    balance: dict[tuple[str, str], int] = defaultdict(int)
    planted = [m for m in w.stock_move if m.product_id in s.products]
    for move in sorted(planted, key=lambda m: (m.move_date, -m.qty)):
        balance[move.product_id, move.warehouse_id] += move.qty
        if balance[move.product_id, move.warehouse_id] < 0:
            return False
    return True


def _lamps_hold(w: World, s: Stories) -> bool:
    order_lines = {x.po_line_id for x in w.po_line if x.product_id in s.champions}
    open_order = {
        x.po_line_id
        for x in w.po_line
        if x.po_line_id in order_lines and w.orders[x.po_id].order_date == ORDERED
    }
    invoiced = {x.po_line_id for x in w.supplier_invoice_line}
    others = [_units(w, s.other_lamps, month) for month in ((2026, 2), (2026, 3))]
    return (
        len(open_order) == len(s.champions)
        and not open_order & invoiced
        and all(_balance(w, x, date(2026, 3, 7)) == 0 for x in s.champions)
        and abs(others[1] - others[0]) <= 0.15 * others[0]
    )


def _cables_hold(w: World, s: Stories) -> bool:
    received = _received(w, s.cables)
    january = fmean(x.unit_price for day, x, _ in received if (day.year, day.month) == (2026, 1))
    since = fmean(x.unit_price for day, x, _ in received if day >= date(2026, 2, 1))
    months = ((2026, 1), (2026, 2), (2026, 3))
    prices = [fmean(x.unit_price for x in _sold(w, s.cables, m)) for m in months]
    units = [_units(w, s.cables, m) for m in months]
    cable_invoices = {x.sales_invoice_id for x in w.sales_invoice_line if x.product_id in s.cables}
    returned = sum(r.amount for r in w.sales_return if r.sales_invoice_id in cable_invoices)
    margin_lost = (since - january) * units[2]
    return (
        1.14 <= since / january <= 1.19
        and all(abs(price - 135) <= 1.35 for price in prices)
        and all(abs(x - units[0]) <= 0.05 * units[0] for x in units)
        and returned < 0.25 * margin_lost
        and all(x.discount_1 == 0 for m in months for x in _sold(w, s.cables, m))
    )


def _panels_hold(w: World, s: Stories) -> bool:
    before = [x for m in ((2025, 11), (2025, 12), (2026, 1)) for x in _sold(w, s.panels, m)]
    group = sum(
        x.qty for x in before if w.sales_invoices[x.sales_invoice_id].customer_id in s.group
    )
    later = [x for m in ((2026, 2), (2026, 3)) for x in _sold(w, s.panels, m)]
    stopped = all(w.sales_invoices[x.sales_invoice_id].customer_id not in s.group for x in later)
    monthly: dict[tuple[int, int], int] = defaultdict(int)
    for day, line, _ in _received(w, s.panels):
        monthly[day.year, day.month] += line.qty
    usual = fmean(monthly.values())
    added = {
        p.product_id: (
            _balance(w, p.product_id, TODAY) - _balance(w, p.product_id, date(2026, 1, 31))
        )
        * p.unit_cost
        for p in w.product
        if p.category == "panels"
    }
    top = sorted(added, key=lambda x: -added[x])[: len(s.panels)]
    in_transit = sum(t.qty for t in w.transfer if t.product_id in s.panels and not t.arrival_date)
    return (
        group >= 0.8 * sum(x.qty for x in before)
        and stopped
        and all(abs(x - usual) <= 0.1 * usual for x in monthly.values())
        and set(top) == set(s.panels)
        and in_transit <= 0.01 * sum(_balance(w, x, TODAY) for x in s.panels)
    )


def _tools_hold(w: World, s: Stories) -> bool:
    short = all(
        max(w.counts[line.invoice_line_id], key=lambda c: c.count_no).counted_qty < line.qty
        for day, line, _ in _received(w, s.tools)
        if day >= date(2026, 1, 1)
    )
    lost = _shortfall(w)
    others = max(v for k, v in lost.items() if k != s.tool_supplier)
    return short and lost[s.tool_supplier] >= 3 * others


def _fixture_holds(w: World, s: Stories) -> bool:
    receipt = min(day for day, _, _ in _received(w, (s.fixture,)) if day >= date(2026, 3, 1))
    rates, values, buyers = [], [], set[str]()
    returned = {r.sales_invoice_id for r in w.sales_return}
    for month in ((2026, 1), (2026, 2), (2026, 3)):
        lines = _sold(w, (s.fixture,), month)
        back = [x for x in lines if x.sales_invoice_id in returned]
        rates.append(len(back) / len(lines))
        values.append(_value(lines))
        if month == (2026, 3):
            buyers = {w.sales_invoices[x.sales_invoice_id].customer_id for x in back}
    return (
        _balance(w, s.fixture, receipt - timedelta(1)) == 0
        and rates[2] >= 3 * max(rates[:2])
        and values[2] < min(values[:2])
        and len(buyers) >= 3
    )


INVARIANTS: dict[str, Callable[[World, Stories], bool]] = {
    "stock_below_zero": _no_negative_balance,
    "lamps": _lamps_hold,
    "cables": _cables_hold,
    "panels": _panels_hold,
    "tools": _tools_hold,
    "fixture": _fixture_holds,
}


def check_stories(world: World, stories: Stories) -> None:
    """Refuses a company where a story's cause or the refutation of its false lead does not hold."""
    for name, holds in INVARIANTS.items():
        if not holds(world, stories):
            raise G1Failure("STORY_INVARIANT", name, f"does not hold at seed {world.seed}")
