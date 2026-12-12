"""`python -m lab.g1.load_cli` loads one projection of a version into a test lake."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from pyiceberg.catalog import load_catalog

from .load import LakeTarget, load_version


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m lab.g1.load_cli")
    parser.add_argument("version", type=Path, help="a folder written by `generate`")
    parser.add_argument("--lake", required=True, help="the projection's folder, e.g. g1-clean")
    parser.add_argument(
        "--catalog-config",
        type=Path,
        required=True,
        help="JSON of the S3 Tables REST catalog, as the extraction's `catalog` setting",
    )
    parser.add_argument("--table-bucket-arn", required=True)
    parser.add_argument(
        "--test-account", required=True, help="the AWS account id of the test installation"
    )
    args = parser.parse_args()
    catalog = load_catalog("lake", **json.loads(args.catalog_config.read_text()))
    target = LakeTarget(catalog, args.table_bucket_arn)
    report = load_version(args.version, args.lake, target, test_account=args.test_account)
    print(f"G1_LOADED {report.lake} {len(report.tables)} tables")


main()
