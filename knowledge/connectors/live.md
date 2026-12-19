---
title: Live calls through connectors
description: The Hub's one executor for live reads and writes, who calls it today (published and preview apps) and the doors built for the Assistant, the Builder and saved tools.
packages:
  - "@conexus/server"
  - "@conexus/connectors"
  - "@conexus/app-contract"
code:
  - apps/server/src/hub/connectors/
---

# The live path

A [live call](../../docs/glossary.md#live-call) is a read or a write made while someone waits. Every one goes through the [kit](../../docs/glossary.md#kit). A bare
file name here is in `apps/server/src/hub/connectors/`.

## How it works

### One executor

`testing.ts` (`openedIn`) opens the sealed credential; `executor.ts`, `send.ts` and `wire.ts`
call the provider with it. For each call:

1. the request is built with the kit's `toRequest`, on the [connector](../../docs/glossary.md#connector)'s fixed origin, or on a loopback
   double named by `HUB_CONNECTOR_ORIGINS`;
2. the token comes from a session: `limits.ts` keeps one process session per pasted login, and
   `tokens.ts` makes OAuth a token source with a lease in the database, because a refresh may serve
   once;
3. the call is sent with a deadline, a 2 MiB cap on the answer and no redirect, one call per
   [connection](../../docs/glossary.md#connection) at a time; a read's 429 is waited once when its wait fits, and a 5xx is `UNREACHABLE` with no
   new attempt;
4. secrets are redacted (not in a read's 2xx), the body is read with the kit's `parseJson` and the
   connector's `numbers`, and
   the operation's `answer` gives the result.

`read.ts` runs a read with `session.call`; `check.ts` is **Testar**, which sends only the connector's
`check`; `write.ts` runs a write with `session.once`.

A read first asks whether the speaker may use the operation
([permissions](../access/permissions.md)), then checks the input against the kit's schema. Each live
read leaves a line in the data record before its answer returns; if the line cannot be written, the
value does not return. A [copy](../../docs/glossary.md#copy)'s run leaves none.

### Who calls it

| [Door](../../docs/glossary.md#door) | File | Called today by |
| --- | --- | --- |
| An [app](../../docs/glossary.md#app)'s call | `app-calls.ts` | published and [preview](../../docs/glossary.md#preview) apps, on the [Hub](../../docs/glossary.md#hub)'s edge listener (`/api/app-connector-calls`) |
| The [Assistant](../../docs/glossary.md#assistant) | `assistant-port.ts` | the [company](../../docs/glossary.md#company) data contract of [`hub/data`](../../apps/server/src/hub/data/) and the saved tools' door; nothing reaches either |
| The [Builder](../../docs/glossary.md#builder) | `builder-port.ts` | nothing |
| A saved tool | `tool-door.ts` | the edge route `/api/tool-connector-calls` exists; nothing opens a call |

An app's call reads only what its manifest declares. A published [version](../../docs/glossary.md#version) is held to what it declares,
which publishing checked against who published; the preview is also held to the [role](../../docs/glossary.md#role) of who uses it.
Every refusal of admission is the same `NOT_GRANTED`. The app receives the provider's status, code and
message, never the body of a refusal. The app's types come from
[`calls.ts`](../../packages/connectors/src/calls.ts), for `sankhya` and `mercado-livre`.

The Builder's catalog (`builder-port.ts`) and the live kit's offered reads (`kit-reads.ts`)
use `portugueseOf` for labels and summaries. The Hub's screen catalog sends both languages instead.
Neither path changes the operation id.

In the agent doors a run or turn calls at most 50 times (`CONNECTOR_CALLS_PER_TURN`); an app's calls
have no such cap. An OK read for a model is cut by `cut.ts`.

### A write

`write.ts` takes only the operations in the connector's `writes`; the read door refuses
a write, and the Hub reads only class `read` from `operations`. It checks that the connection is chosen and offered, reads the role again, then checks the
input and sends once. It never sends a write again, not even on `TOKEN_EXPIRED`, keeps no record
before the send and holds no later write back. A send whose end is unknown is `WRITE_UNCERTAIN`. The
connector declares what only the provider knows: `uncertain(native)`, `idOf(value)` (the one value a
log prints) and `fixed` input fields that only whoever configures the tool sets.

Nothing on `main` offers an agent a write tool today.

A Sankhya order enters by `POST /v1/vendas/pedidos`, which needs a model note and takes the TOP from
it, or by `CACSP.incluirNota`, which takes the TOP directly (`conexus-e245-write-path-study`).

### Where the operation ids are kept

The operation ids (`pedidos`, `lancarPedido`) are kept outside the kit by an app's manifest, the
company's [grants](../../docs/glossary.md#grant) of data (`access.data_grant.operation_id`), the data record and the connection's
notebook, which follows the read `consultar`. The answer `{ linhas, temMais }` is read by apps,
`cut.ts` and `notes.ts`. Changing either breaks what was saved. The founder kept this contract on
2026-11-24.

## Where it lives

| Part | Where |
| --- | --- |
| Executor, session, limits | [`hub/connectors`](../../apps/server/src/hub/connectors/) |
| The release of a connection to a [Projeto](../../docs/glossary.md#project) | `grants.ts` |
| Publish check | `publish-check.ts` |

## What exists today

Apps read live; Testar and the copies run. The agent doors have no caller, as the table says.

## How to change it

A test of the Hub runs the real executor against the connector's double on loopback. The [skill](../../docs/glossary.md#skill)
[`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md) says what a write tool and a
Hub change follow.

## Decisions and rules

- One executor: [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md);
  refresh and OAuth: [0057](../../docs/decisions/connectors/0057-connections-by-oauth.md).
- Provider limits: [0058](../../docs/decisions/connectors/0058-provider-limits-and-queues.md); write
  facts: [0062](../../docs/decisions/connectors/0062-a-write-declares-its-provider-facts.md).
- No provider fact in the Hub: [security S36](../../docs/guides/security.md).
