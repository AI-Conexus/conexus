"""Writes one projection of a G1 version into a company's `bronze`, with the extraction's own
Iceberg writer (`target.py` appends the same way). Only a lake of the test account takes it."""

from __future__ import annotations

import dataclasses
from pathlib import Path

import pyarrow.parquet as pq
from pyiceberg.catalog import Catalog

BRONZE = "bronze"


class NotATestCompany(Exception):
    """Raised before any write: the lake is not in the test AWS account (decision 0087)."""

    code = "NOT_A_TEST_COMPANY"


@dataclasses.dataclass(frozen=True)
class LakeTarget:
    catalog: Catalog

    @property
    def table_bucket_arn(self) -> str:
        """The catalog's own warehouse, the bucket every write goes to (`entry.py`'s catalog)."""
        return str(self.catalog.properties.get("warehouse", ""))

    @property
    def account(self) -> str | None:
        parts = self.table_bucket_arn.split(":")
        if len(parts) < 6 or parts[:3] != ["arn", "aws", "s3tables"]:
            return None
        return parts[4]


@dataclasses.dataclass(frozen=True)
class LoadReport:
    lake: str
    tables: dict[str, int]


def load_version(
    out: Path,
    lake_name: str,
    target: LakeTarget,
    *,
    test_account: str,
) -> LoadReport:
    """Each table is replaced by one snapshot overwrite: a second load ends the same."""
    if target.account != test_account:
        raise NotATestCompany(f"{NotATestCompany.code} {target.table_bucket_arn}")
    files = sorted((out / lake_name).glob("*.parquet"))
    if not files:
        raise FileNotFoundError(f"no table of {lake_name} in {out}")
    target.catalog.create_namespace_if_not_exists(BRONZE)
    written: dict[str, int] = {}
    for path in files:
        rows = pq.read_table(path)
        table = target.catalog.create_table_if_not_exists((BRONZE, path.stem), schema=rows.schema)
        table.overwrite(rows)
        written[path.stem] = rows.num_rows
    return LoadReport(lake=lake_name, tables=written)
