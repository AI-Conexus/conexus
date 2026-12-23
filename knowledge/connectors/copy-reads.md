---
title: How the copy reads an operation
description: The kit pieces a copy uses to read a provider's list operation into a table, a list that answers only keys and is read key by key, the windows of a first read, the pace under the call limit and the provider's wait.
packages:
  - "@conexus/connector-sdk"
  - "@conexus/tap"
code:
  - packages/connector-sdk/src/tables-operation.ts
  - apps/extraction/tap/src/windows.ts
  - apps/extraction/tap/src/budget.ts
  - packages/connector-sdk/src/waits.ts
---

# How the copy reads an operation

A table of the [copy](../../docs/glossary.md#copy) whose source is an `OPERATION` is read through the
operation's `list` paging ([lake](../../.agents/skills/conexus-connector/references/lake.md)). This
page covers the pieces a list read adds beyond its paging. A bare file name here is in
`packages/connector-sdk/src/`.

## How it works

### A list that answers only keys

Some lists answer only each row's key, and another call reads the row whole. Such a table declares
a `detail` on its source (`tables.ts`, `TableDetail`): the detail operation, its input that takes
the key, the list row's field that holds it, and the refusals of one key that skip it (`skips`, by
status: `[404]` for a key gone between the list and the read).

After each list page, `tables-operation.ts` reads each key by the detail, in the list's order and
one call at a time ([0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md)). A
detail with no `list` answers the key's one row (a message). A detail that declares its own `list`
answers the key's rows (the cards of a board, the rows of a database), paged by its own paging. The
declared columns' paths are read from the detail's rows. The page ends with a `DETAIL` place
(`TablePosition`: the keys still to read, the place in the first one's own list, where the list goes
after them, and a wait) when:

- a key's own list has more pages;
- the rows reach the page's bytes with keys left, so a page passes its bytes by one key at most;
- a call fails. The place keeps the failed call, which the tap's tries (`tries.ts`) count as the
  first try of that key, with its wait and its log line, and the next ask reads only the keys left:
  neither the list nor a key already read is asked again. A round that resumes a saved place drops
  that call: its try and its wait belonged to the round that made them.

Only the first call of an ask that starts at a `DETAIL` place stops the page, so the tap's tries
repeat that call alone. A detail's failure is never the list's: it never reads as a lost page
marker (`stops.ts`), and it never asks the list in smaller pages. A key refused with a status in
`skips`, or a key the field of the detail's input that takes it refuses, is skipped, as Airbyte
skips a parent record with no key; the tap logs a `KEY_SKIPPED` line with the status, never the key
(security S40). Any other part of the input the detail refuses is `COPY_SOURCE_UNREADABLE`, which
stops the table instead of emptying it. Any other refusal stops the table at that key, with the pass and its place kept. A list row
without the key as text, or a detail with no list that answers no row or more than one, is
`COPY_SOURCE_UNREADABLE`. A `DETAIL` place saved on a table that no longer has a detail is
`PLACE_UNKNOWN`, which drops the place, as a lost page marker does. The next list page asks as many
keys as fit its bytes at the width of each key's rows, not of each row.

The calls go through the reach's `pace` before the session gives the key (`tables-call.ts`), so a
long pace never ages the key it sends. The read's signal ends the pace's wait for a caller that
aborts it; the tap's run never does, and a stopped tap ends with its process.

`defineConnector` refuses a detail whose input lacks the named one, and a skip that is not a 4xx
refusal or is a 429 (`tables-declared.ts`); it checks the detail's `cost` against the call limit. The
conformance (`assertDetailsRead` in `conformance-tables.ts`) refuses a detail whose `from` does not
name the list, and walks every such table on the double.

Reference: Airbyte's `SubstreamPartitionRouter` reads each key of a parent stream by another
request (Airbyte `82db089b`, airbyte-integrations/connectors/source-gmail/manifest.yaml:278-285,
`parent_key: id`, `partition_field: message_id`). Different: Airbyte reads the parent stream as its own stream and
partitions the child by it; here the keys of one list page are read before the next page, so the
saved place of a stopped pass is a list page, or the keys of one left to read. Airbyte repeats the
one request that failed (airbyte-python-cdk `http_client.py`, `_send_with_retry`) and skips only
the statuses a connector filters with `action: IGNORE` (`default_error_handler.py`); here the place
does the first, and the tries stay in the tap. A detail with a list pages the key's rows as Airbyte's child
stream pages by its own paginator.

### The windows of a first read

A list may declare a `window` (`operation.ts`, `ListRead`): the input that takes a window's end
(`before`), the step in whole days and the earliest instant to read from when no start date limits
the table (`origin`). `defineOperation` refuses a window without `changed`, a step that is not a
whole number of days, an origin that is not an instant, and a `before` its input lacks.

