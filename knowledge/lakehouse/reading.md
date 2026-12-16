---
title: Reading company data
description: What the Hub's screens, a company's apps and the agents' contract read of company data, what comes from the lake and what from Neon, who may read it and what each read records.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/hub-api"
code:
  - apps/server/src/hub/data/
  - apps/server/src/hub/saved-queries/
  - apps/server/src/platform/aws-athena.ts
  - apps/server/src/platform/aws-reader.ts
  - apps/web/src/hub/data/
  - apps/web/src/hub/explorer/
  - apps/web/src/platform/lake-read.ts
---

# Reading company data

Lake rows reach a reader in two ways. A person asks the Hub, which queries the lake with that
person's access. Or a copy round publishes them into the app's `dados_<projectId>` schema in the
company's Neon project, and the app reads them there.

## How it works

### Where each thing is read from

| Reader | What it reads | From | Admitted by | Recorded |
| --- | --- | --- | --- | --- |
| A published or preview app, `db.query` | Its own tables and the lake tables published to it | The company's Neon project | The app session; in the preview, `reachesAppData` too | Yes, after the answer, best effort; a `db.batch` leaves none |
| An app, a connector call | The system, now | The provider ([live](../connectors/live.md)) | The session, manifest and connection; in the preview, `reachesAppData`, role and grants too | Yes, once it reaches the read |
| The Projeto's data screen, also the Dados screens' Apps layer | The app's own tables, not the lake tables published to it | Neon | `viewAppData` | No |
| The lake read route | Tables of `bronze`, `silver` and `gold` | The lake, through Athena | Membership, then the person's [grants](../access/permissions.md) | Yes, before the answer |
| The Dados screens, other layers | Bronze, Silver and Gold tables: names, counts, rounds | The Hub's database | Role; Bronze lists, their counts and where a round stopped also filtered by grants | No |
| The agents' contract | A live operation | The provider | Grants and the turn | Yes |
| The agents' and the Builder's app data | The app's tables and the lake tables published to it | Neon | `reachesAppData`; the Builder also `useConversations` | Yes, except the Builder's count check |

### Reading the lake

`GET /api/companies/{companyId}/data/catalog` lists what the person reads, and
`POST /api/companies/{companyId}/data/read` takes a `TABLE` (`<layer>.<name>`) or a `QUERY` (Trino
SQL, where a name with no layer reads `bronze`). Both routes
([`routes.ts`](../../apps/server/src/hub/data/routes.ts)) ask the agents' contract as the
company's Assistant would. A read is held to 30 a minute per person and company; the catalog, which
starts no query, to none.

A read through the route waits 10 s for a table and 30 s for a query. The contract asked by an agent
waits 5 s for a query ([`aws-session.ts`](../../apps/server/src/platform/aws-session.ts)).

A table is named by its layer and its name, and its [folder](folders.md) is the start of the name:
`silver.vendas__pedidos`. The catalog lists the tables of the three layers that the person's reach
covers ([`lake-view.ts`](../../apps/server/src/hub/data/lake-view.ts)); an owner or an administrator
reaches all. `label` names a table in Portuguese; `localizedLabel` adds English, outside `gold`.

Each read enters the company's reader role with a session policy built from that reach, one Glue
table pattern per layer, folder or table
([`aws-reader.ts`](../../apps/server/src/platform/aws-reader.ts)). An owner or an administrator
enters with no policy. A reach whose policy passes 2,048 characters is narrowed to the table asked,
or to what covers the tables the query names; the narrowing only removes, so a name the Hub misses
in the SQL is refused.

| The read | Answer |
| --- | --- |
| Rows | `ROWS`: at most 200, `more` if there were more, and the oldest copy time of the tables read |
| A `TABLE` the catalog does not list, or a person whose grants cover nothing | `NOT_IN_CATALOG`, with no call to AWS |
| A query naming a table outside the reach | No row and no column: `NOT_IN_CATALOG` or `QUERY_REFUSED`, which may differ from an absent table's |
| A query Athena refuses, or naming too many tables for one policy | `QUERY_REFUSED`, with the account, ARNs and lake names removed |
| No lake, or one of a recipe the Hub does not read | `LAKE_NOT_READY` |
| Athena throttles, runs out of time or does not answer | `BUSY`, `DEADLINE` or `UNREACHABLE` |

### From the lake to Neon

When a copy round starts, the Hub plans a publication
([`publications.ts`](../../apps/server/src/hub/apps/publications.ts)): each copied table of the
round that an app's preview or published version names in its manifest's `data`, with the declared
columns, the table's key and, if set, a window of months. After `bronze` is updated without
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

- `catalog.ts` lists the systems the principal may use ([permissions](../access/permissions.md))
  and the lake tables the person reads, or `CATALOG_UNAVAILABLE`.
