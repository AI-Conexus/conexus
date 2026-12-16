# 0080. A copy is declared per table; the raw layer appends, the current one follows the mode

Status: Accepted (incremental mode); Proposed (the other modes)

## Context

The Sankhya's proofs put page size, month window, dictionary and change columns in code: the kit
cannot say how a table is copied [0071].

## Decision

- Each connector declares per table: the key (any columns and type, apart from the page cursor),
  pagination and page size, the copy mode (incremental by a column or filter, a date window with
  step and re-read, or a full pass), and discovery, by a hook or a declared list.
- The raw layer only appends each run; it is the history. Athena updates the current one by two
  `MERGE`, update and insert; a full or window pass then deletes unrewritten rows in its scope;
  a keyless table is replaced whole.
- Case, the Sankhya: 5,000-row pages, the gateway's measured ceiling; a month window for the two
  large fiscal tables without a change column. Whole every round: a one-page table, one with no
  date or month, and one of 200 calls or less whose date no Sankhya document promises (#1947).
  By date or month, plus the weekly whole read (#1460): a date a document promises, or above 200
  calls, with the gap written.

## Criterion

System test plan, 2026-11-19: after every load and planted failure, the current layer
equals the source.

## Result

449 of 449 tables in 15 companies matched after the current step, under 8 planted failures
(generated data). On the founder's Sankhya the month window beat reading by key.

**Not proved.** Window, full pass, deletes, keyless and 450-column tables in the step. Raw
retention for "history off by default" (founder, 2026-11-18): the first copy card.

## Consequences

Amends [0063]: its 500-row page was our choice, not the system's.

## Reopens when

A source's change cannot be declared in these modes.

## State

Incremental mode: a technical call (delivery L6) on measured proof. Founder, 2026-11-20: "de mês
em mês" (the fiscal window), A0-c "okay". Amended by
[0082](0082-the-lake-holds-tables-and-files.md), the first copy card, #1947 ("Pode sim",
2026-12-08) and [0091](0091-each-table-declares-how-a-deleted-row-leaves.md).

[0063]: 0063-copy-models-proof.md
[0071]: ../connectors/0071-connectors-kit-live-copies-singer.md
