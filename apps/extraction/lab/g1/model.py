"""The canonical synthetic company of G1: data only, no SQL. It owns every gold value (code C26).

Every rate below is a generator parameter, generic, from no real company (security S40). The
clock is the fixed `TODAY`, never the wall clock, so one seed always gives one company.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from functools import cached_property
from random import Random
from typing import Literal

TODAY = date(2026, 3, 31)
# History starts a quarter before the first month a question asks about, so that month has the
# whole flow (orders, invoices, recounts) and not only its first weeks.
START = date(2025, 7, 1)
CATEGORIES = ("cables", "fixtures", "lamps", "panels", "switches", "tools")
TERRITORIES = ("north", "south", "east", "west", "center")
WarehouseKind = Literal["resale", "showroom", "damaged", "repair"]
WAREHOUSES: tuple[tuple[str, WarehouseKind], ...] = (
    ("W1", "resale"),
    ("W2", "resale"),
    ("W3", "resale"),
    ("W4", "showroom"),
    ("W5", "damaged"),
    ("W6", "repair"),
)


@dataclass(frozen=True)
class Rules:
    unconfirmed_order: float = 0.08
    default_promise: float = 0.10
    repromise: float = 0.30
    full_cancel: float = 0.06
    partial_cancel: float = 0.07
    bonus: float = 0.05
    merged_orders: float = 0.12
    split_order: float = 0.20
    reissue: float = 0.06
    freight: float = 0.6
    divergence: float = 0.06
    recount: float = 0.05
    branch: float = 0.25
    territory_change: float = 0.15
    conversion: float = 0.45
    won_without_order: float = 0.10
    cancelled_order: float = 0.04
    cancelled_invoice: float = 0.04
    sales_return: float = 0.08
    second_discount: float = 0.4
    consumed_reservation: float = 0.5


@dataclass(frozen=True)
class Scale:
    suppliers: int
    products: int
    purchase_orders: int
    customers: int
    quotes: int
    direct_orders: int
    transfers: int
    adjustments: int
    reservations: int


SCALES = {
    "small": Scale(30, 120, 2000, 150, 1000, 1500, 400, 300, 200),
    "large": Scale(300, 3000, 80000, 6000, 50000, 70000, 20000, 15000, 10000),
}

OrderStatus = Literal["confirmed", "unconfirmed"]
InvoiceStatus = Literal["issued", "posted", "confirmed", "deleted"]
QuoteStatus = Literal["open", "won", "lost"]
MoveKind = Literal[
    "opening", "purchase_in", "sale_out", "transfer_out", "transfer_in", "adjustment"
]


@dataclass(frozen=True)
class Supplier:
    supplier_id: str
    name: str
    parent_id: str | None


@dataclass(frozen=True)
class Product:
    product_id: str
    name: str
    category: str
    main_supplier_id: str
    unit_cost: float


@dataclass(frozen=True)
class Warehouse:
    warehouse_id: str
    name: str
    kind: WarehouseKind


@dataclass(frozen=True)
class PurchaseOrder:
    po_id: str
    supplier_id: str
    order_date: date
    status: OrderStatus


@dataclass(frozen=True)
class PoLine:
    po_line_id: str
    po_id: str
    product_id: str
    qty: int
    unit_price: float
    bonus: bool
    first_promised_date: date
    promised_date: date
    cancelled_qty: int


@dataclass(frozen=True)
class SupplierInvoice:
    invoice_id: str
    supplier_id: str
    issue_date: date
    entry_date: date | None
    confirmed_date: date | None
    status: InvoiceStatus
    reissue_of: str | None
    freight: float


@dataclass(frozen=True)
class InvoiceLine:
    """`freight` is the invoice's freight as the source system repeats it on every line."""

    invoice_line_id: str
    invoice_id: str
    po_line_id: str
    qty: int
    unit_price: float
    bonus: bool
    freight: float


@dataclass(frozen=True)
class ReceiptCount:
    count_id: str
    invoice_line_id: str
    warehouse_id: str
    count_date: date
    count_no: int
    counted_qty: int