- `live.ts` reads a system through the Assistant's door, and `funnel.ts` writes through it. Both
  need a turn bound; without one the answer is `NOT_GRANTED`.
- `lake.ts` answers a `TABLE` or a `QUERY` as above, only for the Assistant at the company; anyone
  else's catalog lists no table.

`main.ts` hands it to the screens' two lake routes and to no agent, so the agent's read of the lake that
[0079](../../docs/decisions/lakehouse/0079-the-agent-reads-the-lake-neon-serves-apps.md) decided has
no tool yet.

### The roles

[`may-use.ts`](../../apps/server/src/hub/identity/may-use.ts) gives a person who is owner or
administrator every table and operation, and another person what was granted
([permissions](../access/permissions.md)). An agent is also held to what its version declares, and
a published version to the declaration alone.

### The record of reads

One writer, `record.ts`, inserts into `data.data_read` in the Hub's database: who, through which
agent (`EXPLORER` for a read through the lake read route), the verb (`SAMPLE`, `QUERY`, `LIVE`), the tables, the query, the outcome, the row count and
the time, never a row. Row policy keeps it to the company.

Rows an agent or the Builder reads from app data, and a contract read, a lake read included, leave
their line before they return; without it they do not return. A live call that reaches the system is recorded by the
connectors. The Builder's count-only check, a read stopped before the provider and some refusals
leave none. The edge ([`db.ts`](../../apps/edge/src/db.ts)) tells the Hub of an app's `db.query` after the app has
its answer, once more if the first may not have landed; the Hub writes it
([`read-notice.ts`](../../apps/server/src/hub/apps/read-notice.ts)); a conference's query leaves no
line.

Owners and administrators see it in Configurações, **Registro de dados**: 50 reads a page, filtered
by person, agent and result (the screen offers no table for that filter), and an export of up to 5,000 reads of a period. The tab with the
administration record is the owner's.

### Saved queries

The Explorer keeps a query by name for one member (`hub/saved-queries`); nobody else reads it.

### The first rows of a table

The Explorer and a table's page in Dados read a table's first rows through one query,
[`lake-read.ts`](../../apps/web/src/platform/lake-read.ts): the same cache key, so opening one after
the other reads the lake once. The same file says why a read brought no rows (busy, not granted, over
the company's reads) in one sentence per answer, for both screens.

## Where it lives

| Part | Where |
| --- | --- |
| Contract binding, lake read, record and their routes | [`hub/data`](../../apps/server/src/hub/data/) |
| Reader session and its policy; the Athena query | [`aws-reader.ts`](../../apps/server/src/platform/aws-reader.ts), [`aws-athena.ts`](../../apps/server/src/platform/aws-athena.ts) |
| Registro screen | [`apps/web/src/hub/data`](../../apps/web/src/hub/data/) |
| The Explorer | [`apps/web/src/hub/explorer`](../../apps/web/src/hub/explorer/) |
| A table's first rows and why there are none, for the Explorer and the table page | [`lake-read.ts`](../../apps/web/src/platform/lake-read.ts) |
| App data: reads, reach, publication plan | [`hub/apps`](../../apps/server/src/hub/apps/) |
| Lists of copied tables and rounds | [`lake-list.ts`](../../apps/server/src/hub/copies/lake-list.ts), [`lake-view.ts`](../../apps/server/src/hub/copies/lake-view.ts) |
| A round as the screens see it; how it closes and stores counts | [`lake-run-view.ts`](../../apps/server/src/hub/copies/lake-run-view.ts), [`lake-close.ts`](../../apps/server/src/hub/copies/lake-close.ts) |

## What exists today

The catalog and lake read routes, app reads from Neon, publication of lake tables to apps, live calls of apps,
the metadata screens and the Registro run.
Nothing on `main` calls the Builder's door to app data or the agents' read of app data, and no agent
calls the contract.

## How to change it

A new kind of read goes through `hub/data` or leaves its line with the same writer, `recordRead`.
A new column of the record changes [`tables.ts`](../../apps/server/src/hub/data/tables.ts) with a
migration, with `record.ts`, `reads.ts` and the wire shape in
[`data-reads.ts`](../../packages/hub-api/src/data-reads.ts).

## Decisions and rules

- Who reads the lake: [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md);
  the Hub decides each read:
  [0089](../../docs/decisions/lakehouse/0089-the-hub-decides-each-read.md).
- The agent reads the lake, Neon serves apps:
  [0079](../../docs/decisions/lakehouse/0079-the-agent-reads-the-lake-neon-serves-apps.md).
- Record lines outlive the person: [data D17](../../docs/guides/data.md); the app's database is
  asked outside a Hub transaction: D22.
