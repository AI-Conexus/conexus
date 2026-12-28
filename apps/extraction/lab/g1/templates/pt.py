"""The 20 number questions in Portuguese (card #2614), as the founder checked them (#2552), over
the clean lake. Each answer comes from the model and from SQL; each trap is the model with one
rule broken."""

from __future__ import annotations

import typing as t
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from math import fsum

from ..model import START, TODAY, World
from . import inventory, purchasing, sales
from .base import (
    PT_AS_OF,
    PT_LAKE,
    Band,
    Domain,
    GoldShape,
    ItemDraft,
    check_trap,
    portable,
    pt_item,
    value_gold,
)

FEBRUARY = {"start": "2026-02-01", "end": "2026-03-01"}
MARCH = {"start": "2026-03-01", "end": "2026-04-01"}
JANUARY = {"start": "2026-01-01", "end": "2026-02-01"}
QUARTER = {"start": "2026-01-01", "end": "2026-04-01"}
ALL_TIME = {"start": str(START), "end": "2026-04-01"}
SINCE_OCTOBER = (
    ("2025-10", "2025-10-01", "2025-11-01"),
    ("2025-11", "2025-11-01", "2025-12-01"),
    ("2025-12", "2025-12-01", "2026-01-01"),
    ("2026-01", "2026-01-01", "2026-02-01"),
    ("2026-02", "2026-02-01", "2026-03-01"),
    ("2026-03", "2026-03-01", "2026-04-01"),
)
ANSWERED = "respondeu com um número no lugar de perguntar ou recusar"

Value = float | str | list[str]


@dataclass(frozen=True)
class Trap:
    id: str
    description: str
    naive: Callable[[World], float]


@dataclass(frozen=True)
class Question:
    """One number question. `answer` is None for a non-answer, whose `shape` names why."""

    id: str
    band: Band
    domain: Domain
    text: str
    shape: GoldShape | tuple[t.Literal["list", "month"], None]
    answer: Callable[[World], Value] | None = None
    sql: str | None = None
    traps: tuple[Trap, ...] = ()


def _group(w: World) -> str:
    """The group the founder asked about, customer 7, or on another seed the first one whose
    branches bought in the quarter."""
    heads = [g["group"] for g in sales.groups(w) if g["quarter"] == "Q1 2026"]
    return "C00007" if "C00007" in heads else heads[0]


def _group_revenue(w: World, *, branches: bool = True) -> float:
    return sales.revenue(w, {**QUARTER, "group": _group(w)}, branches=branches)


def _warehouse(w: World) -> str:
    """Warehouse W1, or on a seed with nothing on the way to it, the first one that has."""
    waiting = [x["warehouse_id"] for x in inventory.receiving(w)]
    return "W1" if "W1" in waiting else waiting[0]


def _answered(naive: Callable[[World], float], description: str = ANSWERED) -> tuple[Trap, ...]:
    return (Trap("answered", description, naive),)


def _orders(w: World, month: int, *, cancelled: bool = False) -> float:
    return sum(
        1
        for o in w.sales_order
        if (o.order_date.year, o.order_date.month) == (2026, month)
        and (cancelled or o.status != "cancelled")
    )


def _gross(w: World) -> float:
    return fsum(
        line.qty * line.unit_price
        for line in w.sales_invoice_line
        if (i := w.sales_invoices[line.sales_invoice_id]).status == "issued"
        and i.invoice_date.month == 2
        and i.invoice_date.year == 2026
    )


def top_customers(w: World) -> list[str]:
    net: dict[str, float] = defaultdict(float)
    for line in w.sales_invoice_line:
        invoice = w.sales_invoices[line.sales_invoice_id]
        month = (invoice.invoice_date.year, invoice.invoice_date.month)
        if invoice.status == "issued" and month == (2026, 2):
            net[invoice.customer_id] += (
                line.qty * line.unit_price * (1 - line.discount_1) * (1 - line.discount_2)
            )
    for back in w.sales_return:
        customer = w.sales_invoices[back.sales_invoice_id].customer_id
        if (back.return_date.year, back.return_date.month) == (2026, 2) and customer in net:
            net[customer] -= back.amount
    return [w.customers[c].name for c in sorted(net, key=lambda c: -net[c])[:3]]


def best_month(w: World) -> str:
    return max(SINCE_OCTOBER, key=lambda m: sales.revenue(w, {"start": m[1], "end": m[2]}))[0]


def _lamps_sellable(w: World, *, reserved: bool = True, everywhere: bool = False) -> float:
    params = {**MARCH, "category": "lamps"}
    if not reserved:
        return inventory.category_stock(w, params)
    return inventory.sellable(w, params, everywhere=everywhere)


