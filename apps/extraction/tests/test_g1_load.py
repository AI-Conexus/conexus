from __future__ import annotations

from pathlib import Path

import pyarrow.parquet as pq
import pytest
from pyiceberg.catalog.sql import SqlCatalog

from lab.g1 import build_items, build_world, write_version
from lab.g1.load import BRONZE, LakeTarget, NotATestCompany, load_version

TEST_ACCOUNT = "111111111111"
OTHER_ACCOUNT = "222222222222"


def arn(account: str) -> str:
    return f"arn:aws:s3tables:us-east-1:{account}:bucket/lake-test"


@pytest.fixture(scope="module")
def version(tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp("g1") / "v"
    world = build_world(20261211, "small")
    write_version(world, build_items(world, per_cell=1), out, commit="test")
    return out


def catalog(tmp_path: Path, warehouse: str) -> SqlCatalog:
    return SqlCatalog("local", uri=f"sqlite:///{tmp_path}/catalog.db", warehouse=warehouse)


def test_refuses_non_test_company(version: Path, tmp_path: Path) -> None:
    lake = catalog(tmp_path, arn(OTHER_ACCOUNT))

    with pytest.raises(NotATestCompany, match=f"NOT_A_TEST_COMPANY {arn(OTHER_ACCOUNT)}"):
        load_version(version, "g1-clean", LakeTarget(lake), test_account=TEST_ACCOUNT)

    assert lake.list_namespaces() == []


def test_refuses_a_catalog_whose_warehouse_is_no_table_bucket(
    version: Path, tmp_path: Path
) -> None:
    lake = catalog(tmp_path, f"file://{tmp_path}/warehouse")

    with pytest.raises(NotATestCompany, match="NOT_A_TEST_COMPANY"):
        load_version(version, "g1-clean", LakeTarget(lake), test_account=TEST_ACCOUNT)

    assert lake.list_namespaces() == []


def test_loads_every_table_and_a_second_load_ends_the_same(version: Path, tmp_path: Path) -> None:
    lake = catalog(tmp_path, arn(TEST_ACCOUNT))
    # The local catalog cannot write to a table bucket; its namespace points the files at disk.
    lake.create_namespace(BRONZE, {"location": f"file://{tmp_path}/warehouse/{BRONZE}"})
    target = LakeTarget(lake)
    first = load_version(version, "g1-clean", target, test_account=TEST_ACCOUNT)
    second = load_version(version, "g1-clean", target, test_account=TEST_ACCOUNT)
    assert first == second
    names = {p.stem for p in (version / "g1-clean").glob("*.parquet")}
    assert {name for _, name in lake.list_tables(BRONZE)} == names
    for name, count in first.tables.items():
        assert lake.load_table((BRONZE, name)).scan().to_arrow().num_rows == count
        assert count == pq.read_table(version / "g1-clean" / f"{name}.parquet").num_rows