@dataclass(frozen=True)
class Customer:
    customer_id: str
    name: str
    parent_id: str | None


@dataclass(frozen=True)
class TerritorySpan:
    customer_id: str
    territory: str
    valid_from: date
    valid_to: date | None


@dataclass(frozen=True)
class Quote:
    quote_id: str
    customer_id: str
    quote_date: date
    status: QuoteStatus
    amount: float


@dataclass(frozen=True)
class SalesOrder:
    order_id: str
    quote_id: str | None
    customer_id: str
    order_date: date
    status: Literal["open", "cancelled"]


@dataclass(frozen=True)
class SalesInvoice:
    sales_invoice_id: str
    order_id: str
    customer_id: str
    invoice_date: date
    status: Literal["issued", "cancelled"]


@dataclass(frozen=True)
class SalesLine:
    line_id: str
    sales_invoice_id: str
    product_id: str
    qty: int
    unit_price: float
    discount_1: float
    discount_2: float


@dataclass(frozen=True)
class SalesReturn:
    return_id: str
    sales_invoice_id: str
    return_date: date
    amount: float


@dataclass(frozen=True)
class Transfer:
    transfer_id: str
    product_id: str
    from_warehouse_id: str
    to_warehouse_id: str
    qty: int
    ship_date: date
    arrival_date: date | None


@dataclass(frozen=True)
class StockMove:
    move_id: str
    move_date: date
    product_id: str
    warehouse_id: str
    kind: MoveKind
    qty: int
    transfer_id: str | None


@dataclass(frozen=True)
class Reservation:
    reservation_id: str
    product_id: str
    warehouse_id: str
    qty: int
    status: Literal["open", "consumed"]


@dataclass(frozen=True)
class World:
    seed: int
    supplier: tuple[Supplier, ...]
    product: tuple[Product, ...]
    warehouse: tuple[Warehouse, ...]
    purchase_order: tuple[PurchaseOrder, ...]
    po_line: tuple[PoLine, ...]
    supplier_invoice: tuple[SupplierInvoice, ...]
    supplier_invoice_line: tuple[InvoiceLine, ...]
    receipt_count: tuple[ReceiptCount, ...]
    customer: tuple[Customer, ...]
    customer_territory: tuple[TerritorySpan, ...]
    quote: tuple[Quote, ...]
    sales_order: tuple[SalesOrder, ...]
    sales_invoice: tuple[SalesInvoice, ...]
    sales_invoice_line: tuple[SalesLine, ...]
    sales_return: tuple[SalesReturn, ...]
    transfer: tuple[Transfer, ...]
    stock_move: tuple[StockMove, ...]
    reservation: tuple[Reservation, ...]

    @cached_property
    def orders(self) -> dict[str, PurchaseOrder]:
        return {o.po_id: o for o in self.purchase_order}

    @cached_property
    def invoices(self) -> dict[str, SupplierInvoice]:
        return {i.invoice_id: i for i in self.supplier_invoice}

    @cached_property
    def products(self) -> dict[str, Product]:
        return {p.product_id: p for p in self.product}

    @cached_property
    def kinds(self) -> dict[str, WarehouseKind]:
        return {w.warehouse_id: w.kind for w in self.warehouse}

    @cached_property
    def customers(self) -> dict[str, Customer]:
        return {c.customer_id: c for c in self.customer}

    @cached_property
    def sales_invoices(self) -> dict[str, SalesInvoice]:
        return {i.sales_invoice_id: i for i in self.sales_invoice}

    @cached_property
    def invoiced_lines(self) -> dict[str, list[tuple[InvoiceLine, SupplierInvoice]]]:
        """Each purchase order line's invoice lines, with their invoice."""
        found = defaultdict(list)
        for line in self.supplier_invoice_line:
            found[line.po_line_id].append((line, self.invoices[line.invoice_id]))
        return found

    @cached_property
    def counts(self) -> dict[str, list[ReceiptCount]]:
        found = defaultdict(list)
        for count in self.receipt_count:
            found[count.invoice_line_id].append(count)
        return found

    @cached_property
    def spans(self) -> dict[str, list[TerritorySpan]]:
        found = defaultdict(list)
        for span in self.customer_territory:
            found[span.customer_id].append(span)
        return found

    def territory_on(self, customer_id: str, day: date) -> str:
        for span in self.spans[customer_id]:
            if span.valid_from <= day and (span.valid_to is None or day < span.valid_to):
                return span.territory
        raise LookupError(customer_id)

    @cached_property
    def current_territory(self) -> dict[str, str]:
        return {s.customer_id: s.territory for s in self.customer_territory if s.valid_to is None}


