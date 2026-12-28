---
title: Agents and Mastra
description: The server's Mastra instance, its storage, logger, traces, workflows, Studio and conversations, the Lab's own instance and the Mastra routes it opens, the models it hands the Builder, and what @conexus/agents exports.
packages:
  - "@conexus/server"
  - "@conexus/agents"
code:
  - apps/server/src/modules/agents/mastra/
  - apps/server/src/conversations-of.ts
  - packages/evals/fixtures/smoke.dataset.json
  - packages/agents/src/index.ts
---

# Agents and Mastra

The server runs one `Mastra` instance for its work, and the [Lab](#the-lab) a second, apart. The first is where the [Builder](../../docs/glossary.md#agents)'s agent is registered, where
conversations and traces are stored and where scheduled work runs. This page says how the server
puts it together and which parts Mastra gives and Conexus writes.
[The Builder](../apps/builder.md) has its own page.

## How it works

[`conversations-of.ts`](../../apps/server/src/conversations-of.ts) builds the instance through
`createMastra` in [`modules/agents/mastra/index.ts`](../../apps/server/src/modules/agents/mastra/index.ts). It registers the
Builder's agent and controller, the [copy](../../docs/glossary.md#data) workflow and the retention workflow, on one storage, one
logger and one observability setup.

### What Mastra gives and what Conexus writes

The versions are `@mastra/core` 1.91.0, `@mastra/pg` 1.41.1 and `@mastra/observability` 1.25.3.
A `dist/` path below is inside the installed `@mastra/core`, unless it names another package.

| Part | Native to Mastra | Written by Conexus |
| --- | --- | --- |
| Instance | The `Mastra` class (`dist/docs/references/reference-core-mastra-class.md`) | The options passed to it |
| Storage | `MastraCompositeStore` over `PostgresStore` (`dist/docs/references/reference-storage-composite.md`), with `ObservabilityStoragePostgresVNext` for traces (`@mastra/pg` `dist/storage/domains/observability/v-next/index.d.ts`) | The pool, the schema name and the retention ages ([`storage.ts`](../../apps/server/src/modules/agents/mastra/storage.ts)) |
| Retention | `retention` and `storage.prune()` (`dist/docs/references/reference-storage-retention.md`) | The daily workflow that calls it ([`retention.ts`](../../apps/server/src/modules/agents/mastra/workflows/retention.ts)) |
| Traces | `Observability` (`dist/docs/references/reference-observability-tracing-configuration.md`) with `MastraStorageExporter` (`@mastra/observability` `dist/docs/references/reference-observability-tracing-exporters-mastra-storage-exporter.md`) | The span types left out and the list length kept |
| Logger | The `MastraLogger` base class (`dist/logger/logger.d.ts`) | `HubLogger` ([`logger.ts`](../../apps/server/src/modules/agents/mastra/logger.ts)) |
| Schedules | A workflow's `schedule` field and `mastra.schedules` (`dist/docs/references/docs-workflows-scheduled-workflows.md`) | The daily prune's row and cron |
| Studio | `MastraServer` from `@mastra/fastify` (`dist/docs/references/docs-server-custom-adapters.md`) and `server.auth` (`dist/docs/references/docs-studio-auth.md`) | Where it mounts, its auth and its CORS ([`studio.ts`](../../apps/server/src/modules/agents/mastra/studio.ts)) |
| Conversations | The `AgentController`, threads and memory (`dist/docs/references/reference-agent-controller-agent-controller-class.md`) | Whose each conversation is, and how one is erased |

### The Lab

[`lab/lab.ts`](../../apps/server/src/modules/agents/mastra/lab/lab.ts) makes a `Mastra` of its own, in
schema `mastra_lab` of Mastra's database, with no retention or scheduler. Its traces and token metrics go
to the same schema, set up by [`observability.ts`](../../apps/server/src/modules/agents/mastra/observability.ts)
as the server's own are, so a turn has a price; the server's shutdown flushes them. After the server
answers, [`questions.ts`](../../apps/server/src/modules/agents/mastra/lab/questions.ts) puts the 40 invented
questions of `@conexus/evals` into one dataset whose id is its name; the same file again adds
nothing. A failed seed logs `LAB_SEED_FAILED`, and the next start tries again.

The operator estimates, starts and reads a comparison of the current version with a draft
(`/api/lab/estimates`, `/api/lab/comparisons`). The version under test is
[`agent.ts`](../../apps/server/src/modules/agents/mastra/lab/agent.ts), a bare data agent, not the
product's. [`preflight.ts`](../../apps/server/src/modules/agents/mastra/lab/preflight.ts) refuses
before any model call; [`job.ts`](../../apps/server/src/modules/agents/mastra/lab/job.ts) checks the
answer key on the lake and runs the round of `@conexus/evals`, one at a time in the process. The lake
is the configured company's, read in process as the configured person
([`lake-port.ts`](../../apps/server/src/modules/agents/mastra/lab/lake-port.ts)), and that company's
accounts pay; without `HUB_LAB_COMPANY` and `HUB_LAB_PERSON` nothing runs. A comparison is two
experiments of Mastra; how it ended is in the metadata of the current version's, which
[`experiments.ts`](../../apps/server/src/modules/agents/mastra/lab/experiments.ts) alone writes. One
with no outcome and no job reads as interrupted.

[`mount.ts`](../../apps/server/src/modules/agents/mastra/mount.ts) opens a fixed list of Mastra's
routes inside the server's API scope
([0102](../../docs/decisions/agents/0102-mastras-routes-behind-one-mount.md)), under `/api/lab/mastra`: the dataset list, one dataset, its
items, one item, the experiments, one experiment's results and one trace, as `@mastra/server`
declares and answers them. A guard admits the operator
only, and what it returns is the whole request context of the run. A Mastra failure of 500 or more
reaches the browser as a Problem.

### Storage

Mastra's tables live in a database of their own, schema `mastra`, reached by a login of their own
through a second pool. Mastra creates the tables at `prepare`, and Conexus changes them only through
Mastra's own calls. Traces, logs, metrics and the schedules' fire history are kept 14 days.

The retention workflow, `conexus-retention-prune`, runs every day at 03:30 in São Paulo. It calls
`storage.prune` with a limit of 50,000 rows per table and then deletes up to 50,000 of the copy
workflow's runs older than 14 days, one by one. When rows remain, it logs `RETENTION_STILL_DRAINING` and the next day goes on.

### Logger and traces

`HubLogger` sends Mastra's warnings and errors to the server's log as scalar fields only: error
name, status, code, Mastra's error id, Mastra's reading of a provider failure and the provider's
request id, never the message. Debug and
info lines are dropped. The same warnings and errors go to the trace whole.

The traces go to Mastra's database under the service name `conexus-hub`. Streamed model chunks get
no span, and a span keeps up to 500 items of a list, because a long conversation would otherwise
lose its newest messages. Mastra adds its `SensitiveDataFilter` by itself (`@mastra/observability`
`dist/docs/references/reference-observability-tracing-processors-sensitive-data-filter.md`). [Read a conversation's trace](../../docs/how-to/rastro-de-uma-conversa.md)
gives the query.

### Workflows

| Workflow | When it runs | What it does |
| --- | --- | --- |
| `conexus-retention-prune` | Daily at 03:30 | The retention above |

The instance sets `recovery: { workflows: 'off' }`, so a restart does not run again what a dead
process left running: that would repeat paid model calls. A schedule whose workflow is missing is
deleted after five misses, and a publish failure is logged as `SCHEDULE_PUBLISH_FAILED`. The
`recovery` option is typed in `dist/mastra/index.d.ts`, and the scheduler's options in
`dist/workflows/scheduler/types.d.ts`.
The [lake](../../docs/glossary.md#data)'s copy clock is not a Mastra workflow; [the lakehouse](../lakehouse/overview.md) has it.

### Start and stop

`prepare` creates Mastra's tables and calls the Builder controller's `init`, before the listeners
open. `start` starts the copy queue, then the copy clock, and calls `mastra.startWorkers()`.
On a signal, `settle` stops the copy clock and the scheduler, and waits for the copy starts in hand. `close` stops the Builder's machines, then calls
`mastra.shutdown()` and stops the copy queue.

### Models

The Builder asks for models through three functions the server supplies in
[`models.ts`](../../apps/server/src/modules/agents/mastra/models.ts):

- `defaultFor`: the model a new conversation starts on.
- `resolve`: the accounts that serve a model, one entry each, tried in order.
- `memoryFor`: the two models of the memory. `conexus:follow` follows the conversation's model;
  `conexus:auto` takes the cheap model of its provider.

The person and [company](../../docs/glossary.md#people-and-access) come from the conversation's `resourceId`. The accounts themselves belong
to the model-accounts [subject](../../docs/glossary.md#code).

### Conversations

Mastra keeps a conversation's messages and state. The [Hub](../../docs/glossary.md#the-product)'s database has a table for whose each
conversation is ([`modules/agents/conversations`](../../apps/server/src/modules/agents/conversations/)), but nothing in the
running server opens a conversation through it, so a Studio conversation has no row there. The server builds the
memory key as `company:<id>:project:<id>:person:<id>`, without the [project](../../docs/glossary.md#apps) part for a conversation
of no Projeto.

Removing a person, a Projeto or a company erases the conversations recorded in that table, and
not a Studio conversation.
[`conversation-threads.ts`](../../apps/server/src/modules/agents/mastra/conversation-threads.ts) deletes the
controller's session, the thread's task and goal state, its suspended runs, its background tasks,
the thread and its observational memory. The Hub deletes its own row last.

### The Studio

With `HUB_STUDIO=1` on a local origin, the server mounts Mastra's routes beside its own, behind the
Hub's Better Auth with sign-up off, so the Hub's cookie is the Studio's. The auth maps the
session's person, in the company `HUB_STUDIO_COMPANY` names, to the thread's `resourceId`
(`mapUserToResourceId`), as `company:<id>:person:<id>`, with no project part. Mastra's agent-controller routes do not use that mapping
([0050](../../docs/decisions/agents/0050-conversation-on-the-agent-controller.md);
`@mastra/server` `dist/agent-controller-0be6156d.js`): a client chooses
the `resourceId` there, and the isolation between companies on those routes is not proved.
`pnpm run studio` serves the screen. The server never starts with `MASTRA_DEV` set to anything but
`false`.

### The door of `@conexus/agents`

[`index.ts`](../../packages/agents/src/index.ts) exports `createBuilder`, `BUILDER_ID`,
`e2bMachines`, `HARNESS_APP_ID_KEY` and two types, `BuilderDeps` and `HarnessModels`. The server
imports that entry only in [`mastra/`](../../apps/server/src/modules/agents/mastra/); its settings also import
`MachineTemplate`, the machine template's schema and type, from `@conexus/agents/e2b`.

## Where it lives

| What | Code |
| --- | --- |
| The instance, storage, logger, models, Studio and the retention workflow | [`apps/server/src/modules/agents/mastra/`](../../apps/server/src/modules/agents/mastra/) |
| The wiring and lifecycle | [`conversations-of.ts`](../../apps/server/src/conversations-of.ts) |
| Whose conversation it is | [`modules/agents/conversations`](../../apps/server/src/modules/agents/conversations/) |
| The copy clock | [`lake-clock.ts`](../../apps/server/src/modules/lakehouse/ingestion/lake-clock.ts) |
| The agent's package | [`packages/agents/`](../../packages/agents/) |

## What exists today

One agent is registered, the Builder. No Hub screen or Hub API route opens a conversation: the
Studio, in a local Hub, is the only way in.

## How to change it

A new agent or workflow is registered in `conversationsOf`, not in a second `Mastra`. Read Mastra's
own documentation in `node_modules` at the pinned version before writing code
([the stack reference](../../docs/reference/stack.md)).

## Decisions and rules

- Mastra's database and login: [0010](../../docs/decisions/agents/0010-mastra-tables-own-database.md).
- The conversation on the agent controller: [0050](../../docs/decisions/agents/0050-conversation-on-the-agent-controller.md).
- The tracing path, superseded: [0052](../../docs/decisions/agents/0052-one-tracing-path-builder-to-grafana.md); Mastra's own tracing: [0068](../../docs/decisions/agents/0068-mastra-tracing-in-its-own-database.md).
- The Builder's folder, contract and the Studio: [0084](../../docs/decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md).
- Model defaults and served models: [0054](../../docs/decisions/agents/0054-model-defaults-and-served-models.md).
- Native before custom: [code C75](../../docs/guides/code.md).
