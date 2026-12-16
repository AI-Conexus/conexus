# 0091. Each table declares how a row deleted at the source leaves the lake

Status: Accepted

## Context

[0080] declares how a table is read, not how a deleted row leaves. That was implicit in the mode,
or in a removal list that the list declared (#1941); the Agenda's marked `eventos` said it nowhere.
Each connector card wrote its own "Exclusão" column by hand.

## Decision

- Each table of each connector declares `deletes`, one of four kinds, and the kit refuses at import
  a pair its mode cannot keep:
  - `WHOLE_READ`: the rows a whole read did not bring leave. A full table, each round; a changed
    one, at the copy's whole read. Singer's `ACTIVATE_VERSION`, dlt's `replace`.
  - `REREAD`: the rows the reread months did not bring leave. A window table only. dlt's
    `destination_scope`.
  - `LISTED`: the source keeps the deleted keys in a list, another declared table read after it,
    by the table's whole key. A changed table. The table that loses rows names the list.
  - `MARKED`: the source keeps the row with a mark in a column, and so does the lake, as Airbyte's
    CDC deletion mode `SOFT_DELETE` ("Keep record with deletion timestamp"). A changed table.
- The wire does not change: the list still sends `conexus-removes`.

## Criterion

Card #1961: a table without `deletes`, or with a pair its mode cannot keep, fails at import.

## Result

Card #1961's tests pass; the tap's and the Hub's pass unchanged.

**Not proved.** A marked row the source drops later; a child row leaving with its parent.

## Consequences

Amends [0080]. A new kind (the child leaving with its parent, decision A1 of #1961) is one variant,
one refusal and one test, in the card that needs it.

## Reopens when

A source deletes in a way none of the four kinds keeps without changing the engine.

## State

Accepted 2026-12-16. Founder, on card #1961: "3: A. Aprovo"; "4: A. Depois, no cartão que
precisar". The card asked to amend 0080; 0080 was at its word ceiling, so this is its own decision
(firstmate, 2026-12-16).

[0080]: 0080-copy-declared-per-table-raw-appends.md
