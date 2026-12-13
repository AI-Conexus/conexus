---
title: How the copy reads an operation
description: The kit pieces a copy uses to read a provider's list operation into a table, starting with a list that answers only keys, each read by a detail operation.
packages:
  - "@conexus/connector-sdk"
code:
  - packages/connector-sdk/src/tables-operation.ts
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
the key, and the list row's field that holds it.

After each list page, `tables-operation.ts` reads each key by the detail, in the list's order and
one call at a time ([0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md)). The
detail's one row is the table's row, and the declared columns' paths are read from it. Then:

- a key the detail answers 404 left the source between the list and the read, so it is skipped and
  the page goes on;
- any other failure stops the page with the rows the list page asked, so the tap's tries and its
  cut by half apply as to a list page;
- a list row without the key as text, or a detail that answers no row or more than one, is
  `COPY_SOURCE_UNREADABLE`;
- the next page is still sized by the bytes of the rows just read (`rowsAfter`).

`defineConnector` refuses a detail whose input lacks the named one (`tables-declared.ts`). The
conformance (`assertDetailsRead` in `conformance-tables.ts`) refuses a detail whose `from` does not
name the list, and walks every such table on the double.

Reference: Airbyte's `SubstreamPartitionRouter` reads each key of a parent stream by another
request (Airbyte `82db089b`, airbyte-integrations/connectors/source-gmail/manifest.yaml:278-285,
`parent_key: id`, `partition_field: message_id`). Different: Airbyte reads the parent stream as its own stream and
partitions the child by it; here the keys of one list page are read before the next page, so the
saved place of a stopped pass is a list page.

## Where it lives

`tables.ts` (the declaration), `tables-declared.ts` (the import check), `tables-operation.ts` (the
read) and `conformance-tables.ts` (the conformance). The invented connector's `recibos` list and `recibo` detail
(`test-connector-recibos.ts`) are what the tests read.

## What exists today

No connector declares a `detail` yet.

## How to change it

Test with `pnpm run check:local packages/connector-sdk/src/tables-detail.test.ts
packages/connector-sdk/src/conformance-tables.test.ts`.

## Decisions and rules

[0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md) (one call at a time),
[0080](../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md) for the table declaration, and
[testing T29](../../docs/guides/testing.md) for the doubles.
