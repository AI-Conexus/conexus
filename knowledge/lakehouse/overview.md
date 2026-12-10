---
title: Lakehouse
description: Each company's copy of its systems on AWS, from the connector kit through a Fargate task with Meltano to Iceberg tables in its own table bucket, refreshed with Athena and treated with dbt; what reads it today and what does not.
packages:
  - "@conexus/server"
  - "@conexus/connectors"
  - "@conexus/tap"
  - "@conexus/infra-aws"
code:
  - apps/server/src/hub/copies/
  - apps/server/src/hub/runs/
  - apps/server/src/hub/lake/
  - apps/server/src/hub/treatment/
  - apps/server/src/platform/aws-copy.ts
  - apps/server/src/platform/aws-session.ts
  - apps/server/src/platform/lake-areas.ts
  - apps/server/src/hub/connectors/copy-source.ts
  - apps/extraction/
  - infra/aws/lib/
  - packages/hub-api/src/company-data.ts
---

# Lakehouse

The lakehouse is each company's copy of the systems it connects, kept on AWS as Iceberg tables.
A copy runs as a task on Fargate: Meltano reads the source through the same connector kit the
live reads use, and writes the rows into the company's own `S3 Tables` bucket. Athena keeps a
current table per source table, and dbt builds treated and business tables on top.

[Reading company data](reading.md) says who reads what, from the lake or from Neon.

The lake holds rows, never credentials: the task receives its credential in a parameter that the
Hub deletes when the round ends. The lake also does not serve apps; a round publishes the tables they declare into
the company's Neon project.

```mermaid
flowchart LR
  accTitle: The path of a copy
  accDescr: The clock or a person opens a round in the Hub. The Hub starts a Fargate task. Meltano's tap reads the company system and the target appends to raw. Athena merges raw into current. The task's end returns through EventBridge and SQS, the Hub closes the round and a dbt task builds tratado and negocio.
  CL[The Hub's clock or a person] --> H[Hub: opens the round]
  H -->|SSM parameter + ECS RunTask| T[Fargate task]
  T --> TAP[tap-conexus, Node, connector kit]
  TAP -->|reads| SYS[Company system]
  TAP --> TGT[target-conexus, Python]
  TGT -->|appends| RAW[(raw)]
  RAW -->|Athena MERGE| CUR[(current)]
  T -->|STOPPED event| EB[EventBridge] --> Q[SQS] --> H2[Hub: closes the round]
  H2 --> DBT[dbt-athena task]
  CUR --> DBT
  DBT --> TR[(tratado)]
  DBT --> NE[(negocio)]
```

## Where it lives

| Piece | What it does | Code |
| --- | --- | --- |
| Lake | One CloudFormation stack per company: a table bucket, four namespaces, a writer, a treater and a reader role, and Athena workgroups. An operator creates and deletes it from the Central | [`hub/lake`](../../apps/server/src/hub/lake/), [`infra/aws/lib/lake.ts`](../../infra/aws/lib/lake.ts) |
| Copy | A person with `manageCopies` marks a connection's tables, an interval and a start date | [`hub/copies`](../../apps/server/src/hub/copies/) |
| Clock | Each non-`MANUAL` copy keeps its next time, [whole read](passes.md) and [retry](passes.md) in its row; one timer waits for the earliest; a missed time gives one late round | [`lake-clock.ts`](../../apps/server/src/hub/copies/lake-clock.ts) |
| Round | One `lake_run` row per run, at most one open per connection; the Hub starts the task and keeps its ARN | [`lake-run.ts`](../../apps/server/src/hub/copies/lake-run.ts), [`hub/runs`](../../apps/server/src/hub/runs/) |
| Task | The `conexus-copia` task family; its image's entrypoint `conexus-copy` reads its parameter, runs Meltano, refreshes `current`, writes a result | [`entry.py`](../../apps/extraction/src/conexus_extraction/entry.py), [`Dockerfile`](../../apps/extraction/Dockerfile) |
| Tap | A Singer tap in TypeScript over `@conexus/connectors` | [`apps/extraction/tap`](../../apps/extraction/tap/) |
| Target | A Singer target on singer-sdk that appends to `raw` through PyIceberg and the `S3 Tables` REST catalog | [`target.py`](../../apps/extraction/src/conexus_extraction/target.py) |
| Updater | Brings `current` up to `raw`, round by round, with Athena `MERGE` | [`update.py`](../../apps/extraction/src/conexus_extraction/update.py) |
| End of a task | An EventBridge rule sends each `STOPPED` task to an SQS queue; the Hub reads it only while a round is open | [`infra/aws/lib/copy.ts`](../../infra/aws/lib/copy.ts), [`lake-queue.ts`](../../apps/server/src/hub/copies/lake-queue.ts) |
| Sweep | Closes a round whose task was lost or ran past 48 hours | [`lake-sweep.ts`](../../apps/server/src/hub/copies/lake-sweep.ts) |
| Treatment | SQL models proposed and approved in the Hub, built by a dbt-athena task | [`hub/treatment`](../../apps/server/src/hub/treatment/), [`treat.py`](../../apps/extraction/src/conexus_extraction/treat.py) |

