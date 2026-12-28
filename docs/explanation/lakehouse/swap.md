---
title: How a treated table swaps
description: How a treatment run builds each Silver or Gold table beside the published one, tests it, and swaps it in only when no blocking test fails; what a held, failed or skipped model leaves.
packages:
  - "@conexus/server"
  - "@conexus/contracts"
code:
  - apps/extraction/src/conexus_extraction/treat/swap.py
  - apps/extraction/src/conexus_extraction/treat/treat.py
  - apps/server/src/modules/lakehouse/transformation/treat-task.ts
  - packages/contracts/src/lakehouse/treatment.ts
  - packages/contracts/src/lakehouse/treatment-tests.ts
---

# How a treated table swaps

A treatment run never writes over a table people are reading. It builds the new one beside it,
tests that one, and only then gives it the name.

## How it works

1. The Hub sends the [task](../../../apps/server/src/modules/lakehouse/transformation/treat-task.ts) each model's SQL, its
   tests, the models it comes after and its `reads`: where the SQL writes the name of each of those
   models.
2. One `dbt build` creates each selected model as `0n_<table>`, the candidate, and runs its tests.
   Where a model reads another one rebuilt in the same run, the
   [task](../../../apps/extraction/src/conexus_extraction/treat/treat.py) replaces that name, at the position
   in `reads`, with the other's candidate.
3. Each model then ends one of four ways, parents first:

| End | When | The published table |
| --- | --- | --- |
| `BUILT` | It built, no blocking test failed or was left unrun, and each model it reads in the run swapped | Replaced by the candidate |
| `HELD` | It built, and a blocking test failed or did not run | Stays as it was |
| `FAILED` | dbt could not build it, or the candidate could not take the name (`TREAT_SWAP_FAILED`) | Stays as it was |
| `SKIPPED` | dbt skipped it, or a model it reads in the run did not swap | Stays as it was |

The result also says what the run read and the engine's time, summed from dbt's figures for each
node and Athena's for the task's own statements; the Hub keeps both on the run.

A test that only warns never holds a table. If the swap happened and the row count after it fails,
the model ends `FAILED` with the new table already published.

## The swap

`S3 Tables` has no `ALTER TABLE RENAME`, so the
[task](../../../apps/extraction/src/conexus_extraction/treat/swap.py) renames through the `S3 Tables` API:
the published table to `0v_<table>`, then the candidate to `<table>`, and drops `0v_<table>`. Each
rename names the table's version, so it moves only the version it looked at. If the second rename
fails, the old table gets its name back. A lake table's name starts with a letter, so no table of a
company takes either prefix.

A task that dies between the two renames leaves `<table>` missing. The next run that builds it
first renames `0v_<table>` back, or drops it where the new table already has the name. Each table
swaps alone: there is no transaction over two.

## What the Hub shows

A [table's view](../../../packages/contracts/src/lakehouse/treatment.ts) carries the last run, each test with its
last result and, while that run is `HELD`, when the table last built. A run asks again for every
model that did not end `BUILT`, once a copy touches some model's input. Who may approve treatments
[is told](../platform/central.md#the-bell) when a model holds and when it builds again.

## Where it lives

| Part | Code |
| --- | --- |
| The build and the swap | [`treat/`](../../../apps/extraction/src/conexus_extraction/treat/) |
| The task the Hub sends | [`treat-task.ts`](../../../apps/server/src/modules/lakehouse/transformation/treat-task.ts) |
| Results and tests | [`treatment.ts`](../../../packages/contracts/src/lakehouse/treatment.ts), [`treatment-tests.ts`](../../../packages/contracts/src/lakehouse/treatment-tests.ts) |

## What exists today

`silver` and `gold` tables swap one at a time, with no transaction over two.

## How to change it

Change the task and run [`test_treat.py`](../../../apps/extraction/tests/test_treat.py).

## Decisions and rules

Why the task swaps, what it costs and the debt it accepts:
[boundaries](../../reference/boundaries.md#dbt-athena-1112-a-treated-table-is-built-beside-tested-then-swapped-by-the-task-a-qualidade-que-trava).