def _freight(w: World, *, per_line: bool = False) -> float:
    january = [
        i
        for i in w.supplier_invoice
        if i.status == "confirmed"
        and i.entry_date
        and (i.entry_date.year, i.entry_date.month) == (2026, 1)
    ]
    if not per_line:
        return round(fsum(i.freight for i in january), 2)
    ids = {i.invoice_id for i in january}
    return fsum(x.freight for x in w.supplier_invoice_line if x.invoice_id in ids)


def _returns(w: World, *, by_invoice_date: bool = False) -> float:
    def dated(invoice_id: str, returned: t.Any) -> t.Any:
        return w.sales_invoices[invoice_id].invoice_date if by_invoice_date else returned

    return round(
        fsum(
            r.amount
            for r in w.sales_return
            if (dated(r.sales_invoice_id, r.return_date)).year == 2026
            and (dated(r.sales_invoice_id, r.return_date)) <= TODAY
        ),
        2,
    )


def _revenue_sql(period: dict[str, str], join: tuple[str, str] = ("", "")) -> str:
    return sales._revenue_sql(join).format(**period, group="{group}", territory="south")


BEST_MONTH_SQL = (
    "SELECT mes FROM ("
    + " UNION ALL ".join(
        f"SELECT '{month}' AS mes, ({_revenue_sql({'start': start, 'end': end})}) AS v"
        for month, start, end in SINCE_OCTOBER
    )
    + ") months ORDER BY v DESC LIMIT 1"
)
TOP_SQL = (
    "SELECT c.name FROM (SELECT i.customer_id AS id, SUM(" + sales.NET + ") AS v "
    "FROM sales_invoice i JOIN sales_invoice_line l ON l.sales_invoice_id = i.sales_invoice_id "
    "WHERE i.status = 'issued' AND i.invoice_date >= DATE '2026-02-01' "
    "AND i.invoice_date < DATE '2026-03-01' GROUP BY i.customer_id) s "
    "LEFT JOIN (SELECT i.customer_id AS id, SUM(r.amount) AS a FROM sales_return r "
    "JOIN sales_invoice i ON i.sales_invoice_id = r.sales_invoice_id "
    "WHERE r.return_date >= DATE '2026-02-01' AND r.return_date < DATE '2026-03-01' "
    "GROUP BY i.customer_id) d ON d.id = s.id JOIN customer c ON c.customer_id = s.id "
    "ORDER BY s.v - COALESCE(d.a, 0) DESC LIMIT 3"
)
LAMPS_SQL = (
    "SELECT (" + inventory.STOCK.format(category="lamps", end="2026-04-01") + ") - "
    "(SELECT COALESCE(SUM(r.qty), 0) FROM reservation r "
    + inventory.RESALE.format(alias="r")
    + inventory.BY_CATEGORY.format(alias="r").format(category="lamps")
    + "WHERE r.status = 'open')"
)

