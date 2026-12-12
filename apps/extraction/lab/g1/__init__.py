"""G1: synthetic companies whose answers come from our own model (U2 of #1724)."""

from __future__ import annotations

from .check import Mismatch, check_two_paths
from .model import World, build_world
from .templates import G1Failure, build_items
from .write import version_of, write_version

__all__ = [
    "G1Failure",
    "Mismatch",
    "World",
    "build_items",
    "build_world",
    "check_two_paths",
    "version_of",
    "write_version",
]
