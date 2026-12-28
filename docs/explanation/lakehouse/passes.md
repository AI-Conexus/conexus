---
title: What a pass keeps
description: What a copy pass removes from the lake's Bronze tables, when a table that came back empty or whose column changed type is kept, and where the tap saves the point the next pass starts from.
packages:
  - "@conexus/server"
  - "@conexus/connectors"
  - "@conexus/tap"
code:
  - apps/extraction/tap/src/pass.ts
  - apps/extraction/tap/src/tries.ts
  - apps/extraction/tap/src/point.ts
  - apps/extraction/tap/src/months.ts
  - apps/extraction/tap/src/stops.ts
  - apps/extraction/tap/src/totals.ts
  - packages/connector-sdk/src/tables-read.ts
  - packages/connector-sdk/src/tables-child.ts
  - packages/connectors/src/sankhya/copy-children.ts
  - packages/connector-sdk/src/tables-order.ts
  - packages/connectors/src/sankhya/copy-reads.ts
  - packages/connectors/src/sankhya/copy-where.ts
  - packages/connector-sdk/src/tables-operation.ts
  - apps/extraction/src/conexus_extraction/copy/update.py
  - apps/extraction/src/conexus_extraction/copy/target.py
  - apps/server/src/modules/lakehouse/ingestion/lake-close.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-retry.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-spec.ts
---

# What a pass keeps

## How it works

A whole round reads every marked table the source [has](missing-tables.md) on the 2 vCPU machine: a person's "Ler tudo de novo", or the
weekly one, each Sunday at 03 and the minute the copy was born, in São Paulo, unless the copy turns
it off or is `MANUAL`. The Hub clears each table's saved place and only then gives the copy its next
Sunday ([`lake-run.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-run.ts)): a whole round that does not
get that far is tried again at the next regular time, and one that stops later is finished by the
following rounds from where it stopped.

The [copy dictionary](../../../packages/connector-sdk/src/tables-read.ts) uses `portugueseOf` for
declared column descriptions; discovered ones stay as sent.

On a whole pass the [tap counts source rows](../../../apps/extraction/tap/src/totals.ts) before and
after paging, over what the pass reads. A table read whole every round counts only when the Hub requests it whole. The
[updater counts lake rows](../../../apps/extraction/src/conexus_extraction/copy/update.py) after removing
rows that left. The screen gets all three with the round. Counts only warn; failed counts and operation
tables give no totals.

A pass that read a table whole, or a window's months, removes the rows it did not bring. When it
brought no row at all and would remove some, the [updater](../../../apps/extraction/src/conexus_extraction/copy/update.py)
keeps them and the round ends `COPY_SOURCE_EMPTIED`; the other tables are updated and published. A
person with `manageCopies` then confirms that the table is empty, which starts one round that
[reads that table whole](../../../apps/server/src/modules/lakehouse/ingestion/lake-spec.ts) and may empty it
(`mayEmpty`): a read of only the recent months would leave the older ones. A
window table read under a start date still keeps the months before that date.

A change pass does not see a row the system deleted. A table whose `deletes` is `LISTED` names a
[removal list](../../../packages/connector-sdk/src/tables-deletes.ts), the system's own record of the keys that
left it. A key in it is only a candidate, so as the [tap](../../../apps/extraction/tap/src/pass.ts)
reads a list it asks the source which of those keys the table still has, as many at a time as the
connector's `KEYS` filter takes, and marks each list row. The updater then removes from `bronze` a
row whose key was found gone in the
round that last brought the row or a later one. A list in error removes nothing. Marking a table
marks its list and taking the table out takes the list out
([`lake-lists.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-lists.ts)); the Hub adds a missing list when
it starts.

A short or empty page is not the end of a read by itself. For a source table, the
[kit](../../../packages/connector-sdk/src/tables-read.ts) then counts the rows from the same filter and
the same last key, with the connector's `count`: the read ends only when the count is not higher
than the page. A page with rows and a higher count goes on after its last key; an empty one is
`PAGE_MISSING`, which the tap asks again up to 5 times, and then the round ends
`COPY_SOURCE_UNREACHABLE` with the table's saved place and rows kept. For a list paged by offset, an
empty page ends only a list with no row: after the first page, or when the source says more follow,
it is `PAGE_MISSING` too, and the tap [drops the saved place](../../../apps/extraction/tap/src/stops.ts)
so the next round reads the list from its start. A list paged by cursor ends at the page with no
cursor.

