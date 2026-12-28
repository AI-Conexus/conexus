---
title: The app contract and the dispatcher
description: What a generated app receives on each call, how the dispatcher routes a browser request to the right version, and how the app reaches its database and the connectors.
sidebar_position: 3
packages:
  - "@conexus/app-contract"
  - "@conexus/server"
code:
  - packages/app-contract/
  - apps/app-dispatcher/
  - apps/server/src/modules/apps/
  - apps/server/src/modules/connectors/
---

# The app contract and the dispatcher

A generated [app](../../docs/glossary.md#apps) is a Cloudflare Worker with no binding, no secret and no network. Everything it
can do arrives through three objects the [dispatcher](../../docs/glossary.md#apps) (`apps/app-dispatcher`) hands it on each call, under the
contract in `packages/app-contract`. Its writing is in
[the app package](app-package.md); its storage and publishing in [the Hub side](hub-apps.md).

## How it works

### What the app receives

A handler is `handler(input, { db, caller, connectors })`, typed as `AppProps`
(`packages/app-contract/src/props.ts`):

- `caller` is who is calling: `personId`, `personName`, `projectId`, `projectName` and
  `access`, never an e-mail or a [company](../../docs/glossary.md#people-and-access). `access` is `BUILDER` for whoever is in the [Project](../../docs/glossary.md#apps) or
  whose row holds every role, or `USER` with one role (or none) for anyone else on the app's list.
- `db.query(text, values)` runs one statement in a read-only transaction, so PostgreSQL refuses a
  write; `db.batch(statements)` runs all of a call's writes in one transaction. An error comes back
  as the SQLSTATE alone (`packages/app-contract/src/db.ts`).
- `connectors.call(connector, operation, input, connection?)` and `connections(connector)` answer
  with data (`OK`, `NOT_GRANTED`, `BUSY`, `DEADLINE`), never the provider's raw reply
  (`packages/app-contract/src/connectors.ts`).

The example app, before the first [version](../../docs/glossary.md#apps), gets only `caller`.

### Operations, handlers and roles

An app declares its operations as Zod schemas in `shared/operations.ts` and their handlers in
`server/handlers.ts`. `serveApp` is the Worker's `fetch` (`packages/app-contract/src/runtime.ts`);
it answers `GET /api/caller` and `POST /api/<operation>`, and 404 `OPERATION_NOT_FOUND` otherwise.
For each call it checks, in order:

1. the caller's role, refusing with 403 `ROLE_FORBIDDEN` before it reads the body;
2. the input against the operation's schema (400 `INPUT_INVALID`);
3. the handler, where a throw becomes 500 `HANDLER_FAILED` and the log keeps only the
   operation and the error's name;
4. the output, through the schema (500 `OUTPUT_INVALID`).

In an app that declares roles, every operation names the roles that may run it, or `'everyone'`; `serveApp` refuses to start otherwise.
A role the current version no longer declares reads as no role. On the screen side,
`can(access, role)` only hides a button; the server's `ROLE_FORBIDDEN` is the guarantee
(`packages/app-sdk/src/client.ts`).

When the dispatcher redirects because the session ended, the screens' client reloads the page so
the person passes through the Hub again.

The manifest (`packages/app-contract/src/manifest.ts`) declares a version's entry file, assets,
migrations, roles and [connector](../../docs/glossary.md#connecting-systems) reads, not its operations: each call is checked by the app's own
Zod.

### One request, from the browser to the version

Every host under the apps' domain reaches the dispatcher Worker (`apps/app-dispatcher/wrangler.jsonc`). It
holds no table of apps or versions and asks the [Hub](../../docs/glossary.md#the-product) on every call (`apps/app-dispatcher/src/dispatch.ts`):

1. It parses the host into a label and refuses a write from another `Origin`.
2. It reads the app session cookie `__Host-conexus-app`. Without one, it starts the handoff below.
3. With one, it asks the Hub `GET /api/app-sessions/current` over Workers VPC (`hubOf`,
   `apps/app-dispatcher/src/hub.ts`). A second Fastify listener serves the routes marked `edge: true` and
   nothing else (`apps/server/src/infra/http/edge-server.ts`).
4. The Hub checks everything again, now (`admitCall` in `apps/server/src/modules/apps/handoff.ts`):
   the session matches a row, the Hub session it hangs from is live, the host names the same
   Project, and the person is still admitted, as in [who uses the app](hub-apps.md). Outside the
   published app, the person must also reach all the app's data (`reachesAppData`,
   `modules/apps/data-reach.ts`).
5. The host says the environment: `<label>--previa` is the [Prévia](../../docs/glossary.md#apps)'s, the label alone the
   published app's (`appOfHost` in `packages/contracts/src/identity/address.ts`). The Hub answers with that
   environment's version, the run login's address and the `caller` it built (`callTo`).
6. The dispatcher loads the version's Worker `v-<versionId>` from the Workers for Platforms
   namespace and passes `caller`, a `db` and a `connectors`, both `WorkerEntrypoint` stubs of the
   dispatcher itself, so the database key and the session token stay there.
7. It strips its own cookies from the request and forces the content security policy,
   `nosniff` and `no-referrer` on the answer (`apps/app-dispatcher/src/headers.ts`). A throw, a CPU cut or
   a missing Worker gives a 502 page. Static files go up with the version as Workers static assets,
   `run_worker_first: false`, so the [platform](../../docs/glossary.md#the-product) answers them first (`infra/cloudflare/cloudflare.ts`).

#### The one-use handoff

An app lives on another domain, so the Hub's cookie never reaches it. In a tab, the dispatcher
sets a random binding cookie and redirects to the Hub's `/apps/open` with the binding's hash. The
Hub, holding the person's session, creates a pass that expires in 60 seconds and redirects to the
app's `/__conexus/passagem`. Inside the Prévia's frame, the dispatcher serves a small entry page
that posts the host and binding to the Hub page, which calls `POST /api/apps/frame-handoff`
(`apps/app-dispatcher/src/entry.ts`). The dispatcher then redeems the pass: the Hub deletes the pass row
only when the code, the binding, the host and the deadline all match, and creates the app session
in the same transaction, bound to that host. `/apps/open` makes passes only for the published app's
host and `createAppFrameHandoff` only for the Prévia's, each by its schema (`HostLabel`,
`PreviewHost`). The published app's host never serves the entry page and allows no frame; the
Prévia's serves it only to a frame (`Sec-Fetch-Dest: iframe`), and elsewhere a page that sends to
the Hub ([security S24](../../docs/guides/security.md)).

A browser that does not keep the session cookie gets a 401 page with a link that starts over
(`EDGE_SESSION_NOT_KEPT`, `apps/app-dispatcher/src/dispatch.ts`).

### The database path

The dispatcher's `Db` entrypoint holds the run login's name, host and database, and the call's
deadline (`apps/app-dispatcher/src/db.ts`). It derives the password on each call as an HMAC-SHA-256 of the
login name under `APP_LOGIN_KEY` (`packages/contracts/src/apps/app-login.ts`), as the Hub does when it
creates the login, so no password is stored or sent. Each `db` call is a new HTTP transaction
through Neon's serverless driver, and the stub aborts a request in flight at the deadline.

After each `db.query`, the stub tells the Hub `POST /api/app-reads` the query (its first 4,000
characters), the outcome, the row count and an id of its own, through `waitUntil`, so the app never
waits. The Hub admits the session as in step 4 and writes one `APP` row in the Registro de dados
(`apps/server/src/modules/apps/read-notice.ts`); an id it already holds writes nothing. A notice with
an unknown outcome is sent once more under the same id; a row still unwritten leaves
`EDGE_READ_UNRECORDED` in the dispatcher's log, without the query. `db.batch` sends no notice.

### Call limits

`APP_CALL_LIMITS` holds the numbers (`packages/app-contract/src/limits.ts`), and each has one
place that enforces it:

| Limit | Value | Where |
| --- | --- | --- |
| CPU | 50 ms | the upload and `DISPATCH_OPTIONS` |
| `db` calls | 50 a call | the platform's subrequest limit, in the same options |
| Whole call | 10 s | a race in `toApp`; past it the browser gets a 502 page |
| Statement | 5 s | `statement_timeout` on the run login |
| Transaction | 6 s | `transaction_timeout` on the run login |

The race stops the dispatcher waiting; it does not cancel the app's Worker.

### Connector calls

An app declares the reads it calls with `defineConnectors` and calls them through `connectorsOf`,
typed from `@conexus/connectors/calls`, which holds types only (`packages/app-sdk/src/connectors.ts`).

A call travels from the app to the dispatcher's `Connectors` stub, then to the Hub's
`POST /api/app-connector-calls` with the app session (`apps/app-dispatcher/src/connectors.ts`). The Hub
admits the session again and reads the manifest of the session's version
(`apps/server/src/modules/connectors/app-calls.ts`). It answers `NOT_GRANTED` when the version did not
declare that read, the operation is not a read, or the Project has no usable [connection](../../docs/glossary.md#connecting-systems) of that
connector. Otherwise it opens the sealed credential in a short transaction, holds no database
connection during the call (D22), and reads through `readThrough`
(`apps/server/src/modules/connectors/read.ts`), which waits for the connection's turn and calls the
executor. The executor is the one place the Hub opens a credential and talks to a provider: it
sends to the connector's pinned origin, follows no redirect and redacts secrets from the reply
(`apps/server/src/modules/connectors/executor.ts`).

An app reaches reads only; publishing refuses a version that declares anything else
(`ungranted()`). `OfferedRead` keeps its label and summary as Portuguese strings.

### The outbound wall

Both Workers for Platforms namespaces send every `fetch` a Worker makes to the outbound Worker,
which logs `EDGE_OUTBOUND_REFUSED` and answers 403 (`apps/app-dispatcher/src/outbound.ts`). In the browser,
the content security policy allows only the app's own origin (`packages/app-contract/src/page.ts`).

## Where it lives

The contract is in [`packages/app-contract/src/`](../../packages/app-contract/src/), the dispatcher
and its stubs in [`apps/app-dispatcher/src/`](../../apps/app-dispatcher/src/), the Hub's side in
[`handoff.ts`](../../apps/server/src/modules/apps/handoff.ts) and
[`app-calls.ts`](../../apps/server/src/modules/connectors/app-calls.ts).

## What exists today

An app has no connector write and no network of its own.

## How to change it

A new field of `db` or `connectors` changes `props.ts` and the stub that fills it; a new field of
`caller` changes `props.ts` and `callTo`.

## Decisions and rules

- [0024](../../docs/decisions/apps/0024-app-address-one-host-per-app.md).
- [0045](../../docs/decisions/apps/0045-app-reads-by-query-writes-by-one-batch.md).
- [0047](../../docs/decisions/apps/0047-one-call-limits-in-the-dispatcher.md).
- [0055](../../docs/decisions/apps/0055-apps-on-the-platform-contract.md).
