# The table declaration, field by field

A connector that copies to the lake declares `tables` with `defineTables`
(`connector-sdk/src/tables.ts#defineTables`). Each field below says what it does, when it is
required, who refuses a wrong one, and our example, or "no connector uses it yet". Before you
declare, answer [the four questions](lake.md#before-a-table-goes-to-the-lake) and choose the read
from [sync strategies](sync-strategies.md). What a copy pass then does is
[What a pass keeps](../../../../knowledge/lakehouse/passes.md).

Two guards refuse a wrong declaration at import, with no double:
`defineTables` (names, sources, removal lists, reason texts) and
`connector-sdk/src/tables-declared.ts#assertTablesDeclared`, which `defineConnector` calls (every
other rule below). Example: `google-agenda/copy-tables.ts#tables`.

## A table, `TableDeclaration`

| Field | What it does | Required, and who refuses | Example |
| --- | --- | --- | --- |
| `name` | The lake name after the connector prefix (`connector-sdk/src/tables.ts#suggestedLakeName`): Portuguese, snake_case, at most 40, no `__`; never changes by language | Always; `TableName` in `defineTables`; a repeat in `assertTablesDeclared` | `notas` in `sankhya/copy-tables.ts#sankhyaTables` |
| `label`, `description` | What Dados, the connection window and the agent show, in `pt-BR` and `en` | Always; `assertTablesDeclared` refuses an empty language | every table |
| `group` | The subject it is listed under | Always; a key of the connector's `subjects` (`assertTablesDeclared`) | `vendas` |
| `source` | `TABLE`: a source table read by the connector's query door; `OPERATION`: a list read, with `input` for the fields the paging does not fill | Always; `defineTables` brands the table or operation id; an `OPERATION` must name an operation with `list`, and its `input` may not fix a paging or change field | `TABLE` in `sankhya/copy-tables.ts#sankhyaTables`; `OPERATION` in `hubspot/definition.ts#hubspot` |
| `key` | The source's key columns, in page order; the merge key in `bronze` | Always, not empty, no repeat; each a column of the table | `['NUNOTA', 'SEQUENCIA']` |
| `mode` | `CHANGED` by `column` (with `registry`), `WINDOW` by `column` (`step: 'MONTH'`, `reread`), or `FULL`: `connector-sdk/src/tables.ts#TableMode` | Always; see the modes below | below |
| `childOf` | The child read: after its own pass by change, the rows of each parent that changed since the same point, by `column`; `parents.operation` reads the changed parent keys, each once, and `parents.count` proves the end of a short page | Only on a `CHANGED` table of a `TABLE` source, and `column` is the first key column; `assertTablesDeclared` | `sankhya/copy-children.ts#ORDER_OF_A_LINKED_NOTE`, tested in `sankhya/copy-children.test.ts` |
| `history` | `true` keeps every version in `raw`; `false` deletes a round's `raw` rows once applied (`conexus_extraction/update.py`) | Always | `false` everywhere; no connector uses `true` yet |
| `meanings` | Metadata on a column, written to the table's properties: `NFE_XML` | Optional | `sankhya/copy-tables-fiscal.ts#FISCAL_TABLES` |
| `columns` | `DISCOVERED` from the dictionary, less `exclude`; or `DECLARED`, each with `name`, `type`, `description`, `path` (the field in an `OPERATION` row) and, for a numeric column, an optional `decimal` (`precision`, `scale`: [0083](../../../../docs/decisions/lakehouse/0083-money-takes-the-dictionarys-scale-and-rounds-past-it.md)); the `type` is one of `text`, `numeric`, `bigint`, `date`, `timestamp`, `boolean`, `json`, `binary` | Always. `DISCOVERED` needs `discover`, and `exclude` may not hold a key or mode column. `DECLARED`: not empty, no repeat, no name starting with `_`, the key and mode column among them, a `WINDOW` column a `date` or `timestamp`. An `OPERATION` table declares its columns (not an `account` one) | `DISCOVERED` in Sankhya; `DECLARED` in `google-agenda/copy-tables.ts#tables` |
| `treated` | The cleaned `silver` table: `description`, `columns` (`column`, `as`, `cast`) and `tests`; the kit writes its one `SELECT` from `bronze` (`connector-sdk/src/tables-treated.ts#treatedSelect`) and the key's tests (`tables-treated.ts#moldTests`) | Optional; the conformance refuses a column its source lacks, a repeated `as`, a key column it does not read, and a relation to a table with no `treated` | `notas` in `sankhya/copy-tables.ts#sankhyaTables` |
| `deletes` | How a deleted row leaves the lake, one of four kinds: `WHOLE_READ`; `REREAD`; `LISTED` (`list`, the kit name of the table that keeps the deleted keys, and `key`, its columns holding this table's key in order); `MARKED` (`column`, the mark, kept as data) | Always. The import refuses none, a kind its mode cannot keep (`FULL`: `WHOLE_READ`; `WINDOW`: `REREAD`; `CHANGED`: `WHOLE_READ`, `LISTED` or `MARKED`), a `DECLARED` mark that is no column, and a list not declared, declared before its table, of a non-`TABLE` source, with a key of another length, or shared by two tables; the conformance refuses a column of another type | `sankhya/copy-tables-removals.ts#REMOVAL_TABLES`; `MARKED` in `google-agenda/copy-tables.ts#tables` |

Two tables of one source share only keys; a discovered one is read once
(`assertTablesDeclared`).

### The modes

| Mode | What it does | Required |
| --- | --- | --- |
| `CHANGED` | Rows past the saved point of `column`. `registry: true` is master data, which a start date never limits (`connector-sdk/src/tables.ts#startDateLimits`) | A `TABLE` source needs `ceiling`; an `OPERATION` source needs its list's `changed`, with `column`'s `path` equal to the changed field. Examples: `notas` (Sankhya), `google-agenda/copy-tables.ts#tables` (`registry`) |
| `WINDOW` | Rereads the last `reread` months of `column` and replaces them | `reread` of 1 or more, a `TABLE` source, and `months`. Example: `sankhya/copy-tables-accounting.ts#ACCOUNTING_TABLES` |
| `FULL` | The whole table every run; a start date never limits it | Nothing more. Examples: `hubspot/definition.ts#hubspot`, `TGFEXC` in Sankhya |

## The connector's part, `ConnectorTables`

| Field | What it does | Required, and who refuses | Example |
| --- | --- | --- | --- |
| `declared` | The tables, in read order | Always | every connector with tables |
| `account` | [Account tables](../../../../knowledge/connectors/spreadsheets.md) | Optional | `google-drive/account.ts#tables` |
| `served` | `probes` asked in order, each answer `SERVED`, `NOT_SERVED` with a reason, or nothing proved; `reasons` gives each reason's text in both languages | Optional; absent, every source is served. `defineTables` refuses a reason text with an empty language | `sankhya/definition.ts#sankhya` |
| `discover` | `operation` reads the dictionary of the asked source tables; `tables` is how many it answers whole in one call | Required by a `DISCOVERED` table; `tables` of 1 or more | `sankhya/copy-tables.ts#sankhyaTables` |
| `months` | The months a table's `column` holds, to cut a whole read | Required by a `WINDOW` table | Sankhya, `contarMeses` |
| `ceiling` | The highest value of a change column, taken before the first page | Required by a `CHANGED` table of a `TABLE` source | Sankhya, `maiorAlteracao` |
| `readTable` | `operation` reads one page of a source table; `page` is its `rows` and `bytes`; `keys` is the most entries one `KEYS` filter takes; `count` counts the same ask with no limit, which proves the end of a short page | Required by a `TABLE` source; `rows`, `bytes` and `keys` of 1 or more | Sankhya: 5,000 rows, 1 MiB, 1,000 keys |

## The filters and the page position

A page is asked with a `TableFilter` (`connector-sdk/src/tables.ts#TableFilter`), which the tap
picks from the mode and the saved point:

| Filter | Asks for |
| --- | --- |
| `ALL` | Every row |
| `SINCE` | Rows of `column` after the saved point or the start date |
| `MONTHS` | Rows of `column` from the first day of `from` to the day before `before`; a null `from` takes the rows with no date too |
| `KEYS` | Rows with these keys, at most `readTable.keys` entries, each with one cell per column; `since` keeps only those a start date lets in. The child read and the removal lists ask by it |

The next page starts at a `TablePosition`: `KEY` (after the last key of a source table), `OFFSET`
or `CURSOR` (an operation's own paging).

## The tests a new table runs

- `runConformance` (`connector-sdk/src/conformance.ts#runConformance`) walks every list read
  of the double to its end through the copy's page reader (`assertListsWalk`), checks each
  `treated` (`assertTreatedColumns`), and each removal list's column types and each `MARKED`
  column (`assertDeletesColumns`), all in `connector-sdk/src/conformance-tables.ts`. `walkTable` and `tableReachOf` there read a
  declared table against the double in a connector's own test.
- `packages/connectors/src/tables.test.ts` compares the Sankhya's and HubSpot's discovery with the
  expected lists in `packages/connectors/src/tables-fixture.ts`: the tables, sources, keys, modes
  and columns. A table you add or change there updates its list; add your connector's beside them.

## Limits and waits

- A source that stops a copy's read answers one of `TABLE_SOURCE_FAILURES`, never a body
  (`connector-sdk/src/tables.ts#TABLE_SOURCE_FAILURES`).
- A 429 becomes `BUSY` with the provider's `waitMs`, or null when it named none
  (`connector-sdk/src/operation.ts#failedBy`).
- Live, a read waits once and repeats on a fresh request when the provider's wait fits the deadline
  (`apps/server/src/hub/connectors/send.ts#sendRead`); a write is never sent twice.
- In a copy, a failed page repeats up to 5 times after the provider's wait or a growing one, and a
  5xx or an ended deadline asks half the rows first (`apps/extraction/tap/src/tries.ts#pageOf`;
  `Retry-After` is read by `apps/extraction/tap/src/source.ts#retryAfterMs`).
- `callLimit` (`APP` or `ACCOUNT`) is required of a connector with a list read and checked in
  `connector-sdk/src/definition.ts`, and nothing reads it. A call budget belongs to
  [#2226](https://github.com/AI-Conexus/conexus/issues/2226).

A field whose effect this page does not cover, or a need no field serves, is a stop: ask as
[gaps](gaps.md) says.