The task image pins Python 3.13, Node 24, Meltano 4.4.1, singer-sdk 0.54.9, PyIceberg 0.12.0
and dbt-athena 1.11.2 ([`pyproject.toml`](../../apps/extraction/pyproject.toml), [`Dockerfile`](../../apps/extraction/Dockerfile)).

## How it works

1. The clock, or a person's "run now", calls `iniciarRodada`. It inserts the round and answers
   `QUEUED` without waiting.
2. The Hub builds the task's spec: the connector, the tables, the start date and the credential
   opened from its seal. It stores the spec as an SSM SecureString under
   `/conexus/copia/<companyId>/<runId>` and calls ECS `RunTask` with `launchType: 'FARGATE'`, the
   company's writer role and the round's id as `startedBy`.
3. In the task, Meltano runs `tap-conexus` into `target-conexus`, which writes every 32 pages, at a
   table's end or past 5 minutes. Before each write it checks that its parameter still exists.
4. The updater merges each pending round from `raw` into `current`, then writes a result object
   with counts, never a row's content, to the state bucket. Its
   [progress](../../apps/extraction/src/conexus_extraction/progress.py) goes beside it, for screens.
5. ECS emits `STOPPED`; the event reaches the Hub's queue:

```ts title="infra/aws/lib/copy.ts"
new events.Rule(stack, 'CopyStopped', {
  eventPattern: {
    source: ['aws.ecs'],
    detailType: ['ECS Task State Change'],
    detail: { clusterArn: [cluster.clusterArn], lastStatus: ['STOPPED'] },
  },
  targets: [new targets.SqsQueue(queue, { deadLetterQueue: deadLetters })],
})
```

6. The Hub reads the result, closes the round as `COMPLETE`, `ERROR` with a code, or
   `INTERRUPTED`, and deletes the parameter. [What a pass keeps](passes.md) says which rounds treat.
   [Rodadas](../../apps/server/src/hub/copies/lake-copy-runs.ts) shows table times.

A round is open until `ended_at` is set, and its `outcome` says how it closed. Nothing leases
the task; only the queue and the sweep end a started round ([0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md)).

## The four areas

[`lake-areas.ts`](../../apps/server/src/platform/lake-areas.ts) is the server's one list:

| Area | What it holds | Written by |
| --- | --- | --- |
| `raw` | Each round's rows as they arrived, tagged `_conexus_rodada` and `_conexus_ordem` | The copy task, append only |
| `current` | One row per key, the latest | The copy task's Athena `MERGE` |
| `tratado` | The connector's cleaned view of each copied table | The treatment task |
| `negocio` | Tables built from a person's approved SQL model | The treatment task |

`raw` keeps a row only until `current` takes it, unless the table declares `history: true`.
Numbers without a declared precision become `decimal(38,9)`, rounded half up past the ninth place
([0083](../../docs/decisions/lakehouse/0083-money-takes-the-dictionarys-scale-and-rounds-past-it.md)).

## Folders, and moving a table

A folder is the start of a table's name: `vendas__pedidos` is the table `pedidos` in the folder
`vendas`, with one level of subfolder at most. A layer's folders are the ones its table names carry
plus the empty ones a person made, which have a row in `copies.lake_folder`
([`lake-folders.ts`](../../apps/server/src/hub/copies/lake-folders.ts)). `GET
.../lake-layers/{layer}/folders` lists those the viewer's marks reach; `POST` there makes one.

A `silver` or `gold` table moves with `POST .../lake-layers/{layer}/tables/{table}/move`
([`table-move.ts`](../../apps/server/src/hub/treatment/table-move.ts)); `GET .../readers` lists
first the business treatments that read it. A move renames the table:

- in the lake, with S3 Tables `RenameTable`;
- where it is written: the model's name for `gold`, `copies.lake_table.silver_name` for `silver`,
  whose `bronze` name stays the copy's;
- in each treatment that reads it, as a new version marked `renamed`, with only the table name
  changed in the SQL. A read with no alias takes the old name as one. The active version's rewrite
  is approved by who moved the table; an open proposal is written again after it.

A `bronze` table stays in its connector's folder, and apps read only `bronze` names, so a move
reaches no app. A mark names a table by id, so it holds after a move.