A pass of an `OPERATION` table read by change with no saved point (the first read, or a whole
reread) asks `BETWEEN` filters (`tables.ts`, `TableFilter`): `windows.ts` in the tap cuts the span
from the start date, or the origin, to the task's clock less the 10-minute margin into windows of
`days` days. `tables-operation.ts` puts each window's start in the `changed` input and its end in
`before`. A pass with a point asks `SINCE`, as before. The point is still saved only when the
whole pass ends (`point.ts`, `doneOf`), so the `STATE` lines between windows carry none.

A page marker the source refuses inside a window (`stops.ts`, `keptAfter`) keeps the pass at that
window, with no saved place: the next round asks the window again from its start, and the windows
before it are not read again. Out of a window, the pass is dropped as before.

A TABLE source never takes a window: its page and count take a `SourceTableFilter`, which has no
`BETWEEN`.

Reference: Airbyte's `DatetimeBasedCursor` reads Gmail's messages in steps of 30 days from the
start date or 2004-04-01 (Airbyte `82db089b`,
airbyte-integrations/connectors/source-gmail/manifest.yaml:223, :245-257). Different: Airbyte
saves its cursor after each window and looks back one hour; here the point moves only at the end of
the pass and the margin is the kit's 10 minutes.

### The pace and the provider's wait

A connector's `callLimit` may declare `units` in `perMs`, and each operation a `cost` (1 when
absent); `defineConnector` refuses one without the other, a count that is not a positive whole
number and a cost above the units. Each call of a copy goes through the reach's `pace`
(`tables-call.ts`, `called`), which the tap builds from the call limit (`budget.ts`, `paceOf`): a
call waits until the costs of the calls in the last `perMs` leave room for its own (Airbyte's
`MovingWindowCallRatePolicy`, source-gmail/manifest.yaml:12-46). The Hub's live calls have no pace:
one call per connection at a time
([0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md)).

`waits.ts`, `waitOf`, is the kit's one reader of a provider's wait, used by both senders, the tap's
(`source.ts`) and the Hub's (`apps/server/src/hub/connectors/send.ts`). For a 429 or a 403 it reads
`retry-after-ms`, then `Retry-After`, then the instant the connector declares in an error body
(`waits.body`: the value at `path`, the first group of `pattern`). The answer carries the wait as
`retryAfterMs`, and a connector that calls the answer `BUSY` passes it on as `waitMs`. A wait above
`MAX_WAIT_MS` (30 minutes) is kept by no caller: the Hub answers `BUSY` without repeating, and the
tap's tries (`tries.ts`) stop the table with `COPY_SOURCE_UNREACHABLE`. Without a wait, the tap
keeps its exponential one. Reference: Airbyte source-gmail reads the header, then the body's
"Retry after", with a ceiling of 1,800 s (manifest.yaml:423-431); Nango declares the body's instant
(`providers.yaml:16200-16204` at `c607ff39`) and refuses a wait past its own ceiling
(packages/shared/lib/services/proxy/retry.ts:10-15). The Hub repeats a read only after a 429, as
before.

## Where it lives

`tables.ts` (the declaration), `tables-declared.ts` (the import check), `tables-operation.ts` (the
read) and `conformance-tables.ts` (the conformance). The invented connector's `recibos` list and `recibo` detail
(`test-connector-recibos.ts`) are what the tests read; the invented `janelas` connector
(`test-connector-window.ts`, through `@conexus/connectors/testing`) is the double of
`apps/extraction/tap/src/tap-window.test.ts packages/connector-sdk/src/waits.test.ts
packages/connector-sdk/src/definition-limits.test.ts apps/extraction/tap/src/tap-budget.test.ts
apps/extraction/tap/src/tap-tries.test.ts`.

## What exists today

No connector declares a `detail`, a `window`, `units`, a `cost` or `waits` yet.

## How to change it

Test with `pnpm run check:local packages/connector-sdk/src/tables-detail.test.ts
packages/connector-sdk/src/conformance-tables.test.ts packages/connector-sdk/src/operation-window.test.ts
apps/extraction/tap/src/tap-window.test.ts packages/connector-sdk/src/waits.test.ts
packages/connector-sdk/src/definition-limits.test.ts apps/extraction/tap/src/tap-budget.test.ts
apps/extraction/tap/src/tap-tries.test.ts`.

## Decisions and rules

[0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md) (one call at a time),
[0080](../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md) for the table declaration, and
[testing T29](../../docs/guides/testing.md) for the doubles.
