---
title: Account tables and spreadsheets
description: The kit's pieces for a source whose tables each account has of its own, the second API origin, and the one step that turns a header and its cells into columns and text.
packages:
  - "@conexus/connector-sdk"
code:
  - packages/connector-sdk/src/tables-account.ts
  - packages/connector-sdk/src/grid.ts
  - packages/connector-sdk/src/request.ts
  - apps/server/src/modules/connectors/copy-source.ts
  - apps/server/src/modules/lakehouse/ingestion/gone-tables.ts
---

# Account tables and spreadsheets

## How it works

These pieces of [the kit](kit.md) and of the Hub name no provider.

### A second API origin

`definition.ts`, `Connector.origins`, and `operation.ts`, `ProviderRequest.to`. A system whose API has one address per
product declares each by name, and a request names one. `apiOrigin` in `request.ts` refuses a name the connector lacks,
on a double too, and a next-page link stays on the origin that was asked. The login keeps its own `token.origin`.
`connector-check` asks for every origin among the addresses the scope card allowed. Nango declares one provider per
product, each with its own base URL (packages/providers/providers.yaml:16205, :16356). Here the connector stays one.

### Tables an account has of its own

`tables.account`, `tables-account.ts`. The connector names how to list the account's places page by page, the tables of a
place, each table's columns, and the declaration of one. `withAccountTables` adds them to the declared ones, and returns
each with its name and place. With the places of every marked table it asks only those places. Airbyte resolves a
`DynamicDeclarativeStream` the same way, in the Google Sheets source's manifest.

A place, a table's columns or its rows refused with 403 or 404 (`isGone`) is gone from the source: the list and the copy
program go on without it. A whole copy round still stops when a marked table is already gone at its start, until the Hub
leaves it out, and the copy program names only the first gone table. Any other failure stops: a refused login, a rate
limit, a source out of reach. Airbyte fails the whole resolution on a
403, but its connection holds one spreadsheet. A table the connector cannot declare apart from the others, or two columns
that differ only in case, are refused, since the lake would mix them.

A marked table is declared again from its source and label (`copiedDeclarationOf`), with no call to the source, so Dados,
the round lists and the agent's skill keep it. `path` names its lake folder: `google_drive__<place>__<table>`.

### In the Hub

`copy-source.ts` lists the account when the window opens or a save marks a new table; a save that marks none, and a
disconnection, ask nothing. `lake_table.place` keeps where a marked table is, and a round asks only the marked places:
one the source no longer lists is missing and leaves the round. The spec drops the places when it would not fit its 8 KB
parameter, and the task then lists the whole account. A round that reads an account table's header compares it with the
kept columns, and `lake_table.header_change` keeps what entered and left, which the screen says with the round's time.

A login that ends on the system's own file picker says so (`filePick` on the OAuth login): the screens offer choosing
more on a working link, and say before it that what is picked reaches whoever reads the company's data.

### A header and its cells

`grid.ts`. `columnNamesOf` gives the column names of a header row until its first empty cell: no accent, lower case, `c_`
before a leading digit, and a name that repeats or is reserved gets its cell. The rule follows Airbyte's
`parse_raw_schema_values`. `textOfCell` writes a typed cell as one standard text, the same for every company: a number, a
date as `2026-12-10`, a date and time, `true`. `columnsAfterGap` counts the titled columns after the empty one, which the
window says. Every spreadsheet source uses the three, so a connector only lists and reads.

## What exists today

The pieces and their tests, over the invented notebooks connector of the kit's tests, and one connector,
`google-drive`, that declares both: a table a tab, each tab's rows with their row number. Its answers are written from
Google's documentation and nothing of it was tried on a real account. Its login is `EXCLUSIVE` until a measurement, so
the Hub offers it no copy yet ([0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)).
A window lists every picked place each time, within the source's calls a minute.

## Where it lives

The kit's pieces are in [`connector-sdk`](../../packages/connector-sdk/src/); the Hub's side is
[`copy-source.ts`](../../apps/server/src/modules/connectors/copy-source.ts) and
[`gone-tables.ts`](../../apps/server/src/modules/lakehouse/ingestion/gone-tables.ts).

## How to change it

Change the piece and run its test beside it: `tables-account*.test.ts` or `grid.test.ts`.

## Decisions and rules

More than one origin: [0096](../../docs/decisions/connectors/0096-connectors-a-system-may-have-more-than-one-fixed-origin.md).