The lake and the Hub's database share no transaction: the lake is renamed first.

| What fails | What stays | How it ends |
| --- | --- | --- |
| AWS does not answer the rename | nothing changed | `COPY_AWS_UNAVAILABLE`; move again |
| The lake already holds a table by the new name | nothing changed | `LAKE_TABLE_NAME_TAKEN` |
| The rename happened and the record failed | the lake has the new name, the Hub the old one | move again: AWS finds no table by the old name, which counts as renamed, and the record is written |
| The same, and a treatment runs before the move is repeated | the run builds the old name again beside the renamed table | moving again answers `LAKE_TABLE_NAME_TAKEN`: the operator drops one of the two in the lake |
| A treatment writes a column as `silver.pedidos.id` | nothing changed | `LAKE_TABLE_MOVE_UNREWRITABLE`, naming the treatment |
| A treatment run is open | nothing changed | `LAKE_TABLE_MOVE_TREATING` |

A moved table's last run shows again after the next treatment, since runs are kept by model name.

## Live reads and copied reads

The access contract `CompanyData` describes both ways to read a company's system, and
today nothing calls it: `main.ts` leaves out the `data` and `access` subjects.

- **Live.** The connector executor calls the system at the moment of the read: `kind: 'OPERATION'`,
  through
  [`hub/data`](../../apps/server/src/hub/data/), which records each read it is asked for.
- **From the lake.** A `TABLE` or `QUERY` read is the copy's path, and today the contract answers
  it with `NOT_IN_CATALOG`
  ([`company-data.ts`](../../packages/hub-api/src/company-data.ts)):

```ts title="packages/hub-api/src/company-data.ts"
if (request.kind !== 'OPERATION') return NOT_IN_CATALOG
```

:::warning
The Hub does not query the lake yet. The server has no Athena client, and the reader role exists
in the lake's template but nothing assumes it. Only the copy and treatment tasks run Athena. The
agents cannot read the rows.
:::

Apps may declare lake tables in their manifest's `data`. The Hub checks, at each send and publish,
that those tables and columns are marked in the company's copies, and a copy round publishes them into
the app's Neon schema ([reading](reading.md)).

## What applies to the whole lake

- **One company per lake.** Each company has its own stack, bucket and roles, tagged
  `conexus-empresa`. The Hub reaches AWS through a role session tagged with the company
  ([`aws-session.ts`](../../apps/server/src/platform/aws-session.ts)).
- **Each role touches its areas only.** The writer reaches `raw` and `current`; the treater reads
  `current` and creates tables in `tratado` and `negocio`.
- **Which connectors copy.** A connector with an exclusive credential or no declared tables is
  refused (`unavailableFor` in
  [`copy-source.ts`](../../apps/server/src/hub/connectors/copy-source.ts)). Today that leaves
  Sankhya and Agenda Google; the Hub renews an OAuth login at a round's start and gives the task only
  its access key.

## What exists today

Marking a copy, the clock, rounds on Fargate, the four areas and the treatment all run. Grants on
lake data exist by layer and by table for a group, a person or the whole company
([`hub/access`](../../apps/server/src/hub/access/)); the copied tables' lists, rounds and a
connection's tables show a member or a developer only what a grant reaches, and the owner and the
administrators everything. A published app calls its connectors within what the published version
declares, which publishing checked against who published, and the Acessos screen lists the apps
that read each connection. The treated and business lists are not filtered yet. Reading the lake
from the Hub does not exist.

## How to change it

A new copyable source declares its tables in the connector kit. A new area changes
`lake-areas.ts`, the lake template and `infra/aws/lib/actions.ts` together; `lake-areas.test.ts`
checks they agree. A change to the template makes older lakes answer `LAKE_OUTDATED` to the
treatment until they are updated.

## Decisions and rules

- The lake on AWS: [0070](../../docs/decisions/lakehouse/0070-copied-company-data-lives-in-a-lake-on-aws.md); the lab account: [0072](../../docs/decisions/lakehouse/0072-the-lab-aws-account-is-provisional.md).
- One stack per company: [0073](../../docs/decisions/lakehouse/0073-platform-by-cdk-one-stack-per-company.md); how the Hub reaches AWS: [0075](../../docs/decisions/lakehouse/0075-how-the-hub-reaches-aws.md).
- A copy as a Fargate task ending by a queue: [0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md); the credential in the task: [0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md).
- Who reads the lake: [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md), [0079](../../docs/decisions/lakehouse/0079-the-agent-reads-the-lake-neon-serves-apps.md) (the agent's side is not built).
- The copy declared per table: [0080](../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md).
