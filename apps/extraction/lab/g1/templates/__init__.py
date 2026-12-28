from __future__ import annotations

from ..failure import G1Failure
from ..model import World
from ..stories import Stories
from . import analysis, inventory, no_answer, pt, purchasing, sales
from .base import ItemDraft, Template, TrapSpec, build_items

TEMPLATES: tuple[Template, ...] = (
    purchasing.TEMPLATES + sales.TEMPLATES + inventory.TEMPLATES + no_answer.TEMPLATES
)


def build_pt_items(world: World, stories: Stories) -> list[ItemDraft]:
    """The 20 number questions, then the 15 analysis ones, over the planted company."""
    return pt.build(world) + analysis.build(world, stories)


__all__ = [
    "TEMPLATES",
    "G1Failure",
    "ItemDraft",
    "Template",
    "TrapSpec",
    "build_items",
    "build_pt_items",
]