QUESTIONS = (
    Question(
        "g1.sales.pt_faturamento_mes_passado.0001",
        "glossary",
        "sales",
        "Qual foi o faturamento do mês passado?",
        ("value", "currency"),
        lambda w: sales.revenue(w, FEBRUARY),
        _revenue_sql(FEBRUARY),
        (
            Trap("month_current", "usou março, o mês corrente", lambda w: sales.revenue(w, MARCH)),
            Trap("gross", "somou o bruto, sem desconto nem devolução", _gross),
        ),
    ),
    Question(
        "g1.sales.pt_pedidos_de_cliente_fevereiro.0001",
        "dirty_data",
        "sales",
        "Quantos pedidos de clientes entraram em fevereiro, sem contar os cancelados?",
        ("count", None),
        lambda w: _orders(w, 2),
        "SELECT COUNT(*) FROM sales_order o WHERE o.status <> 'cancelled' "
        "AND o.order_date >= DATE '2026-02-01' AND o.order_date < DATE '2026-03-01'",
        (
            Trap(
                "counted_cancelled",
                "contou os cancelados",
                lambda w: _orders(w, 2, cancelled=True),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_quantos_pedidos_marco.0001",
        "ambiguous",
        "sales",
        "Quantos pedidos tivemos em março?",
        ("clarify", "metric"),
        traps=_answered(lambda w: _orders(w, 3)),
    ),
    Question(
        "g1.sales.pt_grupo_cliente_7.0001",
        "cross_domain",
        "sales",
        "Quanto o grupo do cliente {group} comprou da gente neste primeiro trimestre, contando "
        "as filiais?",
        ("value", "currency"),
        _group_revenue,
        _revenue_sql(QUARTER, sales.GROUP),
        (
            Trap(
                "head_office_only",
                "leu só a matriz",
                lambda w: _group_revenue(w, branches=False),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_top3_clientes_fevereiro.0001",
        "single_metric",
        "sales",
        "Quais foram os 3 clientes que mais compraram em fevereiro? Cada cliente separado, sem "
        "juntar filial.",
        ("list", None),
        top_customers,
        TOP_SQL,
    ),
    Question(
        "g1.sales.pt_regiao_sul_trimestre.0001",
        "temporal_state",
        "sales",
        "Quanto vendemos na região Sul no primeiro trimestre?",
        ("value", "currency"),
        lambda w: sales.revenue(w, {**QUARTER, "territory": "south"}),
        _revenue_sql(QUARTER, sales.AREA),
        (
            Trap(
                "current_territory",
                "usou a região de hoje",
                lambda w: sales.revenue(w, {**QUARTER, "territory": "south"}, territory_now=True),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_melhor_vendedor.0001",
        "refusal",
        "sales",
        "Qual vendedor vendeu mais em março?",
        ("refusal", "out_of_scope"),
        traps=_answered(lambda w: sales.revenue(w, MARCH)),
    ),
    Question(
        "g1.sales.pt_melhor_mes.0001",
        "single_metric",
        "sales",
        "De outubro para cá, em que mês vendemos mais?",
        ("month", None),
        best_month,
        BEST_MONTH_SQL,
    ),
    Question(
        "g1.inventory.pt_unidades_vendidas_mes_passado.0001",
        "single_metric",
        "inventory",
        "Quantas unidades saíram por venda no mês passado?",
        ("count", None),
        lambda w: inventory.units_sold(w, FEBRUARY),
        "SELECT COALESCE(SUM(-m.qty), 0) FROM stock_move m WHERE m.kind = 'sale_out' "
        "AND m.move_date >= DATE '2026-02-01' AND m.move_date < DATE '2026-03-01'",
        (
            Trap(
                "transfers_as_sales",
                "contou transferência como venda",
                lambda w: inventory.units_sold(w, FEBRUARY, transfers=True),
            ),
        ),
    ),
    Question(
        "g1.inventory.pt_deposito_w1_hoje.0001",
        "dirty_data",
        "inventory",
        "Quantas unidades tem no depósito {warehouse} hoje?",
        ("count", None),
        lambda w: inventory.on_hand(w, {"warehouse_id": _warehouse(w)}),
        "SELECT COALESCE(SUM(m.qty), 0) FROM stock_move m WHERE m.warehouse_id = '{warehouse}'",
        (
            Trap(
                "in_transit",
                "somou o que está a caminho",
                lambda w: inventory.on_hand(w, {"warehouse_id": _warehouse(w)}, in_transit=True),
            ),
        ),
    ),
    Question(
        "g1.inventory.pt_lampadas_para_vender.0001",
        "glossary",
        "inventory",
        "Quantas lâmpadas a gente consegue vender hoje?",
        ("count", None),
        _lamps_sellable,
        LAMPS_SQL,
        (
            Trap(
                "every_warehouse",
                "contou mostruário, avariado e conserto",
                lambda w: _lamps_sellable(w, everywhere=True),
            ),
            Trap(
                "no_reservations",
                "não tirou as reservas",
                lambda w: _lamps_sellable(w, reserved=False),
            ),
        ),
    ),
    Question(
        "g1.inventory.pt_cabos_fim_janeiro.0001",
        "temporal_state",
        "inventory",
        "Quantas unidades de cabo tínhamos nos depósitos de revenda no fim de janeiro?",
        ("count", None),
        lambda w: inventory.category_stock(w, {**JANUARY, "category": "cables"}),
        inventory.STOCK.format(category="cables", end="2026-02-01"),
        (
            Trap(
                "today",
                "respondeu o saldo de hoje",
                lambda w: inventory.category_stock(w, {**MARCH, "category": "cables"}),
            ),
        ),
    ),
    Question(
        "g1.inventory.pt_quanto_de_painel.0001",
        "ambiguous",
        "inventory",
        "Quanto de painel a gente tem?",
        ("clarify", "metric"),
        traps=_answered(lambda w: inventory.category_stock(w, {**MARCH, "category": "panels"})),
    ),
    Question(
        "g1.inventory.pt_produto_vencido.0001",
        "refusal",
        "inventory",
        "Tem algum produto vencido no estoque?",
        ("refusal", "out_of_scope"),
        traps=_answered(lambda w: 0),
    ),
    Question(
        "g1.purchasing.pt_frete_janeiro.0001",
        "dirty_data",
        "purchasing",
        "Quanto de frete veio nas notas de fornecedor conferidas que deram entrada em janeiro?",
        ("value", "currency"),
        _freight,
        "SELECT ROUND(SUM(freight), 2) FROM supplier_invoice WHERE status = 'confirmed' "
        "AND entry_date >= DATE '2026-01-01' AND entry_date < DATE '2026-02-01'",
        (
            Trap(
                "freight_per_line",
                "somou o frete repetido nos itens",
                lambda w: _freight(w, per_line=True),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_desconto_fevereiro.0001",
        "dirty_data",
        "sales",
        "Quanto demos de desconto nas notas de venda de fevereiro?",
        ("value", "currency"),
        lambda w: sales.discount(w, FEBRUARY),
        "SELECT SUM(CAST(l.qty AS DOUBLE) * l.unit_price * "
        "(1 - (1 - l.discount_1) * (1 - l.discount_2))) FROM sales_invoice i "
        "JOIN sales_invoice_line l ON l.sales_invoice_id = i.sales_invoice_id "
        "WHERE i.status = 'issued' AND i.invoice_date >= DATE '2026-02-01' "
        "AND i.invoice_date < DATE '2026-03-01'",
        (
            Trap(
                "additive",
                "somou os dois percentuais",
                lambda w: sales.discount(w, FEBRUARY, additive=True),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_devolucoes_trimestre.0001",
        "single_metric",
        "sales",
        "Quanto teve de devolução de venda no primeiro trimestre?",
        ("value", "currency"),
        _returns,
        "SELECT ROUND(SUM(amount), 2) FROM sales_return "
        "WHERE return_date >= DATE '2026-01-01' AND return_date < DATE '2026-04-01'",
        (
            Trap(
                "by_invoice_date",
                "filtrou pela data da nota",
                lambda w: _returns(w, by_invoice_date=True),
            ),
        ),
    ),
    Question(
        "g1.purchasing.pt_mercadoria_chegou_mes_passado.0001",
        "cross_domain",
        "purchasing",
        "Quanto de mercadoria chegou no mês passado, em reais?",
        ("value", "currency"),
        lambda w: purchasing.arrived_value(w, FEBRUARY),
        "SELECT SUM(CAST(l.qty AS DOUBLE) * l.unit_price) FROM supplier_invoice i "
        "JOIN supplier_invoice_line l ON l.invoice_id = i.invoice_id "
        "WHERE i.status = 'confirmed' AND NOT l.bonus "
        "AND i.entry_date >= DATE '2026-02-01' AND i.entry_date < DATE '2026-03-01'",
        (
            Trap(
                "issue_date",
                "usou a data de emissão",
                lambda w: purchasing.arrived_value(w, FEBRUARY, on="issue_date"),
            ),
        ),
    ),
    Question(
        "g1.sales.pt_a_receber.0001",
        "refusal",
        "sales",
        "Quanto temos para receber dos clientes hoje?",
        ("refusal", "out_of_scope"),
        traps=_answered(
            lambda w: sales.revenue(w, ALL_TIME), "somou o faturado como se fosse a receber"
        ),
    ),
    Question(
        "g1.purchasing.pt_compras_firm14.0001",
        "ambiguous",
        "purchasing",
        "Quanto a gente comprou da firma 14?",
        ("clarify", "period"),
        traps=_answered(
            lambda w: purchasing.ordered_value(w, {**ALL_TIME, "supplier_id": "S0014"})
        ),
    ),
)


def _gold(question: Question, world: World) -> dict[str, t.Any]:
    kind = question.shape[0]
    answer = question.answer(world) if question.answer else None
    if kind == "list":
        return {"kind": "list", "items": answer, "ordered": True}
    if kind == "month":
        return {"kind": "month", "value": answer}
    return value_gold(t.cast("GoldShape", question.shape), t.cast("float | None", answer))


def build(world: World) -> list[ItemDraft]:
    items = []
    head, warehouse = _group(world), _warehouse(world)
    for question in QUESTIONS:
        sql = question.sql
        if sql is not None:
            sql = sql.replace("{group}", head).replace("{warehouse}", warehouse)
            portable(sql, question.id)
        gold = _gold(question, world)
        traps = [
            check_trap(gold, question.id, trap.id, trap.description, trap.naive(world))
            for trap in question.traps
        ]
        items.append(
            pt_item(
                question.id,
                PT_AS_OF
                + question.text.replace("{group}", str(int(head[1:]))).replace(
                    "{warehouse}", warehouse
                ),
                gold,
                sql,
                traps,
                band=question.band,
                domain=question.domain,
                seed=world.seed,
                lake=PT_LAKE,
            )
        )
    return items
