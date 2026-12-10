---
title: Reading company data
description: What the Hub's screens, a company's apps and the agents' contract read of company data, what comes from the lake and what from Neon, who may read it and what each read records.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/hub-api"
code:
  - apps/server/src/hub/data/
  - apps/web/src/hub/data/
  - apps/server/src/platform/aws-reader.ts
  - apps/server/src/platform/aws-athena.ts
---

# Reading company data

Lake rows reach a reader in two ways: the Assistant's `TABLE` and `QUERY` reads, which Athena answers
as the person, and a copy round, which publishes them into the app's `dados_<projectId>` schema in
the company's Neon project, where apps read them.

## How it works

### Where each thing is read from

| Reader | What it reads | From | Admitted by | Recorded |
| --- | --- | --- | --- | --- |
| A published or preview app, `db.query` | Its own tables and the lake tables published to it | The company's Neon project | The app session; in the preview, `reachesAppData` too | Yes, after the answer, best effort; a `db.batch` leaves none |
| An app, a connector call | The system, now | The provider ([live](../connectors/live.md)) | The session, manifest and connection; in the preview, `reachesAppData`, role and grants too | Yes, once it reaches the read |
| The Projeto's data screen, also the Dados screens' Apps layer | The app's own tables, not the lake tables published to it | Neon | `viewAppData` | No |
| The Dados screens, other layers | Copied, treated and business tables: names, counts, rounds | The Hub's database | Role; copied lists, their counts and where a round stopped also filtered by grants | No |
| The Assistant, a `TABLE` or `QUERY` read | The copied, treated and model tables the person may read | The lake, through Athena as the person | Role and grants (`mayReadLake`), then the marks in Lake Formation | Yes |
| The agents' contract | A live operation | The provider | Grants and the turn | Yes |
| The agents' and the Builder's app data | The app's tables and the lake tables published to it | Neon | `reachesAppData`; the Builder also `useConversations` | Yes, except the Builder's count check |

The last two rows have no caller on `main`.

### The adapter that queries the lake

The platform reads the lake as the asker; `lake.ts` of `hub/data` is its one caller. It enters the
lake's reader role from the Hub's session of that company and lake, with the asker's session tags:
the company and the person, and either `conexus-gestor` for an owner or administrator or one
`conexus-g-<team>` tag for each team of a member
([`aws-reader.ts`](../../apps/server/src/platform/aws-reader.ts)). STS takes 50 tags and two go to
the company and the person, so a member of more than 48 teams gets no session: the read answers
`NOT_GRANTED` and the Hub logs `LAKE_READER_TOO_MANY_GROUPS`. A session is kept for the same lake
and tags, for up to 256 askers, so a change of role or team is another session at the next read.
Lake Formation then decides what the query sees, by the marks in it
([permissions](../access/permissions.md)).

The query runs in the lake's Athena workgroup, is stopped at its verb's deadline (`TABLE` 10 s,
`QUERY` 5 s) and brings at most 200
rows, with `more` when there is one beyond them
([`aws-athena.ts`](../../apps/server/src/platform/aws-athena.ts)). A table the asker may not see
answers as one that does not exist (`NOT_FOUND`). A query Athena refuses, or a result too large,
answers `QUERY_REFUSED`, with the reason stripped of account, lake and role names.

### From the lake to Neon

When a copy round starts, the Hub plans a publication
([`publications.ts`](../../apps/server/src/hub/apps/publications.ts)): each copied table of the
round that an app's preview or published version names in its manifest's `data`, with the declared
columns, the table's key and, if set, a window of months. After `current` is updated without
failure, the task writes each table into the schema `dados_<projectId>`, one at a time
([`publish.py`](../../apps/extraction/src/conexus_extraction/publish.py)). A table that fails does
not stop the others; the round then closes with `COPY_PUBLISH_FAILED`, naming the first.

An app's code runs as one login for whoever opens it. `reachesAppData`
([`data-reach.ts`](../../apps/server/src/hub/apps/data-reach.ts)) passes who reads every table;
anyone else only if they may read each lake table the versions name and `dados_<projectId>` holds
no table beyond the declared aliases. A send, a publish, the opening of the preview and every call of
a preview or conference session ask it. The published app does not: whoever is admitted to it reads
what was published to it, and publishing checked the publisher.

### The agents' contract

[`hub/data`](../../apps/server/src/hub/data/) binds the contract `CompanyData`
([`company-data.ts`](../../packages/hub-api/src/company-data.ts)) to who asks and where:

- `catalog.ts` lists the systems the principal may use ([permissions](../access/permissions.md)), or
  `CATALOG_UNAVAILABLE`.
