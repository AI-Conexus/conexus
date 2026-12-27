---
title: Platform
description: The pieces every subject stands on, from the Hub's API and its screens to the Operations Central, and the server's shared platform folder.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/contracts"
  - "@conexus/client"
code:
  - apps/server/src/infra/http/http.ts
  - apps/server/src/infra/http/screens.ts
  - apps/server/src/infra/tracing/trace.ts
  - apps/server/src/infra/tracing/tracing-sdk.ts
  - apps/server/src/main.ts
---

# Platform

The platform is what the [subjects](../../docs/glossary.md#subject) share: how a request reaches the server and is answered, how the
screens are built, and what Conexus uses to look after its clients and its own [Hub](../../docs/glossary.md#hub).

## How it works

The Hub is a Fastify server. What every module uses (identity, access, audit, notifications) is under
[`apps/server/src/platform/`](../../apps/server/src/platform/), and the product under
[`apps/server/src/modules/`](../../apps/server/src/modules/). `modules/` imports `platform/`, which
imports `infra/`, never the other way. Each subject offers an `index.ts` ([code C4](../../docs/guides/code.md)), except
`ontology`, which holds only tables so far, and [`main.ts`](../../apps/server/src/main.ts) hands each
one the ports it needs. Shared code with no subject lives in
[`apps/server/src/infra/`](../../apps/server/src/infra/): the HTTP server and its failures,
the database [scopes](../../docs/glossary.md#scope), the settings and the clients of outside services.

One page each:

- [The Hub's API](hub-api.md): [operations](../../docs/glossary.md#operation), failures, the client and the route.
- [The screens](screens.md): routes, the pieces in `components/` and the data layer.
- [The Central](central.md): clients, the bell, the administration record and the Hub's status.

A request has one id, its OpenTelemetry trace id: it is in each log line, on the round the request
opens, and on the error screen when the failure is ours. The server's code speaks only the
OpenTelemetry API; [`tracing-sdk.ts`](../../apps/server/src/infra/tracing/tracing-sdk.ts) records and
sends, lets out only the attributes and names on its allow-list, and is loaded by `--import`. With no
store named in `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_ENDPOINT` the ids exist and nothing is sent. A queue poll
and the clock start outside any request's trace.

## Where it lives

| Part | Code |
| --- | --- |
| The server's shared code | [`apps/server/src/infra/`](../../apps/server/src/infra/) |
| The operations | [`packages/contracts/`](../../packages/contracts/) |
| The screens | [`apps/web/`](../../apps/web/) |

## What exists today

The server opens two listeners: the Hub's, and one for the [apps](../../docs/glossary.md#app)' [dispatcher](../../docs/glossary.md#dispatcher) only
([architecture page](../start/index.md)).

## How to change it

A new subject follows [add a subject](../../docs/how-to/add-a-subject.md). Read the page of the
part you change.

## Decisions and rules

- Fastify: [0004](../../docs/decisions/platform/0004-fastify-for-the-hub.md).
- Tracing: OpenTelemetry is the base of every signal (decision 0097).
- One tree, a package per owned subject, walls checked by a machine: [0003](../../docs/decisions/platform/0003-repository-shape.md).
- The server is `infra`, `platform` and `modules`, one direction, not yet moved: [0095](../../docs/decisions/platform/0095-server-layout.md).
- The import law between subjects: [code C3 to C8](../../docs/guides/code.md).