def _day(rng: Random, start: date = START, end: date = TODAY) -> date:
    return start + timedelta(days=rng.randrange((end - start).days + 1))


def _money(value: float) -> float:
    return round(value, 2)


def build_world(seed: int, scale: str | Scale = "small", rules: Rules = Rules()) -> World:
    size = SCALES[scale] if isinstance(scale, str) else scale
    rng = Random(seed)
    r = rules
    suppliers: list[Supplier] = []
    for n in range(1, size.suppliers + 1):
        parent = suppliers[rng.randrange(len(suppliers))].supplier_id if n > 3 else None
        branch = parent is not None and rng.random() < r.branch / 2
        suppliers.append(Supplier(f"S{n:04d}", f"Firm {n:04d}", parent if branch else None))
    products = tuple(
        Product(
            f"P{n:05d}",
            f"Product {n:05d}",
            CATEGORIES[rng.randrange(len(CATEGORIES))],
            suppliers[rng.randrange(len(suppliers))].supplier_id,
            _money(rng.uniform(2, 400)),
        )
        for n in range(1, size.products + 1)
    )
    by_supplier = defaultdict(list)
    for p in products:
        by_supplier[p.main_supplier_id].append(p)
    warehouses = tuple(Warehouse(wid, f"Warehouse {wid}", kind) for wid, kind in WAREHOUSES)
    resale = [w.warehouse_id for w in warehouses if w.kind == "resale"]

    orders: list[PurchaseOrder] = []
    lines: list[PoLine] = []
    for n in range(1, size.purchase_orders + 1):
        supplier = suppliers[rng.randrange(len(suppliers))].supplier_id
        ordered = _day(rng)
        status: OrderStatus = "unconfirmed" if rng.random() < r.unconfirmed_order else "confirmed"
        orders.append(PurchaseOrder(f"PO{n:06d}", supplier, ordered, status))
        own = by_supplier[supplier] or list(products)
        for _ in range(rng.randint(1, 5)):
            product = own[rng.randrange(len(own))] if rng.random() < 0.85 else rng.choice(products)
            qty = rng.randint(5, 60)
            first = ordered
            if rng.random() >= r.default_promise:
                first = ordered + timedelta(days=rng.randint(7, 35))
            promised = first
            if first != ordered and rng.random() < r.repromise:
                promised = first + timedelta(days=rng.randint(3, 25))
            u = rng.random()
            cancelled = qty if u < r.full_cancel else 0
            if r.full_cancel <= u < r.full_cancel + r.partial_cancel:
                cancelled = rng.randint(1, qty - 1)
            price = _money(product.unit_cost * rng.uniform(0.9, 1.1))
            lines.append(
                PoLine(
                    f"PL{len(lines) + 1:07d}",
                    orders[-1].po_id,
                    product.product_id,
                    qty,
                    price,
                    rng.random() < r.bonus,
                    first,
                    promised,
                    cancelled,
                )
            )
    purchasing = _supplier_invoices(rng, r, orders, lines, resale)
    sales = _sales(rng, r, size, products)
    product_of = {line.po_line_id: line.product_id for line in lines}
    invoiced = {line.invoice_line_id: product_of[line.po_line_id] for line in purchasing[1]}
    final = {count.invoice_line_id: count for count in purchasing[2]}
    entered = [(c.count_date, invoiced[k], c.warehouse_id, c.counted_qty) for k, c in final.items()]
    issued = {i.sales_invoice_id for i in sales[4] if i.status == "issued"}
    dates = {i.sales_invoice_id: i.invoice_date for i in sales[4]}
    sold = [
        (dates[s.sales_invoice_id], s.product_id, s.qty)
        for s in sales[5]
        if s.sales_invoice_id in issued
    ]
    stock = _stock(rng, size, products, warehouses, entered, sold, r)
    customers, spans, quotes, sales_orders, sales_invoices, sales_lines, returns = sales
    return World(
        seed,
        tuple(suppliers),
        products,
        warehouses,
        tuple(orders),
        tuple(lines),
        *purchasing,
        customers,
        spans,
        quotes,
        sales_orders,
        sales_invoices,
        sales_lines,
        returns,
        *stock,
    )


