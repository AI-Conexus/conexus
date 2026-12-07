# 0058. Provider limits: the 429 wait now, one call per connection in step 20

Status: Accepted

## Context

A provider's 429 showed "não consegui ler" in Testar, and `Retry-After` was lost. No reference throttles against a provider's quota, and
Conexus has one Mercado Livre app, so every company shares it.

## Decision

- **Now:** a 429 on a data read is its own outcome, `BUSY`, with the wait the provider asked for.
  The executor waits that time once, when it fits the call's deadline, and repeats an idempotent
  read once; otherwise it answers `BUSY`. The person reads "O fornecedor pediu para esperar".
- **Step 20:** one call at a time per connection, in process; a waiter past its deadline gets DEADLINE.
- **Copies:** the Hub's clock says when; the run and its queue are
  [0076](../lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md).
- **Not now:** a workflow engine, Redis or a shared limiter.
- The in-process limiter holds only while one Hub runs. Before a second: move it to the database,
  limit the copies' clock's sleep, guard a round's start (unguarded, three Hubs firing together
  lost 72 to 79 of 100 rounds), share one start line and watch round ends from any Hub.

## Criterion

| # | Check | Passes when |
| --- | --- | --- |
| 1 | `connections-busy.test.ts` | A 429 within the deadline waits and reads; a longer wait, a second 429 or none named is `BUSY` |
| 2 | `definition.test.ts` | A 429 is `BUSY` with the wait; other statuses keep their outcome |
| 3 | `text.test.tsx` | The wait reads in seconds or minutes |

## Result

Rows 1 to 3 met. **Not proved.** No real provider is called (S40); the wait a real Mercado Livre
asks for is unmeasured.

## Consequences

Token calls keep mapping 429 as UNREACHABLE. A write that gets a 429 is not repeated.

## Reopens when

A second Hub process is planned, or reads must be synced into the company's database: Capacidade 2
reopened it.

## State

Accepted: the founder approved the study's path on 2026-10-30 (no quote recorded). Amended by
[0076](../lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md).
