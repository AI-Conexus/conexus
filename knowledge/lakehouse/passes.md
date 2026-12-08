---
title: What a pass keeps
description: What a copy pass removes from the lake's current tables, when a table that came back empty is kept, and where the tap saves the point the next pass starts from.
packages:
  - "@conexus/server"
  - "@conexus/connectors"
  - "@conexus/tap"
code:
  - apps/extraction/tap/src/pass.ts
  - apps/extraction/tap/src/point.ts
  - apps/extraction/src/conexus_extraction/update.py
  - apps/server/src/hub/copies/lake-close.ts
---

# What a pass keeps

## How it works

A pass that read a table whole, or a window's months, removes the rows it did not bring. When it
brought no row at all and would remove some, the [updater](../../apps/extraction/src/conexus_extraction/update.py)
keeps them and the round ends `COPY_SOURCE_EMPTIED`; the other tables are updated and published. A
person with `manageCopies` then confirms that the table is empty, which starts one round that may
empty it (`mayEmpty`).

The tap saves where each table stopped ([`point.ts`](../../apps/extraction/tap/src/point.ts)). For a
source table read by a change column, the point is the source's highest value not after its own
clock, less 10 minutes. A pass of a source table with no row does not move it, and a saved point
more than a day ahead of the task's clock makes the next pass read the table whole. An operation's
point is the task's clock less the same 10 minutes. It moves even when a read of what changed brings
no row; a whole read with no row saves none, so the next round reads the table whole.

A `COMPLETE` round opens a treatment run, and so does one that ended `COPY_PUBLISH_FAILED` or
`COPY_SOURCE_EMPTIED`, since the lake holds what the round read
([`lake-close.ts`](../../apps/server/src/hub/copies/lake-close.ts)).

## What exists today

A page that comes back empty in the middle of a long read still ends the read as complete; that is
[#1644](https://github.com/AI-Conexus/conexus/issues/1644).

## Decisions and rules

The lakehouse's decisions are in [`docs/decisions/lakehouse/`](../../docs/decisions/lakehouse/).
