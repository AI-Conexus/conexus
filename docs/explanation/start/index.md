---
title: Conexus from the inside
description: What Conexus is and its architecture on one page, with the one server program, where each part runs and the path of a request from a screen to Postgres.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/contracts"
  - "@conexus/app-dispatcher"
  - "@conexus/agents"
code:
  - apps/server/src/main.ts
  - apps/server/src/conversations-of.ts
  - apps/server/src/modules/agents/mastra/index.ts
  - apps/server/src/infra/http/http.ts
  - apps/server/src/infra/database/database.ts
  - apps/server/src/infra/config/config.ts
  - apps/server/src/infra/neon/neon.ts
  - apps/server/src/modules/apps/postgres/company-postgres.ts
  - apps/server/src/infra/cloudflare/cloudflare.ts
  - apps/server/src/platform/notifications/routes.ts
  - apps/server/src/platform/identity/member-doors.ts
  - apps/web/src/features/notifications/api/queries.ts
  - packages/contracts/src/core/operation.ts
  - infra/compose.yaml
  - apps/app-dispatcher/wrangler.jsonc
---

# Conexus from the inside

Conexus joins a company's systems and know-how into one context that its agents and apps read.
This page shows how that is built.

Underneath, Conexus is one Node program, the server. Its **Hub** owns companies, people, connectors,
data and apps, and serves the Hub's screens. The **Builder**, the coding agent that writes those
apps, runs in the same program: its code is the folder
[`packages/agents/src/builder/`](../../../packages/agents/src/builder/), and the server's one `Mastra`
instance registers it. Around the server sit a Cloudflare edge for the generated apps, Postgres
databases, build machines on E2B and each company's data lake on AWS.

This page is the map. [The stack](../../reference/stack-roles.md) says what each library and service does here, and
[how to run it](../../how-to/run-conexus.md) gives the commands. Subjects have their own pages:
[agents and Mastra](../agents/overview.md), [the platform](../platform/overview.md),
[apps and the Builder](../apps/overview.md) and [the lakehouse](../lakehouse/overview.md). Why it exists and what it refuses is
[the vision](/VISION.md); the walls and their reasons are [the architecture](../../architecture.md).

```mermaid
flowchart LR
  accTitle: Conexus in one figure
  accDescr: A person's browser reaches the server through the Cloudflare Tunnel. The server talks to Neon, E2B, AWS and Cloudflare. Apps run on Cloudflare behind the dispatcher, which calls the server's second port.
  B[Browser] -->|Cloudflare Tunnel| S[Server program: Hub, one Mastra, Builder]
  S --> HDB[(Hub database)]
  S --> MDB[(Mastra database)]
  S --> CDB[(One Neon project per company)]
  S --> E2B[E2B machine]
  S --> AWS[AWS lake]
  S -->|uploads app versions| W[App Worker on Cloudflare]
  U[App user] --> D[Dispatcher Worker] --> W
  D -->|Workers VPC, edge port| S
```

## How it works

[`main.ts`](../../../apps/server/src/main.ts) builds everything at start, in `runServer`. It opens
two pools, one for the Hub's database and one for Mastra's, which has a login of its own. It makes
status and identity itself and the other subjects in `subjectsOf`, prepares Mastra and then opens
two Fastify listeners:

| Listener | Port setting | What it serves |
| --- | --- | --- |
| `createHub` | `HUB_PORT` | The Hub's API under `/api`, the built screens, and Mastra's routes for the Studio when it is configured |
| `createEdgeHub` | `HUB_EDGE_PORT` | Only the routes the apps' dispatcher calls (security S48) |

The program refuses to start when the two ports are equal
([`config.ts`](../../../apps/server/src/infra/config/config.ts)). `main.ts` also runs three commands
instead of the server: `migrate`, `reseal` and `first-person`. When a release's image carries the
`conexus.migrate` label, the deploy runs `migrate` in its own container before the Hub
([`deploy.sh`](../../../infra/deploy.sh), [`compose.yaml`](../../../infra/compose.yaml)).

## The path of a request

A screen never builds a URL by hand. Each operation of the Hub's API is an `Operation` declared
once in [`@conexus/contracts`](../../../packages/contracts/src/core/operation.ts), and both sides read that one
declaration; sign-in (`/api/auth/*`), opening an app, the pages and Mastra's routes are the
exceptions. Here is the bell's list of notifications, from the screen to the row:

```mermaid
sequenceDiagram
  accTitle: One request from a screen to Postgres
  accDescr: The screen calls the typed client, Fastify reads the session, serve parses the input, the subject admits the person and opens a scoped transaction, and Postgres row policies filter the rows.
  participant W as Screen (TanStack Query)
  participant F as Fastify (serve)
  participant N as notifications subject
  participant I as identity (readAs)
  participant P as Postgres
  W->>F: GET /api/companies/{companyId}/notifications
  F->>F: read the session, parse params and query
  F->>N: handler(input)
  N->>I: readAs(person, company, action)
  I->>P: begin read only, set local role hub_company, set company id
  I->>P: admit the person
  N->>P: select (row policies keep this company's rows)
  F-->>W: body checked against the declared schema
```

The screen asks for the operation by name, in
[`queries.ts`](../../../apps/web/src/features/notifications/api/queries.ts):

```ts title="apps/web/src/features/notifications/api/queries.ts"
export function notificationsQuery(companyId: CompanyId) {
  return hubQuery(listNotifications, { params: { companyId }, query: {} })
}
```

On the server, `serve` registers the same operation in Fastify
([`http.ts`](../../../apps/server/src/infra/http/http.ts)). It parses the parts with the operation's
schemas and checks the reply before it is sent:

