---
title: Folders, and moving a table
description: How a folder is the start of a lake table's name, who lists and makes folders, what moving a Silver or Gold table renames, and what each failure between the lake and the database leaves.
packages:
  - "@conexus/server"
code:
  - apps/server/src/modules/lakehouse/ingestion/lake-folders.ts
  - apps/server/src/modules/lakehouse/ingestion/lake-catalog.ts
  - apps/server/src/modules/lakehouse/transformation/table-move.ts
  - apps/server/src/modules/lakehouse/transformation/table-move-note.ts
  - apps/server/src/modules/lakehouse/transformation/moved-table.ts
  - apps/server/src/modules/access/move-reach.ts
---

# Folders, and moving a table

## How it works

A folder is the start of a table's name: `vendas__pedidos` is the table `pedidos` in the folder
`vendas`, with one level of subfolder at most. A layer's folders are the ones its table names carry
plus the empty ones a person made, which have a row in `copies.lake_folder`
([`lake-folders.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-folders.ts)). `GET
.../lake-layers/{layer}/folders` lists those the viewer's marks reach; `POST` there makes one and
keeps when (`created_at`). The catalog carries that time, so the page of a folder made today and
still empty says so, and the tree shows "Pasta vazia" under an empty folder.

The screens of Dados read the three layers in one call, `GET .../lake-catalog`
([`lake-catalog.ts`](../../../apps/server/src/modules/lakehouse/ingestion/lake-catalog.ts)): the tables and folders the
viewer reads, each table with its rows and freshness, and nothing of its treatment. A Gold model with
no approved version is listed only to who reads the treatments. A table's page reads it alone with
`GET .../lake-layers/{layer}/tables/{table}`: the same facts plus its columns, size and creation. A
table outside the viewer's reach and one that does not exist answer the same `NOT_FOUND`. The page
reads the copies' and treatments' lists only for who administers the layer, or, on a Bronze table,
when a tab or the details panel needs them.

A `silver` or `gold` table moves with `POST .../lake-layers/{layer}/tables/{table}/move`
([`table-move.ts`](../../../apps/server/src/modules/lakehouse/transformation/table-move.ts)); `GET .../readers` lists
first the Gold treatments that read it, the same ones the table's `readBy` names: the version in
use or a waiting one, as an input or as a `RELATIONSHIP` test
([`business-models.ts`](../../../apps/server/src/modules/lakehouse/transformation/business-models.ts)).

Before the move, `GET .../tables/{table}/move-reach?folder=` runs the move's own plan and answers
every refusal the move would (`TABLE_MOVE_REFUSALS`), except the ones only the lake's answer to the
rename knows. A refusal of the chosen folder alone (the name too long or already taken) stays in
the window beside the folders, with "Mover" off; any other one takes the window, with no "Mover".
Otherwise it tells an owner or an
administrator who stops and who starts reading the table, by name: the whole company, each group and
each person whose role does not already read every table. It applies the reach rule with the table's
name before and after, so a mark on the table itself goes with it and names nobody. A group or a
person is named only when their own marks change what they read and the company's marks do not
already give them that ([`move-reach.ts`](../../../apps/server/src/modules/access/move-reach.ts), which
`treatment` calls through a port `main.ts` hands it; which grants are a person's it takes from
`reaching`, in [`granted-reach.ts`](../../../apps/server/src/modules/access/granted-reach.ts)). An empty folder offers the move of one of the
layer's other tables into itself.

A move renames the table:

- in the lake, with `S3 Tables` `RenameTable`;
- where it is written: the model's name for `gold`, `copies.lake_table.silver_name` for `silver`,
  whose `bronze` name stays the copy's;
- in each treatment that reads it, as a new version marked `renamed`, with only the table name
  changed in the SQL. A read with no alias takes the old name as one. The active version's rewrite
  is approved by who moved the table; an open proposal is written again after it.

- in `treatment.moved_table`, in the same transaction as the record: one row with the old name, the
  layer and the table's id. `GET .../tables/{table}/moved-to`
  ([`moved-table.ts`](../../../apps/server/src/modules/lakehouse/transformation/moved-table.ts)) takes the newest row of
  the asked name and answers the name that table has now, so an old address opens it even after
  more moves. It answers 404 for a name no move left, a name some table holds today, a table that
  is gone and `bronze`.

A `silver` table of a connection that is being disconnected does not move
(`CONNECTION_REMOVING`, [connectors](../connectors/overview.md#disconnecting)).

A `bronze` table stays in its connector's folder, and apps read only `bronze` names, so a move
reaches no app. A mark names a table by id, so it holds after a move.

The lake and the Hub's database share no transaction, so the move is noted first. The request
commits one row in `treatment.table_move`, one per company, with the table's id, layer, old name,
folder and new name, and only then renames the table in the lake, records it and deletes the row
([`table-move-note.ts`](../../../apps/server/src/modules/lakehouse/transformation/table-move-note.ts)). The request names
the table by id, so a screen that read before another move answers `WRITE_STALE`.

A row left behind is ended, before their own work, by another move, a treatment run, the drop of
an unmarked table, a disconnection and the Hub's start. Saving or approving a treatment leaves it. It goes forward
when the move still holds, and renames the table back when it does not.

| What fails | What stays | How it ends |
| --- | --- | --- |
| AWS does not answer the rename, or the Hub stops | the row; the lake may have either name | `COPY_AWS_UNAVAILABLE`; the next of those ends it |
| The lake already holds a table by the new name | nothing changed | `LAKE_TABLE_NAME_TAKEN` |
| The move no longer holds when it is ended | the old name, in the lake and in the Hub | the refusal the move would answer now |
| A treatment writes a column as `silver.pedidos.id` | nothing changed | `LAKE_TABLE_MOVE_UNREWRITABLE`, naming the treatment |
| A treatment run is open | nothing changed | `LAKE_TABLE_MOVE_TREATING` |

Runs are kept by model name, so the move renames the table's runs in the same transaction, and the
table keeps its rows, its history and when it was written. A run that already holds the new name
keeps that record, and the moved table's record of that run stays under the old name. Without the
`UPDATE(name)` grant on `treatment.model_run`, the runs keep the old name and the table's history
shows again after the next treatment.

## Where it lives

The folders, the catalog and the move are in the files this page names, under
[`modules/lakehouse`](../../../apps/server/src/modules/lakehouse/); who reads a moved table is in
[`modules/access`](../../../apps/server/src/modules/access/).

## What exists today

One level of subfolder. `silver` and `gold` tables move; `bronze` tables do not.

## How to change it

Change the part above and run its test: `lake-folders.test.ts` or `table-move*.test.ts`, beside the code.

## Decisions and rules

Who reads each table: [0089](../../decisions/lakehouse/0089-the-hub-decides-each-read.md). The
lakehouse's other decisions are in [`docs/decisions/lakehouse/`](../../decisions/lakehouse/).
