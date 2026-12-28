from __future__ import annotations

import argparse
from pathlib import Path

from . import build_items, build_pt_items, build_world, plant, version_of, write_version
from .model import SCALES


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m lab.g1")
    commands = parser.add_subparsers(dest="command", required=True)
    generate = commands.add_parser("generate", help="write one G1 version")
    generate.add_argument("--seed", type=int, required=True)
    generate.add_argument("--out", type=Path, required=True)
    generate.add_argument("--scale", choices=sorted(SCALES), default="small")
    generate.add_argument("--per-cell", type=int, default=2)
    generate.add_argument("--commit", default="unknown", help="the generator's git commit")
    args = parser.parse_args()
    world, stories = plant(build_world(args.seed, args.scale))
    items = build_items(world, per_cell=args.per_cell)
    pt_items = build_pt_items(world, stories)
    digest = write_version(world, items, args.out, commit=args.commit, pt_items=pt_items)
    print(f"G1_WRITTEN v{version_of(args.seed)} digest={digest}")


main()