```ts title="apps/server/src/platform/notifications/routes.ts"
serve(app, listNotifications, async (input) => {
  const { person } = input
  const { companyId } = input.params
  const after = pageKey(input.query.page, NotificationId)
  return answer(await notifications.list({ person, companyId, after }))
})
```

An operation with no `session` field needs a signed-in person; `session: 'optional'`, `'none'`
and `edge: true` are the declared exceptions.

A member's operation may also declare `access`, and then `serveMember` registers it
([declared access](../platform/hub-api.md#declared-access)).

## A company's data is read in a scope

A member's request goes through identity's doors, in
[`member-doors.ts`](../../../apps/server/src/platform/identity/member-doors.ts): identity admits the person
and opens the transaction with a `Scope` from
[`database.ts`](../../../apps/server/src/infra/database/database.ts). The server's own work on a company calls
the database with a `Scope` too. The
scope's kind (`COMPANY`, `INVITATION` or `OPERATOR`) picks a Postgres role, and its ids become
transaction settings:

```ts title="apps/server/src/infra/database/database.ts"
await tx.execute(sql.raw(`set local role ${SCOPE_ROLES[scope.kind]}`))
await tx.execute(sql`select set_config(${SETTINGS.companyId}, ${companyId}, true),
  set_config(${SETTINGS.personId}, ${scope.personId ?? ''}, true),
  set_config(${SETTINGS.invitationId}, ${invitationId}, true)`)
```

The tables' row policies read those settings, so a query that forgets a `where company_id = …`
still sees only its own company's rows. A transaction that cannot enter its scope runs nothing and
fails by the database error's SQLSTATE, as any query of it would.

## The Hub, Mastra and the Builder

The subjects under `apps/server/src/platform/` and `apps/server/src/modules/` never import the Builder.
[`main.ts`](../../../apps/server/src/main.ts) wires the subjects,
[`central-of.ts`](../../../apps/server/src/central-of.ts) builds the lakes with the Central, and
[`conversations-of.ts`](../../../apps/server/src/conversations-of.ts) builds the conversations and the
one `Mastra` instance. That instance registers the Builder's agent and controller and the workflow
that prunes Mastra's tables. The Builder reaches the Hub only through the ports `subjectsOf` hands it: a
machine, the models, the sender of a test app and the lookup of a Projeto's address.

Mastra's lifecycle follows the server's. `prepare` creates Mastra's tables and starts the
Builder's controller before the listeners open. `start` starts the lake's copy clock and
calls `mastra.startWorkers()`. On a signal, `settle` stops the clock and the scheduler and waits for
the copy starts in hand, and `close` pauses the
Builder's machines and then calls `mastra.shutdown()`.

## Where it lives

| Part | Runs on | Code |
| --- | --- | --- |
| Server program and its screens | One container on the server, behind a `cloudflared` tunnel | [`apps/server`](../../../apps/server/), [`apps/web`](../../../apps/web/), [`compose.yaml`](../../../infra/compose.yaml) |
| Dispatcher and outbound wall | Cloudflare Workers; the dispatcher reaches the edge port through a Workers VPC binding named `HUB` | [`apps/app-dispatcher`](../../../apps/app-dispatcher/), [`wrangler.jsonc`](../../../apps/app-dispatcher/wrangler.jsonc) |
| Generated apps | One Worker per version, in a Workers for Platforms namespace | [`infra/cloudflare/cloudflare.ts`](../../../apps/server/src/infra/cloudflare/cloudflare.ts) |
| Hub and Mastra databases | Postgres, each reached by its own URL and login | [`infra/database/database.ts`](../../../apps/server/src/infra/database/database.ts), [`infra/config/config.ts`](../../../apps/server/src/infra/config/config.ts) |
| Each company's app data | One Neon project per company | [`infra/neon/neon.ts`](../../../apps/server/src/infra/neon/neon.ts), [`modules/apps/postgres/company-postgres.ts`](../../../apps/server/src/modules/apps/postgres/company-postgres.ts) |
| Build machines | E2B | [`packages/agents/src/e2b`](../../../packages/agents/src/e2b/) |
| Copy tasks and the lake | AWS | [`apps/extraction`](../../../apps/extraction/), [`infra/aws`](../../../infra/aws/) |

## What exists today

The Hub's subjects live under [`apps/server/src/platform`](../../../apps/server/src/platform/) and
[`apps/server/src/modules`](../../../apps/server/src/modules/). Each exposes an `index.ts`; `ontology` holds only its tables and their versions so far. Only the Mastra Studio opens the Builder today
(`studioLabelOf` in `main.ts`).

## How to change it

A new subject follows [add a subject](../../how-to/add-a-subject.md) and enters `subjectsOf`
and `hubRoutes`. A new route is a new `defineOperation` in `@conexus/contracts` plus a `serve` or `serveMember` call.

To ask the documentation, download `https://dev.conexus.fun/llms-full.txt` signed in with the
AI-Conexus login and attach it to Claude, or open Claude Code in the repository.

## Decisions and rules

- One program for the Hub and the Builder: [0006](../../decisions/platform/0006-one-program-hub-and-builder.md).
- The Builder's folder and contract, and the Studio: [0084](../../decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md).
- One server with Compose and the Tunnel: [0007](../../decisions/platform/0007-one-server-compose-tunnel.md).
- The company lake on AWS: [0070](../../decisions/lakehouse/0070-copied-company-data-lives-in-a-lake-on-aws.md).
- Mastra's tables in their own database: [0010](../../decisions/agents/0010-mastra-tables-own-database.md).
- Company scope and row policies: [0039](../../decisions/access/0039-company-scope-and-row-policy-in-the-hub.md).
- The import law between subjects: [code C3 to C8](../../rules/code.md).
