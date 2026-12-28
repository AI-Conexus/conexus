"""Why a version is refused."""

from __future__ import annotations

import typing as t

Code = t.Literal[
    "TRAP_NOT_DISCRIMINATING",
    "REFERENCE_SQL_NOT_PORTABLE",
    "TWO_PATHS_DISAGREE",
    "STORY_INVARIANT",
    "TYPED_NUMBER",
]


class G1Failure(Exception):
    def __init__(self, code: Code, external_id: str, detail: str) -> None:
        super().__init__(f"{code} {external_id}: {detail}")
        self.code = code
        self.external_id = external_id