A page of a source table starts after the last key of the page before it, so the source must sort
the key as it compares it. The Sankhya sorts and compares a text key by its bytes
([`copy-reads.ts`](../../../packages/connectors/src/sankhya/copy-reads.ts)). The kit
[refuses a page whose key goes back](../../../packages/connector-sdk/src/tables-order.ts)
(`PAGE_OUT_OF_ORDER`, not retried), and the tap drops the saved place and point, so the next round
reads the table whole.

A table declared `FULL` is read whole on every pass and saves no point
([`pass.ts`](../../../apps/extraction/tap/src/pass.ts)). A point left from when it was read by date does
not count: the first whole pass already removes what the source no longer has. A pass by date that
stopped halfway ends as it was planned, and the next one reads the table whole.

The tap saves where each table stopped ([`point.ts`](../../../apps/extraction/tap/src/point.ts)). For a
source table read by a change column, the point is the source's highest value not after its own
clock, less 10 minutes. A pass of a source table with no row does not move it, and a saved point
more than a day ahead of the task's clock makes the next pass read the table whole. An operation's
point is the task's clock less the same 10 minutes. It moves even when a read of what changed brings
no row; a whole read with no row saves none, so the next round reads the table whole.

A table may also be a child (`childOf`, [`tables-child.ts`](../../../packages/connector-sdk/src/tables-child.ts)):
after its own pass by change, it reads every row of each parent that changed since the same point,
whatever the row's date, since a source can change a child with neither date. The parents are part of
the pass's saved filters, so a stopped round resumes them and the point moves only when they end;
their rows alone do not move it. A first load and a whole read skip them, and a start date limits
their rows as it limits the table. The Sankhya reads notes and items again by `NUNOTA` when a note
that came from them (`TGFVAR`) changed
([`copy-children.ts`](../../../packages/connectors/src/sankhya/copy-children.ts)): so an
invoiced order stops showing as open. The child read removes no row. A cancelled or deleted invoice
leaves no link, so its order waits for the weekly whole read.

A table read by month keeps the month its pass was planned in, so a pass resumed in a later month
rereads the months between. The list of months the source gives only cuts a whole read
([`months.ts`](../../../apps/extraction/tap/src/months.ts)): the first part is open below, or starts at
the start date, and the last is open above, so a month the list lacks is read with the part before
it. A first part with no start date takes the rows with an empty date too. The months a later pass
rereads and the updater's scope under a start date never match an empty date, so such a row changes
only in a whole read with no start date.

The [writer](../../../apps/extraction/src/conexus_extraction/copy/target.py) compares each column with
`raw`'s: a decimal with more digits and the same scale widens in place, one with fewer keeps the
wider type, and any other change, a new scale included, is a type change. Outside a whole read of
the table, a type change writes nothing to it and the round ends `COPY_COLUMN_TYPE_CHANGED`; the
other tables are updated and published. A whole read ("Ler de novo", `wholeTable`) replaces the
column in `raw`, and the updater does so in `bronze` only when a pending round read it whole.

A `COMPLETE` round opens a treatment run, and so does one that ended `COPY_PUBLISH_FAILED`,
`COPY_SOURCE_EMPTIED` or `COPY_COLUMN_TYPE_CHANGED`, since the lake holds what the round read
([`lake-close.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-close.ts)).

A round that ends in a failure that may pass by itself (the source or AWS did not answer, the task
was lost, the lake refused the write) is [tried again](../../../apps/server/src/modules/lakehouse/ingestion/lake-retry.ts)
by the clock, 3 minutes later and then 9 minutes after that. Each try is a new round with its own
start order, because the updater applies an order once; the tap goes on from the saved places. No
try follows a round a person asked to stop, one that carried a first load or a confirmed-empty
table, or one of a `MANUAL` copy, and any other start drops the pending try.

## Where it lives

[`tap/`](../../../apps/extraction/tap/src/) and the front matter's files.

## How to change it

Run the file's test.

## What exists today

A source that shows fewer rows for a moment in both the page and the count is copied as seen. A row
deleted with no entry in a removal list stays until a pass reads its table whole. A
page with a row missing before its last one is not noticed, and neither is a cursor list that sends
an empty page with no cursor by mistake. The order check judges only the key columns before the
first date, which may keep an hour the page does not read. It does not judge two characters past
ASCII, nor see rows skipped between two pages that are each in order.

## Decisions and rules

See [`docs/decisions/lakehouse/`](../../decisions/lakehouse/).