- `live.ts` reads a system through the Assistant's door, and `funnel.ts` writes through it. Both
  need a turn bound; without one the answer is `NOT_GRANTED`.
- `lake.ts` answers a `TABLE` or `QUERY`, and `lake-view.ts` says what the person reads of the lake:
  the copied tables of `current`, the treated ones of `tratado` and the models' of `negocio`, by
  their grants (`mayReadLake`). Only the Assistant in a company place reads the lake; another
  consumer gets `NOT_IN_CATALOG` until #1691 and #1703 name theirs. The catalog says its dialect:
  `TRINO`.
- A `TABLE` the catalog lists is read as `select * from "<name>" limit 201` in its area. One it does
  not list answers `NOT_IN_CATALOG` and Athena is not called. A listed table the engine does not show
  answers the same, and asks the marks to be made again.
- A `QUERY` runs in `current` as the person; its answer carries the oldest copy time of the listed
  tables it names. A company with no ready lake, or a recipe the Hub does not read, is `LAKE_NOT_READY`.
- Each read leaves a `SAMPLE` or `QUERY` line with the tables named and the row count, never a row.

`main.ts` builds it and hands it to the route `readCompanyData`, and to no agent yet. The route
allows a person 30 reads a minute in a company; the next answers 429 `LAKE_READS_EXCEEDED`, since
every read starts an Athena query and all companies share the account's query quota.

### The roles

[`may-use.ts`](../../apps/server/src/hub/identity/may-use.ts) gives a person who is owner or
administrator every table and operation, and another person what was granted
([permissions](../access/permissions.md)). An agent is also held to what its version declares, and
a published version to the declaration alone. The lake's AWS reader role is entered only by the
Hub, in a session that carries the company ([lakehouse](overview.md)).

### The record of reads

One writer, `record.ts`, inserts into `data.data_read` in the Hub's database: who, through which
agent, the verb (`SAMPLE`, `QUERY`, `LIVE`), the tables, the query, the outcome, the row count and
the time, never a row. Row policy keeps it to the company.

Rows an agent or the Builder reads from app data, and a contract read, leave their line before they
return; without it they do not return. A live call that reaches the system is recorded by the
connectors. The Builder's count-only check, a read stopped before the provider and some refusals
leave none. The edge ([`db.ts`](../../apps/edge/src/db.ts)) tells the Hub of an app's `db.query` after the app has
its answer, once more if the first may not have landed; the Hub writes it
([`read-notice.ts`](../../apps/server/src/hub/apps/read-notice.ts)); a conference's query leaves no
line.

Owners and administrators see it in Configurações, **Registro de dados**: 50 reads a page, filtered
by person, agent and result (the screen offers no table for that filter), and an export of up to 5,000 reads of a period. The tab with the
administration record is the owner's.

## Where it lives

| Part | Where |
| --- | --- |
| Contract binding, record, record routes | [`hub/data`](../../apps/server/src/hub/data/) |
| Registro screen | [`apps/web/src/hub/data`](../../apps/web/src/hub/data/) |
| App data: reads, reach, publication plan | [`hub/apps`](../../apps/server/src/hub/apps/) |
| Lists of copied tables and rounds | [`lake-list.ts`](../../apps/server/src/hub/copies/lake-list.ts), [`lake-view.ts`](../../apps/server/src/hub/copies/lake-view.ts) |
| A round as the screens see it; how it closes and stores counts | [`lake-run-view.ts`](../../apps/server/src/hub/copies/lake-run-view.ts), [`lake-close.ts`](../../apps/server/src/hub/copies/lake-close.ts) |

## What exists today

App reads from Neon, publication of lake tables to apps, live calls of apps, the metadata screens,
the Registro and the lake reads of `TABLE` and `QUERY` run. Only the route `readCompanyData` calls
the agents' contract, for the Assistant in a company place; no agent's tool, no Builder door and no
screen reads the lake yet.

## How to change it

A new kind of read goes through `hub/data` or leaves its line with the same writer, `recordRead`.
A new column of the record changes [`tables.ts`](../../apps/server/src/hub/data/tables.ts) with a
migration, with `record.ts`, `reads.ts` and the wire shape in
[`data-reads.ts`](../../packages/hub-api/src/data-reads.ts).

## Decisions and rules

- Who reads the lake: [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md).
- The agent reads the lake, Neon serves apps:
  [0079](../../docs/decisions/lakehouse/0079-the-agent-reads-the-lake-neon-serves-apps.md).
- Record lines outlive the person: [data D17](../../docs/guides/data.md); the app's database is
  asked outside a Hub transaction: D22.
