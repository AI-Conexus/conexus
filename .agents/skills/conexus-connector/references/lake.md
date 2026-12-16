# The lake path

The copy to the lake is built: the kit declares the tables and `apps/extraction/` runs the copy.
This page was written as the plan of the step [A primeira cópia chega ao
lago](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/a-primeira-copia-chega-ao-lago.md) and still reads as one; where it
and the code differ, the code wins. The step's card is in `main`'s history at commit `50aae548`.

## Before a table goes to the lake

[The native rule](../SKILL.md#the-native-rule) applies. Answer these for each table or list from the
system's official document, and write each answer with its link in the pull request:

1. How do a new row and an edited row show up? If a change date carries them, does the system fill it
   on every create and edit, imports and its own automatic changes included?
2. How does a deleted or cancelled record show up?
3. How does the source prove that a read ended?
4. Do the sort and the comparison of the key use the same order?

Then measure, read only and by counts: the rows with no change date, and the source's total against
the lake's. Choose the read and the delete strategy from [sync strategies](sync-strategies.md).

### Read it whole or by date

A date column that exists proves nothing. The founder approved on 2026-12-08, for
[#1947](https://github.com/AI-Conexus/conexus/issues/1947):

| When | The way |
| --- | --- |
| A whole read costs about one page | Whole |
| A source document promises the date is filled on create and edit | By date, plus the weekly whole read |
| No such promise, and a whole read takes about **200 calls or less** | Whole on every round |
| No such promise, and it takes more | By date, month or number, plus the weekly whole read, with the gap written down |

The 200 calls are for one table in one round. A table with no date and no month is read whole
([0080](../../../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md)). The
weekly whole read is built ([#1460](https://github.com/AI-Conexus/conexus/issues/1460),
`apps/server/src/hub/copies/lake-due.ts#NEXT_FULL`). Among the reads by date,
[sync strategies](sync-strategies.md) chooses which.

**An offset list needs the source's total or next mark.** In a copy, an empty page after the first is
`PAGE_MISSING`, not the end (`nextOf` in `packages/connector-sdk/src/tables-operation.ts`). With no
total, `temMais` is a guess from a full page, so rows that fill the last page exactly end every round
in error ([#1938](https://github.com/AI-Conexus/conexus/pull/1938)). If the source has neither, stop
and ask.

Sankhya shows why:

- The price table's change date is empty in almost every row, so new prices did not arrive, under a
  green screen ([#1947](https://github.com/AI-Conexus/conexus/issues/1947)).
- A cancelled note leaves its table ([#1941](https://github.com/AI-Conexus/conexus/issues/1941)).
- An invoiced order changes and its change date often does not
  ([#1946](https://github.com/AI-Conexus/conexus/issues/1946)).

## The decisions it rests on

- A copy is a Singer tap under Meltano, made from the kit by one adapter that names no connector
  ([0071](../../../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md)).
- The extraction is one Python project in `apps/extraction/`; Python never redeclares a system
  ([0074](../../../../docs/decisions/lakehouse/0074-python-for-extraction-in-apps-extraction.md)).
- A shareable credential renews inside the task; an exclusive one renews only in the Hub, and the
  task asks it ([0077](../../../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)).
- Each connector declares per table the key, the page, the mode and the discovery; the raw layer
  only appends ([0080](../../../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md)).

## U3, the kit declares the tables

A new file in the kit, `tables.ts`, gives `Connector` an optional `tables`:

- **A declaration per table**: the lake name after the connector prefix (Portuguese, snake_case,
  `notas` becomes `sankhya_notas`, the same in every language), a label and a description in
  `pt-BR` and `en` (from card #2049 on), a group (a subject), the key, `history`,
  and three unions:
  - `source`: `TABLE` (a source table read by the connector's query door, Sankhya's `TGFCAB`) or
    `OPERATION` (a paged read, HubSpot's `negocios`, read through the operation's `list`);
  - `mode`: `CHANGED` by a column that only grows, `WINDOW` by month with a re-read, or `FULL`;
  - `columns`: `DISCOVERED` from the source's dictionary, less an exclude list, or `DECLARED` with a
    path into the row.
- **One discovery**, `discoverTables`, read by both the connection window and `tap --discover`.
- **One page reader**, `readTablePage`, for both sources and every filter (`ALL`, `SINCE`, `MONTHS`, `KEYS`),
  with a page in rows and bytes (default 500 rows and 1 MiB; the Sankhya declares 5,000 rows).
- **One name rule**, `lakeNameOf` and `suggestedLakeName`: the prefix plus the name, at most 60.
- **Source failures** as kit codes (`COPY_SOURCE_NEEDS_REAUTH`, `COPY_SOURCE_REFUSED`,
  `COPY_SOURCE_UNREACHABLE`, `COPY_SOURCE_UNREADABLE`), never a body.
- The Sankhya gets its tables in the `sankhya/copy-tables*.ts` files; the generated skill gains the table
  list; the conformance gains the table declaration; the old copy leftovers leave.

## U4, the adapter

A TypeScript program in `apps/extraction/tap/` that speaks Singer: `--about`, `--discover`, a
catalog, `RECORD`, `STATE` per page and `ACTIVATE_VERSION`. It imports only the kit's index:
`openSession`, `parseJson`, `discoverTables` and `readTablePage`. It names no connector and reads no
environment variable for the secret. The stream name is the lake name, and `table_name` is the
source (`TGFCAB`, or the operation id). The filter comes from the mode and the saved state. When the
source stops a table, it writes `TapFailure` (the kit's code and the table) and exits with code 1.

## U5, the task

The Meltano project, our Python target that only appends to Iceberg, and the image. The number
arrives as exact text and becomes `decimal(38, 9)`; a value that does not fit fails the run. The Hub
hands the task a `CopyTaskSpec` (the connector, the account, the opened credential, the tables) and
reads a `CopyTaskResult`.

## The treated table (step `T1`)

A table may declare `treated` (the kit's `tables-treated.ts`): the table's description and its columns,
each a source `column`, a new name `as` and a `cast`. The kit writes the one `SELECT`
(`connector-sdk/src/tables-treated.ts#treatedSelect`), from `"bronze"."<lake name>"`, with no filter
and no join. A treated column carries no description of its own: it shows the copied column's. The
treatment run builds the table in the `silver` layer after a copy; a table with no `treated` shows
nothing in Prata. The step's card is in `main`'s history at
commit `9e1f7ca2`.

## What a connector author does for the lake

- Declare `list` on every read that pages, with `changed` when the provider filters by a change
  instant: the `OPERATION` source reads it.
- Keep `numbers: 'EXACT'` when the provider sends amounts with decimals.
- Measure the credential class, or leave it `EXCLUSIVE`. An exclusive connector is read live only,
  and copies nothing, until [#1672](https://github.com/AI-Conexus/conexus/issues/1672)
  (milestone P1) designs how the task asks the Hub. A shareable one copies, an OAuth login included,
  as Agenda Google does.
- Declare tables in the connector's `tables`, as the `sankhya/copy-tables*.ts` files do. The adapter in
  `apps/extraction/` names no connector.

## Known holes

- The `OPERATION` source declares its columns by hand, and HubSpot, a spreadsheet, a SharePoint list
  and TOTVS need them discovered (K4 in [gaps](gaps.md)).
- No exclusive credential copies before [#1672](https://github.com/AI-Conexus/conexus/issues/1672).
