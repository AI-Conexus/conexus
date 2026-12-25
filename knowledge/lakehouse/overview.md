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
Bronze table per source table, and dbt builds the Silver and Gold tables on top.

[Reading](reading.md) says who reads what; [folders](folders.md), how tables are filed.

The lake holds rows, never credentials: the task receives its credential in a parameter that the
Hub [deletes when the round ends](round-parameter.md). The lake also does not serve apps; a round publishes the tables they declare into
the company's Neon project.

```mermaid
flowchart LR
  accTitle: The path of a copy
  accDescr: The clock or a person opens a round in the Hub. The Hub starts a Fargate task. Meltano's tap reads the company system and the target appends to raw. Athena merges raw into bronze. The task's end returns through EventBridge and SQS, the Hub closes the round and a dbt task builds silver and gold.
  CL[The Hub's clock or a person] --> H[Hub: opens the round]
  H -->|SSM parameter + ECS RunTask| T[Fargate task]
  T --> TAP[tap-conexus, Node, connector kit]
  TAP -->|reads| SYS[Company system]
  TAP --> TGT[target-conexus, Python]
  TGT -->|appends| RAW[(raw)]
  RAW -->|Athena MERGE| BR[(bronze)]
  T -->|STOPPED event| EB[EventBridge] --> Q[SQS] --> H2[Hub: closes the round]
  H2 --> DBT[dbt-athena task]
  BR --> DBT
  DBT --> SI[(silver)]
  DBT --> GO[(gold)]
```

## Where it lives

| Piece | What it does | Code |
| --- | --- | --- |
| Lake | One CloudFormation stack per company: a table bucket, four namespaces, a writer, a treater and a reader role, and Athena workgroups. An operator creates and deletes it from the Central | [`hub/lake`](../../apps/server/src/hub/lake/), [`infra/aws/lib/lake.ts`](../../infra/aws/lib/lake.ts) |
| Copy | A person with `manageCopies` marks a connection's tables, an interval and a start date | [`hub/copies`](../../apps/server/src/hub/copies/) |
| Clock | Each non-`MANUAL` copy keeps its next time, [whole read](passes.md) and [retry](passes.md) in its row; one timer waits for the earliest; a missed time gives one late round | [`lake-clock.ts`](../../apps/server/src/hub/copies/lake-clock.ts) |
| Round | One `lake_run` row per run, at most one open per connection; the Hub starts the task and keeps its ARN | [`lake-run.ts`](../../apps/server/src/hub/copies/lake-run.ts), [`hub/runs`](../../apps/server/src/hub/runs/) |
| Task | The `conexus-copia` task family; its image's entrypoint `conexus-copy` reads its parameter, runs Meltano, refreshes `bronze`, writes a result | [`entry.py`](../../apps/extraction/src/conexus_extraction/entry.py), [`Dockerfile`](../../apps/extraction/Dockerfile) |
| Tap | A Singer tap in TypeScript over `@conexus/connectors` | [`apps/extraction/tap`](../../apps/extraction/tap/) |
| Target | A Singer target on singer-sdk that appends to `raw` through PyIceberg and the `S3 Tables` REST catalog | [`target.py`](../../apps/extraction/src/conexus_extraction/target.py) |
| Updater | Brings `bronze` up to `raw`, round by round, with Athena `MERGE` | [`update.py`](../../apps/extraction/src/conexus_extraction/update.py) |
| End of a task | An EventBridge rule sends each `STOPPED` task to an SQS queue; the Hub reads it only while a round is open | [`infra/aws/lib/copy.ts`](../../infra/aws/lib/copy.ts), [`lake-queue.ts`](../../apps/server/src/hub/copies/lake-queue.ts) |
| Sweep | Closes a round whose task was lost or ran past 48 hours | [`lake-sweep.ts`](../../apps/server/src/hub/copies/lake-sweep.ts) |
| Treatment | SQL models proposed and approved in the Hub, built by a dbt-athena task and [swapped in after their tests](swap.md) | [`hub/treatment`](../../apps/server/src/hub/treatment/), [`treat.py`](../../apps/extraction/src/conexus_extraction/treat.py) |

The task image pins Python 3.13, Node 24, Meltano 4.4.1, singer-sdk 0.54.9, PyIceberg 0.12.0
and dbt-athena 1.11.2 ([`pyproject.toml`](../../apps/extraction/pyproject.toml), [`Dockerfile`](../../apps/extraction/Dockerfile)).

## How it works

1. The clock, or a person's "run now", calls `iniciarRodada`. It inserts the round and answers
   `QUEUED` without waiting.
2. The Hub puts the connector, [available tables](missing-tables.md), start date and unsealed
   credential in SSM SecureString `/conexus/copia/<companyId>/<runId>`. ECS Fargate starts with the
   company's writer role and the round id as `startedBy`.
3. Meltano runs `tap-conexus` into `target-conexus`, which checks the parameter before writing
   every 32 pages, at table end or past 5 minutes, only while the parameter still exists.
4. The updater merges pending rounds from `raw` into `bronze` and reads each applied table's size from
   its Iceberg `$snapshots` (`size_of`, null and logged `LAKE_SIZE_UNREAD` when unread). The state bucket gets counts and
   [progress](../../apps/extraction/src/conexus_extraction/progress.py), never row content.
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