def _supplier_invoices(
    rng: Random, r: Rules, orders: list[PurchaseOrder], lines: list[PoLine], resale: list[str]
) -> tuple[tuple[SupplierInvoice, ...], tuple[InvoiceLine, ...], tuple[ReceiptCount, ...]]:
    lines_of = defaultdict(list)
    for line in lines:
        lines_of[line.po_id].append(line)
    groups: list[list[PurchaseOrder]] = []
    for order in sorted(orders, key=lambda o: (o.supplier_id, o.order_date, o.po_id)):
        if order.status != "confirmed":
            continue
        last = groups[-1][-1] if groups else None
        if last and last.supplier_id == order.supplier_id and rng.random() < r.merged_orders:
            groups[-1].append(order)
        else:
            groups.append([order])
    invoices: list[SupplierInvoice] = []
    invoice_lines: list[InvoiceLine] = []
    counts: list[ReceiptCount] = []

    def issue(supplier: str, issued: date, parts: list[tuple[PoLine, int]]) -> None:
        freight = _money(rng.uniform(20, 400)) if rng.random() < r.freight else 0.0
        entry = issued + timedelta(days=rng.randint(1, 8))
        versions: list[tuple[date, InvoiceStatus | None]] = [(entry, None)]
        if entry <= TODAY and rng.random() < r.reissue:
            versions = [(entry, "deleted"), (entry + timedelta(days=rng.randint(2, 6)), None)]
        replaced = None
        for entered, deleted in versions:
            iid = f"SI{len(invoices) + 1:06d}"
            confirmed = entered + timedelta(days=rng.randint(0, 4))
            status: InvoiceStatus = deleted or (
                "issued" if entered > TODAY else "posted" if confirmed > TODAY else "confirmed"
            )
            invoices.append(
                SupplierInvoice(
                    iid,
                    supplier,
                    issued,
                    entered if entered <= TODAY else None,
                    confirmed if status == "confirmed" else None,
                    status,
                    replaced,
                    freight,
                )
            )
            replaced = iid
            for line, qty in parts:
                lid = f"SL{len(invoice_lines) + 1:07d}"
                invoice_lines.append(
                    InvoiceLine(
                        lid, iid, line.po_line_id, qty, line.unit_price, line.bonus, freight
                    )
                )
                if status in ("posted", "confirmed"):
                    _count(rng, r, counts, lid, rng.choice(resale), entered, qty)

    for group in groups:
        parts = [
            (line, line.qty - line.cancelled_qty)
            for order in group
            for line in lines_of[order.po_id]
            if line.qty > line.cancelled_qty
        ]
        if not parts:
            continue
        # A supplier moves a date because the delivery moves: a re-promised line sets the due date.
        moved = [
            line.promised_date
            for line, _ in parts
            if line.promised_date != line.first_promised_date
        ]
        dates = [max(line.promised_date, group[0].order_date + timedelta(10)) for line, _ in parts]
        due = max(moved) if moved else min(dates)
        issued = due + timedelta(days=rng.randint(-10, 3))
        if issued > TODAY:
            continue
        if rng.random() < r.split_order and any(qty > 1 for _, qty in parts):
            first = [(line, (qty + 1) // 2) for line, qty in parts]
            rest = [(line, qty // 2) for line, qty in parts if qty // 2 > 0]
            issue(group[0].supplier_id, issued, first)
            later = issued + timedelta(days=rng.randint(5, 20))
            if later <= TODAY:
                issue(group[0].supplier_id, later, rest)
        else:
            issue(group[0].supplier_id, issued, parts)
    return tuple(invoices), tuple(invoice_lines), tuple(counts)


def _count(
    rng: Random,
    r: Rules,
    counts: list[ReceiptCount],
    line_id: str,
    warehouse: str,
    entered: date,
    qty: int,
) -> None:
    counted = qty
    if rng.random() < r.divergence:
        counted = max(0, qty - rng.randint(1, 3))
    day = entered + timedelta(days=rng.randint(0, 1))
    tallies = [counted]
    if rng.random() < r.recount:
        tallies = [counted + rng.randint(1, 4), counted]
    for number, tally in enumerate(tallies, 1):
        if day > TODAY:
            return
        counts.append(
            ReceiptCount(f"RC{len(counts) + 1:07d}", line_id, warehouse, day, number, tally)
        )
        day += timedelta(days=rng.randint(1, 2))


def _sales(
    rng: Random, r: Rules, size: Scale, products: tuple[Product, ...]
) -> tuple[
    tuple[Customer, ...],
    tuple[TerritorySpan, ...],
    tuple[Quote, ...],
    tuple[SalesOrder, ...],
    tuple[SalesInvoice, ...],
    tuple[SalesLine, ...],
    tuple[SalesReturn, ...],
]:
    customers: list[Customer] = []
    spans: list[TerritorySpan] = []
    for n in range(1, size.customers + 1):
        heads = [c.customer_id for c in customers if c.parent_id is None]
        parent = rng.choice(heads) if heads and rng.random() < r.branch else None
        cid = f"C{n:05d}"
        customers.append(Customer(cid, f"Customer {n:05d}", parent))
        home = rng.choice(TERRITORIES)
        if rng.random() < r.territory_change:
            moved = date(2026, 2, 1) + timedelta(days=rng.randrange(28))
            spans.append(TerritorySpan(cid, home, START - timedelta(365), moved))
            new = rng.choice([t for t in TERRITORIES if t != home])
            spans.append(TerritorySpan(cid, new, moved, None))
        else:
            spans.append(TerritorySpan(cid, home, START - timedelta(365), None))
    quotes: list[Quote] = []
    orders: list[SalesOrder] = []
    for n in range(1, size.quotes + 1):
        customer = rng.choice(customers).customer_id
        quoted = _day(rng)
        converted = rng.random() < r.conversion and quoted < TODAY
        status: QuoteStatus = "lost" if rng.random() < 0.5 else "open"
        if converted or rng.random() < r.won_without_order:
            status = "won"
        quotes.append(Quote(f"Q{n:06d}", customer, quoted, status, _money(rng.uniform(100, 9000))))
        if converted:
            ordered = quoted + timedelta(days=rng.randint(1, 20))
            orders.append(
                SalesOrder("", quotes[-1].quote_id, customer, min(ordered, TODAY), "open")
            )
    for _ in range(size.direct_orders):
        orders.append(SalesOrder("", None, rng.choice(customers).customer_id, _day(rng), "open"))
    orders.sort(key=lambda o: (o.order_date, o.customer_id, o.quote_id or ""))
    numbered = []
    invoices: list[SalesInvoice] = []
    lines: list[SalesLine] = []
    returns: list[SalesReturn] = []
    for n, order in enumerate(orders, 1):
        cancelled = rng.random() < r.cancelled_order
        oid = f"SO{n:06d}"
        numbered.append(
            SalesOrder(
                oid,
                order.quote_id,
                order.customer_id,
                order.order_date,
                "cancelled" if cancelled else "open",
            )
        )
        invoiced = order.order_date + timedelta(days=rng.randint(0, 5))
        if cancelled or invoiced > TODAY:
            continue
        billed: Literal["issued", "cancelled"] = "issued"
        if rng.random() < r.cancelled_invoice:
            billed = "cancelled"
        iid = f"SV{len(invoices) + 1:06d}"
        invoices.append(SalesInvoice(iid, oid, order.customer_id, invoiced, billed))
        net = 0.0
        for _ in range(rng.randint(1, 4)):
            product = rng.choice(products)
            qty = rng.randint(1, 20)
            price = _money(product.unit_cost * rng.uniform(1.2, 1.8))
            first = rng.choice((0.0, 0.0, 0.1, 0.15, 0.2))
            second = rng.choice((0.05, 0.1)) if rng.random() < r.second_discount else 0.0
            lines.append(
                SalesLine(
                    f"SVL{len(lines) + 1:07d}", iid, product.product_id, qty, price, first, second
                )
            )
            net += qty * price * (1 - first) * (1 - second)
        returned = invoiced + timedelta(days=rng.randint(3, 40))
        if billed == "issued" and returned <= TODAY and rng.random() < r.sales_return:
            amount = _money(net * rng.uniform(0.1, 0.6))
            returns.append(SalesReturn(f"SR{len(returns) + 1:05d}", iid, returned, amount))
    return (
        tuple(customers),
        tuple(spans),
        tuple(quotes),
        tuple(numbered),
        tuple(invoices),
        tuple(lines),
        tuple(returns),
    )


def _stock(
    rng: Random,
    size: Scale,
    products: tuple[Product, ...],
    warehouses: tuple[Warehouse, ...],
    entered: list[tuple[date, str, str, int]],
    sold: list[tuple[date, str, int]],
    r: Rules,
) -> tuple[tuple[Transfer, ...], tuple[StockMove, ...], tuple[Reservation, ...]]:
    ids = [w.warehouse_id for w in warehouses]
    resale = [w.warehouse_id for w in warehouses if w.kind == "resale"]
    moves: list[tuple[date, str, str, MoveKind, int, str | None]] = [
        (START, p.product_id, w, "opening", rng.randint(20, 200), None)
        for p in products
        for w in resale
    ]
    moves += [(day, product, w, "purchase_in", qty, None) for day, product, w, qty in entered]
    moves += [
        (day, product, rng.choice(resale), "sale_out", -qty, None) for day, product, qty in sold
    ]
    transfers: list[Transfer] = []
    for n in range(1, size.transfers + 1):
        product = rng.choice(products).product_id
        source = rng.choice(resale) if rng.random() < 0.75 else rng.choice(ids)
        target = rng.choice([w for w in ids if w != source])
        shipped = _day(rng)
        arrived = shipped + timedelta(days=rng.randint(2, 9))
        qty = rng.randint(1, 15)
        tid = f"T{n:05d}"
        landed = arrived if arrived <= TODAY else None
        transfers.append(Transfer(tid, product, source, target, qty, shipped, landed))
        moves.append((shipped, product, source, "transfer_out", -qty, tid))
        if landed:
            moves.append((landed, product, target, "transfer_in", qty, tid))
    for _ in range(size.adjustments):
        qty = -rng.randint(1, 8) if rng.random() < 0.8 else rng.randint(1, 5)
        product = rng.choice(products).product_id
        moves.append((_day(rng), product, rng.choice(ids), "adjustment", qty, None))
    reservations = tuple(
        Reservation(
            f"RS{n:05d}",
            rng.choice(products).product_id,
            rng.choice(resale),
            rng.randint(1, 10),
            "consumed" if rng.random() < r.consumed_reservation else "open",
        )
        for n in range(1, size.reservations + 1)
    )
    moves.sort(key=lambda m: (m[0], m[1], m[2], m[3], m[4], m[5] or ""))
    stock = tuple(StockMove(f"M{n:07d}", *move) for n, move in enumerate(moves, 1))
    return tuple(transfers), stock, reservations
