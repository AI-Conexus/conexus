---
title: A table the source does not have
description: What a copy does with a marked table its source's dictionary lacks, how the Hub keeps that state between rounds, and what happens when the table comes back.
packages:
  - "@conexus/server"
code:
  - apps/server/src/modules/lakehouse/ingestion/lake-spec.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-counted.ts
  - apps/server/src/modules/connectors/copy-columns.ts
---

# A table the source does not have

## How it works

Each start reads the source's dictionary and tells apart three answers for every marked table:
found, missing (the dictionary answered without it) and unanswered. The state is kept in
`copies.lake_table.source_state`:

| State | Set by | The round |
| --- | --- | --- |
| null | found, and nothing owed | reads the table as usual |
| `MISSING` | a start whose dictionary read answered without the table | leaves it out of the task and of the apps' publication |
| `RETURNED` | a start that found a `MISSING` table again | forgets its saved place and reads it whole |

Only a close that applied the table clears `RETURNED`, so a round that fails before that asks for
the whole read again. An unanswered dictionary changes no state, and the round follows the kept one.

A missing table does not count as the round's first load, for the machine's size or for the retry.
A round with no table left to read closes `COMPLETE` at its start, with no task. A `COMPLETE` round
that did not carry a table is not that table's last round.

The task stays strict: a table it was asked for and does not discover fails the round with
`COPY_SOURCE_UNREADABLE`.

The window and the connection's Tabelas tab say what the dictionary answers now. Dados says what the
last start kept.

## Where it lives

| What | Code |
| --- | --- |
| Found and missing, as the Hub reads the dictionary | [`copy-columns.ts`](../../../apps/server/src/modules/connectors/copy-columns.ts) |
| The state and the round's plan | [`lake-spec.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-spec.ts) |
| What a close writes on each table, `RETURNED` and the size included | [`lake-counted.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-counted.ts) |
| What Dados is told | [`lake-list.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-list.ts) |

## What exists today

A table with declared columns is never missing: only a discovered one can be. A source's last copies list the
tables each round carried, so a missing table has no row there. Nothing notifies the company when a
table goes missing.

## How to change it

Test through the copy's routes with the Sankhya double, whose `POST /__teste/dicionario/<TABLE>`
takes a table out of its dictionary and puts it back
([`lake-missing.test.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-missing.test.ts)).

## Decisions and rules

[What a pass keeps](passes.md) says how a whole read and a retry work.
