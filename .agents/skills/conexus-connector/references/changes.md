# A change to a connector in use

Companies already run the connectors in `CONNECTORS`: a live call and a lake copy read the
connector's current definition on every call and every round. Before you change one, find the
change below and write in the pull request what a running copy or call sees. A row that says
"stop and ask" means the code does not prove what happens: ask as
[sources](sources.md#3-when-to-stop-and-how-to-ask) says, before the change.

How the copy reads a table, keeps its point and removes rows is
[What a pass keeps](../../../../knowledge/lakehouse/passes.md). Two facts decide most rows: the
Hub and the task find a marked table's declaration by its source, the source table or the
operation id (`apps/extraction/tap/src/tap.ts#chosen`,
`apps/server/src/hub/connectors/copy-source.ts#declarationsIn`); and the lake name is the one saved
when the table was marked, in `copies.lake_table` (`apps/server/src/hub/copies/tables.ts`).

| Change | What a running copy or call sees | Proof |
| --- | --- | --- |
| An operation id | Never: apps, the agent's tools and a notebook keep the ids. A table whose `source` names the old id fails its round: it is no read of the connector | [live](../../../../knowledge/connectors/live.md), "Where the operation ids are kept"; `connector-sdk/src/tables-operation.ts#operationPage` |
| The answer `{ linhas, temMais }` | Never: apps read it | [live](../../../../knowledge/connectors/live.md) |
| An operation's `output`, a field the answer drops or adds | A live call answers the new rows. A `DECLARED` column whose `path` is gone arrives empty, and a value of the wrong type makes the read `UNREADABLE` | `connector-sdk/src/tables-operation.ts#cellOf`. Stop and ask when an app reads the field |
| A table's `source` | The asked source is missing from the discovered catalog, and every round of its copy fails with `COPY_SOURCE_UNREADABLE` | `conexus_extraction/entry.py#_chosen`; [A table the source does not have](../../../../knowledge/lakehouse/missing-tables.md), "The task stays strict". Stop and ask |
| A table's `key` | The next round merges into `bronze` by the new key; what that does to the rows already there is not proved | `conexus_extraction/update.py#_merges`. Stop and ask |
| A table's `mode`, to `FULL` | The next pass reads the table whole and ignores the saved point; the first whole pass removes what the source no longer has | `apps/extraction/tap/src/pass.ts#planOf` |
| A table's `mode`, from `FULL` | A `FULL` table saves no point, so the first pass by date reads the table whole | `apps/extraction/tap/src/point.ts#doneOf` |
| Between `CHANGED` and `WINDOW`, or another change column | The point saved for the old column is read as the new one's | `pass.ts#planOf`. Stop and ask |
| A column's type | Outside a whole read, the round writes nothing to that table and ends `COPY_COLUMN_TYPE_CHANGED`; the other tables go on and the treatment runs. A person's whole read of the table ("Ler de novo") replaces the column | `conexus_extraction/target.py#changed_columns`, `conexus_extraction/entry.py`, `apps/server/src/hub/copies/lake-retry.ts#lakeUpToDate`, the row in `apps/web/src/hub/connectors/components/lake-copied-row.tsx` |
| A new column | It enters by itself, in `raw` and in `bronze`; rows already there hold it empty until a pass brings them again | `union_by_name` in `conexus_extraction/target.py` and `conexus_extraction/update.py` |
| A column that leaves | It stays in `raw` and `bronze`; the rows the copy brings from then on hold it empty | the same `union_by_name`, which never drops a column |
| A table's `name` | A marked table keeps its lake name; only a table marked after the change takes the new suggestion | `copy-source.ts#declarationsIn`, `connector-sdk/src/tables.ts#suggestedLakeName` |
| A table taken out of `declared` | A copy that marked it asks for it every round, and the source is missing from the discovered catalog, so the round fails | `conexus_extraction/entry.py#_chosen`; [A table the source does not have](../../../../knowledge/lakehouse/missing-tables.md). Stop and ask |
| `credentialClass` | `EXCLUSIVE` shows the lake as unavailable for the connector (`copy-source.ts#unavailableFor`); what a copy already marked does next is not proved | Stop and ask |
| `treated` | The treatment reads the current declaration, so its `silver` table follows the new `SELECT` | `copy-source.ts#treatedLookupIn`. Stop and ask when an app reads that table |
| A table's `deletes` set to `LISTED` (a new removal list) | The Hub marks it with its table at the next start, and its keys leave `bronze` from then on | `apps/server/src/hub/copies/lake-lists.ts`, `conexus_extraction/update.py#_removes` |

Two rows are failures of a running copy, not choices: a changed `source` and a table taken out of
`declared` fail every round of a copy that marked it. Stop and ask before either.

## A connector the Factory writes

`factory.manifest.json`, which [the Factory](factory.md) writes in the connector's folder, maps each source to its operations and each
operation to its files, with an owner: `generated` (`operations/<id>.ts`) or `manual` (`definition.ts`,
`operations/index.ts`, `fake.ts`, recordings, skill). The Factory writes only generated files and the
manifest, and refuses before it writes:

- a generated file edited or removed by hand: change the plan and compose again, never the file;
- an operation whose file exists and is not the Factory's: rename the operation or move the file;
- a plan whose approval, base, source pin or evidence is not what was approved.

A new source revision re-plans with `factory plan --previous <plan.json>`: the plan lists the
operations `affected`, `unchanged`, `added` and `removed`. In `change.diff` only the files of
those operations differ, besides the manifest, which always does. A removed operation loses its
generated file; its wiring in the manual files stays for you to take out. Each
affected operation is a change to a connector in use, so read its row above and write what a running
copy sees before publishing. A manual file never changes by the Factory, so a changed operation id or
`output` still needs its wiring and its recordings changed by hand.
