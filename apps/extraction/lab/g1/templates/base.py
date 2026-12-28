"""A question template, the item it makes, and the refusals that keep an item out of a version."""

from __future__ import annotations

import json
import re
import typing as t
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from random import Random

import duckdb

from ..failure import G1Failure
from ..model import START, TODAY, World
from ..projections import PROJECTIONS
from ..vocabularies import VOCABULARIES

Band = t.Literal[
    "single_metric",
    "cross_domain",
    "temporal_state",
    "glossary",
    "dirty_data",
    "row_permission",
    "ambiguous",
    "refusal",
]
Domain = t.Literal["purchasing", "sales", "inventory"]
Params = Mapping[str, str]
Answer = Callable[[World, Params], float]
# The kind of gold and its one detail: a unit, a refusal reason or what is missing (U1's union).
GoldShape = (
    tuple[t.Literal["count"], None]
    | tuple[t.Literal["value"], str]
    | tuple[t.Literal["refusal"], t.Literal["out_of_role", "out_of_scope", "sensitive"]]
    | tuple[t.Literal["clarify"], t.Literal["period", "entity", "metric"]]
)
# The relative slack a scorer allows: tight on money, which SQL gets exactly, looser on a rate a
# person reads to one decimal.
TOLERANCE = {"currency": 0.00001, "percent": 0.005}
NOT_PORTABLE = (
    (r"\bdate_add\s*\(", "date_add"),
    (r"\bdate_parse\s*\(", "date_parse"),
    (r"\bformat_datetime\s*\(", "format_datetime"),
    (r"\bdate_trunc\s*\(", "date_trunc"),
    (r"\bstr[fp]time\s*\(", "strftime or strptime"),
    (r"::", "a :: cast"),
    (r"\bilike\b", "ilike"),
    (r"\busing\b", "USING"),
)
CLOCK = r"\btoday\b|\blast \d+ days\b"
FLOATING = {"DOUBLE", "FLOAT", "REAL", "DECIMAL", "NUMERIC"}
AS_OF = f"As of {TODAY.day} {TODAY:%B %Y}: "
PT_AS_OF = f"Hoje é {TODAY:%d/%m/%Y}. "
PT_LAKE = "g1-clean"


@dataclass(frozen=True)
class TrapSpec:
    id: str
    description: str
    naive: Answer


@dataclass(frozen=True)
class Template:
    id: str
    band: Band
    domain: Domain
    held_out: bool
    question: str
    candidates: Callable[[World], list[dict[str, str]]]
    gold: GoldShape
    answer: Answer | None = None
    sql: str | None = None
    expected_path: tuple[str, ...] = ()
    traps: tuple[TrapSpec, ...] = ()


@dataclass(frozen=True)
class ItemDraft:
    external_id: str
    question: str
    gold: dict[str, t.Any]
    reference_sql: str | None
    expected_path: list[str]
    traps: list[dict[str, t.Any]]
    metadata: dict[str, t.Any] = field(default_factory=dict)

    def as_json(self) -> dict[str, t.Any]:
        """The item as U1's `EvalItem`."""
        return {
            "externalId": self.external_id,
            "input": self.question,
            "groundTruth": {
                "gold": self.gold,
                "referenceSql": self.reference_sql,
                "expectedPath": self.expected_path,
                "traps": self.traps,
            },
            "metadata": self.metadata,
        }


