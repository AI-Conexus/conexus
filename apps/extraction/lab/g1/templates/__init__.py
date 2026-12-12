from __future__ import annotations

from . import inventory, no_answer, purchasing, sales
from .base import G1Failure, ItemDraft, Template, TrapSpec, build_items

TEMPLATES: tuple[Template, ...] = (
    purchasing.TEMPLATES + sales.TEMPLATES + inventory.TEMPLATES + no_answer.TEMPLATES
)

__all__ = ["TEMPLATES", "G1Failure", "ItemDraft", "Template", "TrapSpec", "build_items"]
