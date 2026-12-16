# The lake path

The copy to the lake is built: the kit declares the tables and `apps/extraction/` runs the copy.
This page says what a table needs proved and whether it is read whole or by date;
[tables](tables.md) gives each field of the declaration, and
[What a pass keeps](../../../../knowledge/lakehouse/passes.md) what the copy does. Where a page and
the code differ, the code wins.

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
