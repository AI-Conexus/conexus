---
title: A round's parameter
description: How the Hub makes sure the parameter that carries a company's credential to a copy task leaves AWS, and why a copy cannot be removed before it does.
packages:
  - "@conexus/server"
code:
  - apps/server/src/modules/lakehouse/ingestion/lake-sweep.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-leave.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-unmark.ts
---

# A round's parameter

## How it works

Each round writes the source's credential to an SSM parameter for its task. The round's row is born
with `parameter_left` set, and the close's own delete does not clear it. Only a drain clears it, after
AWS confirms the delete, so a delete AWS did not answer is tried again:

| When | What it deletes |
| --- | --- |
| Before a connection's next round | Up to three left parameters of that connection, newest first |
| Once, when the Hub starts | Every company's, one each 500 ms |
| Before a disconnection, the last table unmarked or the lake's deletion | All of the copy's, for at most 5 seconds |

An unmarked table is noted on its row (`copies.lake_table.unmarked_at`) in the save's commit, and
dropped from AWS after it ([`lake-unmark.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-unmark.ts)). A
drop AWS did not answer, or one a round holds back, is finished by the next save, the next round or
the Hub's start. Meanwhile the table is not marked, and marking it again answers `COPY_MARK_AGAIN_RUN_OPEN` or
drops it first, so it is read whole.

The round's row outlives both the mark and the copy: it belongs to the connection and keeps each
table's name. Only who reads the whole lake is told of an unmarked table. Disconnecting the
connection, or removing the company's lake, erases its rounds.

A copy leaves only when none of its rounds is still marked. Otherwise a disconnection or an unmark
answers `COPY_AWS_UNAVAILABLE` and a repeat goes on from where it stopped. The lake stays deleting
and its next read tries again. A drain skips a round whose start is still in this Hub's line,
because that start may write the parameter again.

## Where it lives

| What | Code |
| --- | --- |
| The drain, the guard before a copy leaves and the start's pass | [`lake-sweep.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-sweep.ts) |
| A disconnection and the lake's deletion | [`lake-leave.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-leave.ts) |

## What exists today

A copy that never runs again keeps a left parameter until the Hub restarts or a person removes it.
AWS does not expire the parameter by itself.

## How to change it

Test through the copy's routes with the AWS double
([`lake-exit.test.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-exit.test.ts),
[`lake-sweep.test.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-sweep.test.ts)).

## Decisions and rules

The lakehouse's decisions are in [`docs/decisions/lakehouse/`](../../decisions/lakehouse/).
