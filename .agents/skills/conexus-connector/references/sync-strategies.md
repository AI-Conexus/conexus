# Read and delete strategies for a lake table

Choose, for each table, how it is read and how a deleted row leaves the lake.
[The four questions](lake.md#before-a-table-goes-to-the-lake) come first. Whole or by date is
decided in one place, [the 200-call rule](lake.md#read-it-whole-or-by-date); this page decides only
which read by date, and how a deleted row leaves.

**What the kit builds today.** The read modes `CHANGED`, `WINDOW` by month and `FULL`
(`connector-sdk/src/tables.ts#TableMode`); the child read (`connector-sdk/src/tables.ts#TableChildOf`,
`connector-sdk/src/tables-child.ts#childFilters`, as
`sankhya/copy-children.ts#ORDER_OF_A_LINKED_NOTE`); the removal list
(`connector-sdk/src/tables-deletes.ts#TableDeletes`, kind `LISTED`, as `sankhya/copy-tables-removals.ts#REMOVAL_TABLES`);
and the weekly whole read (`apps/server/src/hub/copies/lake-due.ts#NEXT_FULL`). A row leaves
`bronze` through a whole pass or a reread month (`conexus_extraction/update.py#_leaving`) or through
a removal list (`conexus_extraction/update.py#_removes`). Each table declares how its deleted rows leave
(`deletes`, four kinds); the import refuses one without. The key comparison, a delete mark the copy
acts on, and change capture are **not built**
([#1961](https://github.com/AI-Conexus/conexus/issues/1961)). A table that needs one is a stop.

## How the table is read

A table read whole is `FULL`. For one read by date, ask in this order and stop at the first answer
that decides.

1. **Can we read the source's change log** (CDC, Change Tracking, a change feed)? Change capture
   after a first snapshot: not built (#1961). Sankhya is read through its gateway's SQL, so its
   database log is out of reach; the deletion lists it keeps count only for deletes (below).
2. **Does a source document promise a change column filled on every create and edit**, batch jobs and triggers included, and does a
   count find it never empty? `CHANGED`: read `>=`, take the ceiling before the first page, step
   back a margin (`apps/extraction/tap/src/point.ts`), plus the weekly whole read.
3. **Beside `CHANGED`: can a row change when its parent does, with its own date unmoved** (items of
   a note)? Add the child read: `childOf` on a `CHANGED` table of a `TABLE` source. After its own pass by change, the table
   reads every row of each parent that changed since the same point again and merges them, as many
   parents in one `KEYS` filter as the connector's `readTable.keys`. Nothing leaves by it: a row the
   parent no longer has waits for a whole read or a removal list. The parent need not be the
   header: the Sankhya rereads notes and items by the order a changed note is linked to (`TGFVAR`).
   This departs from Meltano, which reads the parent whole: a Sankhya measurement of 2026-12-08
   (evidence kept outside the repository) found many items changing without their note.
4. **Is it organised by a date that does not move once written**, with recent periods still
   changing? `WINDOW`.
5. **Otherwise** `CHANGED` by the best date, with what it misses written down. Reading by number is
   not built ([#1955](https://github.com/AI-Conexus/conexus/issues/1955)): stop and ask.

## How a deleted row leaves

A `FULL` table declares `WHOLE_READ` and needs nothing more. For any other:

1. **Does the source mark the delete in the row** (a status, `archived`)? Keep it as data for the
   treated layer and declare it `MARKED` (`google-agenda/copy-tables.ts#tables`); a copy that reads it
   as a delete mark is not built.
2. **Does the source keep a list of deleted keys** (Sankhya: `TGFCAN`, `TGFCAB_EXC`, `TGFITE_EXC`,
   `TGFFIN_EXC`)? Declare it as a removal list: the `deletes` of the table that loses rows is `LISTED`, naming the
   list (declared after that table) and its key columns. Each
   round reads it, asks the source which listed keys its table still has, and a key leaves `bronze`
   only after the source confirms it is gone (decided 2026-12-08 for
   [#1941](https://github.com/AI-Conexus/conexus/issues/1941)). A list may not cover every delete,
   so keep the weekly whole read.
3. **Can the source list every key cheaply?** Compare a key-only snapshot with the lake and remove
   what is gone: not built (#1961).
4. **Otherwise** the weekly whole read
   ([#1460](https://github.com/AI-Conexus/conexus/issues/1460)).

A `WINDOW` table declares `REREAD` and loses rows only in the months it rereads. Say what happens to older ones.

Always: the kit's resumable pages, the provider's rate limit, and the schema (only new columns
enter by themselves).

## Sankhya examples

Declared in the `sankhya/copy-tables*.ts` files. The facts about rows were measured on one Sankhya
on 2026-12-08, with the evidence kept outside the repository: they are measurements, never the rule,
and no figure from a company's base is written here.

| Table | Declared | What decides | Open gap |
| --- | --- | --- | --- |
| `TGFCAB`, notes and orders | `CHANGED DTALTER`, child by `NUNOTA`, removal lists | A whole read is far past the call limit; required column | A cancelled or deleted note leaves no link, so its order waits for the weekly whole read; an order closed by hand returns only by its own date or that read |
| `TGFITE`, note items | `CHANGED DTALTER`, child by `NUNOTA`, removal list | A whole read is far past the call limit | Native triggers update items without the date; an item with no date and no changed linked note waits for the weekly whole read |
| `TGFFIN`, titles | `CHANGED DTALTER`, removal list | A whole read is past the call limit; no row without the date | A native trigger copies note fields to titles without the date. No document says a payment moves it |
| `TGFEXC`, prices | `FULL` | Almost all rows have no date (`DHALTREG`); a whole read fits the call limit | None between rounds |
| `TGFCUS`, costs | `FULL` | Almost all rows have no date (`DHALTER`); costs are deleted; a whole read fits the call limit | None between rounds |

The native triggers are read in a
[public copy](https://github.com/shiruikhan/SQL-Sankhya/tree/4fb5243661a94bb5a6bed7bdc60cbe9bd4fd1352/nativo/triggers)
of one Oracle base: `TRG_INC_TGFVAR.SQL:193` and `TRG_UPT_TGFVAR.SQL:117` update items;
`TRG_UPD_TGFCAB.SQL:889,912` copies the note's fields to its titles. Costs are deleted by the
manual's ["Excluir custos do período"](https://ajuda.sankhya.com.br/hc/pt-br/articles/360044594214).

## What the references do

| Strategy | Airbyte | Meltano / Singer | dlt | Debezium | Estuary | Fivetran, Nekt, Databricks | Conexus |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Whole read, versioned | generations | `ACTIVATE_VERSION` | replace | not found | poll, inferred deletes | full sync or refresh | yes |
| By cursor | ceiling, lookback | signpost, `>=` | closed start, dedup, lag | not found | tie-safe checkpoint | yes | yes; empty cursor not handled |
| Key pages, windows | key chunks, steps | partitions | backfill windows | key chunks | key chunks | key pages | key pages, months |
| Parent and child | incremental dependency | parent stream | no parent state | not found | not found | not checked | yes, merge only; the parent's state in the pass's filters |
| Change capture | via Debezium | metadata only | Postgres | yes | yes | yes | no |
| Deletes | delete column, refresh | version retire | hard delete, anti-join, SCD2 | tombstones | delete op, snapshot | soft delete, anti-join, history | whole, month, removal list |
| Resumable | yes | sorted only | per package | offsets | per chunk | yes | per page |
| Rate limits | retry, budget | retry | retry, `Retry-After` | not applicable | adaptive | not checked | retry, no budget |
| Schema change | propagate, backfill | add columns | contracts, variants | from the log | rediscover | full refresh | add columns |

## Sources

Paths are inside each repository at the commit shown: AP
[airbyte-python-cdk `6d2bd2b4`](https://github.com/airbytehq/airbyte-python-cdk/tree/6d2bd2b4f8b01f0d43c207e355b8ba5efd4990fb),
AB [airbyte `82db089b`](https://github.com/airbytehq/airbyte/tree/82db089b482a055eebeb72d5dcaf1d0eea768466),
APL [airbyte-platform `63d665f6`](https://github.com/airbytehq/airbyte-platform/tree/63d665f6442d2b821fe3ed2a33b209c1b4132da3),
MS [meltano/sdk `fbcfe6ad`](https://github.com/meltano/sdk/tree/fbcfe6adeaf19081c359b6c3d115f94f1d33be9a),
SG [singer-io/getting-started `f795829c`](https://github.com/singer-io/getting-started/tree/f795829cf36565d10c79a454f65533e9f3454f0e),
DLT [dlt `8fa90a97`](https://github.com/dlt-hub/dlt/tree/8fa90a97376dba1d93d8054cd9d5b0f66a646d45),
DBZ [debezium `65bd1039`](https://github.com/debezium/debezium/tree/65bd10394a811d455f01b38e30317f4fe69cb8aa),
EST [estuary/connectors `65b32e2b`](https://github.com/estuary/connectors/tree/65b32e2b147a1e546f87d1e6b30461d2fb47234a).

- Whole read: APL airbyte-config/config-persistence/src/main/kotlin/io/airbyte/config/persistence/helper/CatalogGenerationSetter.kt:37-47;
  MS singer_sdk/streams/core.py:1330-1334; DLT dlt/common/schema/typing.py:255.
- Cursor: MS docs/incremental_replication.md:47 (resend ties); SG docs/BEST_PRACTICES.md:172-180
  (ceiling first); AP airbyte_cdk/sources/streams/concurrent/cursor.py:483 (lookback); DLT
  dlt/extract/incremental/__init__.py:160-161 (closed start); EST source-postgres-batch/driver.go:737-740
  (tie-safe checkpoint).
  AB airbyte-cdk/bulk/toolkits/extract-jdbc/src/main/kotlin/io/airbyte/cdk/read/DefaultJdbcPartitionFactory.kt:47-49:
  "cursor columns cannot contain nulls". Key chunks: the same file, :231-248.
- Parent and child: AP airbyte_cdk/sources/declarative/partition_routers/substream_partition_router.py:64-68,
  and :341-345 (the parent's state kept when `incremental_dependency` is on); AB
  docs/platform/connector-development/config-based/understanding-the-yaml-file/incremental-syncs.md:93
  (`incremental_dependency` and `global_substream_cursor`); EST has no NetSuite capture at its commit;
  MS docs/parent_streams.md:16-18 and singer_sdk/tap_base.py:485-498 (a parent date that does not
  move with the child: read the parent whole); DLT dlt/sources/rest_api/config_setup.py:749, and
  dlt/common/schema/typing.py:254 (`delete-insert`).
- Sankhya's date: [Nekt](https://docs.nekt.com/sources/sankhya.md): incremental needs a `dtalter`
  "column that can never be empty", and "If a table's rows change without `dtalter` being updated,
  sync it as full table instead".
- Change capture: DBZ documentation/modules/ROOT/pages/connectors/postgresql.adoc:198.
- Deletes: DLT docs/website/docs/general-usage/merge-loading.md:162-166 (hard delete), :912-916
  (anti-join), :350 (SCD2); DBZ
  debezium-connector-common/src/main/java/io/debezium/pipeline/EventDispatcher.java:576 (tombstones);
  EST source-postgres-batch/driver.go:850; AB docs/platform/operator-guides/refreshes.md:9.
  [Nekt](https://docs.nekt.com/runs/sync-types.md): "Deleted data from the source will remain in the
  lake until a **Full Sync** occurs". [Fivetran](https://fivetran.com/docs/connectors/databases/postgresql):
  "If a previously seen ctid is missing, Fivetran treats the row as deleted". Its key pages:
  [initial sync](https://fivetran.com/docs/connectors/databases).
- Resumable: AB docs/platform/understanding-airbyte/airbyte-protocol.md:263; MS
  singer_sdk/streams/core.py:1088-1097; DLT docs/website/docs/running-in-production/running.md:438;
  DBZ debezium-connector-common/src/main/java/io/debezium/pipeline/source/snapshot/incremental/AbstractIncrementalSnapshotContext.java:219;
  EST sqlcapture/capture.go:1046.
- Rate limits: MS singer_sdk/streams/rest.py:353-359; DLT dlt/sources/helpers/requests/retry.py:100;
  AP airbyte_cdk/sources/streams/call_rate.py:567; EST estuary-cdk/estuary_cdk/http.py:656.
- Schema: DLT docs/website/docs/general-usage/schema-contracts.md:32-35; MS
  singer_sdk/sql/connector.py:603-605; EST sqlcapture/capture.go:424;
  [Databricks](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/full-refresh).
