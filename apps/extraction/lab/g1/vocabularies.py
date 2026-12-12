"""Two vocabularies for one company: the words a question uses, and the glossary that maps them."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class Vocabulary:
    id: str
    words: Mapping[str, str]


STANDARD = Vocabulary(
    "standard",
    {
        "orders": "purchase orders",
        "supplier": "supplier",
        "arrived": "were received",
        "bills": "supplier invoices",
        "revenue": "net sales",
        "quotes": "quotes",
        "converted": "turned into orders",
        "stock": "stock",
        "warehouse": "warehouse",
        "on_time": "on-time rate",
    },
)
TRADE = Vocabulary(
    "trade",
    {
        "orders": "buy orders",
        "supplier": "vendor",
        "arrived": "arrived",
        "bills": "vendor bills",
        "revenue": "revenue",
        "quotes": "proposals",
        "converted": "were won",
        "stock": "inventory on hand",
        "warehouse": "location",
        "on_time": "punctuality",
    },
)
VOCABULARIES = (STANDARD, TRADE)

DEFINITIONS = {
    "orders": "Ordered value is quantity minus cancelled quantity times unit price, bonus lines "
    "left out.",
    "arrived": "Goods arrive on the entry date of a confirmed supplier invoice, never its issue "
    "date; bonus lines and deleted invoices do not count.",
    "bills": "A deleted invoice that was entered again counts once, on the surviving entry. "
    "Freight is on the invoice, once, even where a line repeats it.",
    "revenue": "Invoiced value net of every discount, each applied on what the one before left, "
    "minus returns on their return date; a cancelled invoice does not count.",
    "converted": "A quote converted when a sales order names it; its status alone does not say.",
    "stock": "Stock at a warehouse is the sum of its movements; goods in transit are at no "
    "warehouse. Sellable stock is stock in resale warehouses minus open reservations.",
    "on_time": "A sample is a confirmed order line with a supplier date (a promised date equal "
    "to the order date is the system default, not a date), not wholly cancelled. It arrives on "
    "the entry date of the first confirmed invoice of the line; a line still pending past its "
    "current promised date is late. On time means arrival on or before the current promised date.",
}


def metrics() -> list[dict[str, object]]:
    return [
        {
            "term": STANDARD.words[key],
            "synonyms": [v.words[key] for v in VOCABULARIES[1:]],
            "definition": text,
        }
        for key, text in DEFINITIONS.items()
    ]