6. The Hub reads the result, sets `ended_at` and outcome (`COMPLETE`, `ERROR` with a code, or `INTERRUPTED`) and
   deletes the parameter. See [treatment eligibility](passes.md) and
   [last copies](../../apps/server/src/hub/copies/lake-copy-runs.ts), with table times;
   [a day](../../apps/server/src/hub/copies/lake-day-runs.ts) lists copies and treatments;
   [log](../../apps/server/src/hub/copies/run-log.ts) answers the task's lines of known codes. The
   screen ends that log with why a run that fell did, from the run's record and not the task, so a
   round the Hub closed with no task says it too
   ([run detail](../../apps/web/src/hub/runs/components/run-detail.tsx)). A statement Athena refused
   is logged with its clause, Athena's query id, error type, error name and `Retryable`; its
   sentence only for a missing catalog object
   ([updater](../../apps/extraction/src/conexus_extraction/update.py)).

No lease: only queue, sweep, stop and leave end rounds ([0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md)).

The Singer catalog and copy rows keep Portuguese metadata. Screens get bilingual table labels,
descriptions and treated type words. The Hub looks up declared column descriptions by name;
discovered columns show source text in either language. Identifiers stay unchanged.

## The four areas

[`lake-areas.ts`](../../apps/server/src/platform/lake-areas.ts) lists them. The layers are
Bronze, Silver and Gold (on screen Bronze, Prata, Ouro;
[0090](../../docs/decisions/lakehouse/0090-the-layers-are-bronze-silver-gold.md)):

| Area | Layer | What it holds | Written by |
| --- | --- | --- | --- |
| `raw` | Bronze (landing) | Each round's rows as they arrived, tagged `_conexus_rodada` and `_conexus_ordem` | The copy task, append only |
| `bronze` | Bronze | One row per key, the latest | The copy task's Athena `MERGE` |
| `silver` | Silver | The connector's cleaned view of each copied table | The treatment task |
| `gold` | Gold | Tables built from a person's approved SQL model | The treatment task |

A table may sit in a [folder](folders.md); [grants](../access/permissions.md) say who reads it.

`raw` keeps a row only until `bronze` takes it, unless the table declares `history: true`.
Numbers without a declared precision become `decimal(38,9)`, rounded half up past the ninth place
([0083](../../docs/decisions/lakehouse/0083-money-takes-the-dictionarys-scale-and-rounds-past-it.md)).

## Live reads and copied reads

The access contract `CompanyData` describes both ways to read a company's system.

- **Live.** The connector executor calls the system at the moment of the read: `kind: 'OPERATION'`,
  through
  [`hub/data`](../../apps/server/src/hub/data/), which records each read it is asked for.
- **From the lake.** `TABLE` and `QUERY`, run in Athena as the person who asks, through the Hub's
  [lake read route](reading.md#reading-the-lake).

Apps may declare lake tables in their manifest's `data`. The Hub checks, at each send and publish,
that those tables and columns are marked in the company's copies, and a copy round publishes them into
the app's Neon schema ([reading](reading.md)).

## What applies to the whole lake

- **One company per lake.** Each company has its own stack, bucket and roles, tagged
  `conexus-empresa`. The Hub reaches AWS through a role session tagged with the company
  ([`aws-session.ts`](../../apps/server/src/platform/aws-session.ts)).
- **Each role touches its areas only.** The writer reaches `raw` and `bronze`; the treater reads
  `bronze` and creates tables in `silver` and `gold`; the reader reads `bronze`, `silver` and `gold`.
- **Which connectors copy.** A connector with an exclusive credential or no declared tables is
  refused (`unavailableFor` in
  [`copy-source.ts`](../../apps/server/src/hub/connectors/copy-source.ts)). Today that leaves
  Sankhya and Agenda Google; the Hub renews an OAuth login at a round's start and gives the task only
  its access key.

## What exists today

Marking a copy, the clock, rounds on Fargate, the four areas, the treatment and the lake read run.
Grants on
lake data exist by layer, by folder and by table for a group, a person or the whole company
([`hub/access`](../../apps/server/src/hub/access/)); the copied tables' lists, rounds and a
connection's tables show a member or a developer only what a grant reaches, and the owner and the
administrators everything. A published app calls its connectors within what the published version
declares, which publishing checked against who published, and the Acessos screen lists the apps
that read each connection. The screens' Silver and Gold lists are not filtered. Consultas reads a
table's rows through the lake read route; no agent reads them yet.

## How to change it

A new copyable source declares its tables in the connector kit. A new area changes
`lake-areas.ts`, the lake template and `infra/aws/lib/actions.ts` together; `lake-areas.test.ts`
checks they agree. A template change makes older lakes `LAKE_OUTDATED` to copy and treatment,
unless [`config-aws.ts`](../../apps/server/src/platform/config-aws.ts) lists their recipe.

## Decisions and rules

- The lake on AWS: [0070](../../docs/decisions/lakehouse/0070-copied-company-data-lives-in-a-lake-on-aws.md); the lab account: [0072](../../docs/decisions/lakehouse/0072-the-lab-aws-account-is-provisional.md).
- One stack per company: [0073](../../docs/decisions/lakehouse/0073-platform-by-cdk-one-stack-per-company.md); how the Hub reaches AWS: [0075](../../docs/decisions/lakehouse/0075-how-the-hub-reaches-aws.md).
- A copy as a Fargate task ending by a queue: [0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md); the credential in the task: [0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md).
- Who reads the lake: [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md), [0089](../../docs/decisions/lakehouse/0089-the-hub-decides-each-read.md), [0079](../../docs/decisions/lakehouse/0079-the-agent-reads-the-lake-neon-serves-apps.md) (the agent's tool is not built).
- The copy declared per table: [0080](../../docs/decisions/lakehouse/0080-copy-declared-per-table-raw-appends.md).