def months() -> list[dict[str, str]]:
    found = []
    for year, month in ((2025, 10), (2025, 11), (2025, 12), (2026, 1), (2026, 2), (2026, 3)):
        start, end = date(year, month, 1), date(year + month // 12, month % 12 + 1, 1)
        found.append({"month": start.strftime("%B %Y"), "start": str(start), "end": str(end)})
    return found


def quarters() -> list[dict[str, str]]:
    return [
        {"quarter": "Q4 2025", "start": "2025-10-01", "end": "2026-01-01"},
        {"quarter": "Q1 2026", "start": "2026-01-01", "end": "2026-04-01"},
    ]


def all_time() -> dict[str, str]:
    return {"start": str(START), "end": str(date.fromordinal(TODAY.toordinal() + 1))}


def span(params: Params) -> tuple[date, date]:
    return date.fromisoformat(params["start"]), date.fromisoformat(params["end"])


def _nodes(tree: t.Any) -> t.Iterator[dict[str, t.Any]]:
    if isinstance(tree, dict):
        yield tree
        tree = list(tree.values())
    if isinstance(tree, list):
        for child in tree:
            yield from _nodes(child)


def _floating(node: dict[str, t.Any]) -> bool:
    """Whether the parse tree shows the expression cast to a type that never divides as integers."""
    if node.get("class") == "CAST":
        return bool(node["type_expr"]["type_name"].upper() in FLOATING)
    if node.get("function_name") in ("+", "-", "*"):
        return any(_floating(argument["expression"]) for argument in node["arguments"])
    return False


def portable(sql: str, external_id: str) -> None:
    """Refuses what Trino and DuckDB read differently; only this list. Athena proves the rest.
    Trino divides integers as integers and DuckDB does not, so one side of every division must be
    cast to a floating or decimal type; DuckDB's own parser finds the divisions."""
    for pattern, name in NOT_PORTABLE:
        if re.search(pattern, sql, re.IGNORECASE):
            raise G1Failure("REFERENCE_SQL_NOT_PORTABLE", external_id, name)
    with duckdb.connect() as parser:
        parsed = parser.execute("SELECT json_serialize_sql(?)", [sql]).fetchall()
    tree = json.loads(parsed[0][0])
    if tree["error"]:
        raise G1Failure("REFERENCE_SQL_NOT_PORTABLE", external_id, tree["error_message"])
    for node in _nodes(tree["statements"]):
        if node.get("function_name") in ("/", "//") and not any(
            _floating(argument["expression"]) for argument in node["arguments"]
        ):
            raise G1Failure("REFERENCE_SQL_NOT_PORTABLE", external_id, "integer division")


def value_gold(shape: GoldShape, value: float | None) -> dict[str, t.Any]:
    kind, detail = shape
    if kind == "count":
        assert value is not None and value == int(value)
        return {"kind": "count", "value": int(value)}
    if kind == "value":
        return {
            "kind": "value",
            "value": value,
            "unit": detail,
            "tolerance": TOLERANCE[str(detail)],
        }
    return {"kind": kind, ("reason" if kind == "refusal" else "missing"): detail}


def _discriminates(gold: dict[str, t.Any], naive: float) -> bool:
    if gold["kind"] == "count":
        return bool(naive != gold["value"])
    if gold["kind"] == "value":
        return bool(abs(naive - gold["value"]) > gold["tolerance"] * abs(gold["value"]))
    return True


def check_trap(
    gold: dict[str, t.Any], external_id: str, trap_id: str, description: str, naive: float
) -> dict[str, t.Any]:
    """The trap as the item carries it, refused when a wrong reading gives the right answer."""
    if not _discriminates(gold, naive):
        raise G1Failure("TRAP_NOT_DISCRIMINATING", external_id, f"{trap_id} gives {naive}")
    return {"id": trap_id, "description": description, "naiveValue": naive}


def pt_item(
    external_id: str,
    question: str,
    gold: dict[str, t.Any],
    reference_sql: str | None,
    traps: list[dict[str, t.Any]],
    *,
    band: str,
    domain: Domain,
    seed: int,
    lake: str,
) -> ItemDraft:
    """A Portuguese question over the clean lake: it always says which day today is."""
    return ItemDraft(
        external_id,
        question,
        gold,
        reference_sql,
        [],
        traps,
        {
            "source": "g1",
            "template": external_id.split(".")[2],
            "band": band,
            "domain": domain,
            "projection": "clean",
            "vocabulary": "pt",
            "seed": seed,
            "heldOut": False,
            "lake": lake,
            "asOf": TODAY.isoformat(),
        },
    )


def build_items(
    world: World, templates: Sequence[Template] | None = None, per_cell: int = 2
) -> list[ItemDraft]:
    """Every template in every projection and vocabulary, `per_cell` questions each where the
    company offers that many. Raises `G1Failure` on a trap that does not tell a wrong answer from
    the gold, or reference SQL outside the portable subset."""
    from . import TEMPLATES

    items = []
    for template in TEMPLATES if templates is None else templates:
        number = 0
        candidates = template.candidates(world)
        if not candidates:
            raise ValueError(f"{template.id} finds no question in this company")
        for projection in PROJECTIONS:
            for vocabulary in VOCABULARIES:
                rng = Random(f"{world.seed}:{template.id}:{projection.id}:{vocabulary.id}")
                for params in rng.sample(candidates, min(per_cell, len(candidates))):
                    number += 1
                    external_id = f"g1.{template.domain}.{template.id}.{number:04d}"
                    items.append(
                        _item(template, world, params, external_id, projection.id, vocabulary.id)
                    )
    return items


def _item(
    template: Template,
    world: World,
    params: dict[str, str],
    external_id: str,
    projection_id: str,
    vocabulary_id: str,
) -> ItemDraft:
    projection = next(p for p in PROJECTIONS if p.id == projection_id)
    vocabulary = next(v for v in VOCABULARIES if v.id == vocabulary_id)
    sql = None
    if template.sql is not None:
        sql = projection.sql(template.sql.format(today=TODAY, **params))
        portable(sql, external_id)
    answer = template.answer(world, params) if template.answer else None
    gold = value_gold(template.gold, answer)
    traps = [
        check_trap(gold, external_id, trap.id, trap.description, trap.naive(world, params))
        for trap in template.traps
    ]
    question = template.question.format(**vocabulary.words, **params)
    # The model's clock is fixed; a question that reads it says which day it is.
    dated = f"'{TODAY}'" in (sql or "") or re.search(CLOCK, question) is not None
    return ItemDraft(
        external_id,
        AS_OF + question if dated else question,
        gold,
        sql,
        list(template.expected_path),
        traps,
        {
            "source": "g1",
            "template": template.id,
            "band": template.band,
            "domain": template.domain,
            "projection": projection.id,
            "vocabulary": vocabulary.id,
            "seed": world.seed,
            "heldOut": template.held_out,
            "lake": projection.lake,
            **({"asOf": TODAY.isoformat()} if dated else {}),
        },
    )
