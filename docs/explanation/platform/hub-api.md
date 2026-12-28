---
title: The Hub's API
description: How an operation is declared once and read by the server, the client and the OpenAPI document, how a failure is a Problem, and which declared operations no route serves.
packages:
  - "@conexus/contracts"
  - "@conexus/client"
  - "@conexus/server"
code:
  - packages/contracts/src/
  - packages/client/
  - apps/server/src/infra/http/operation-route.ts
  - apps/server/src/infra/http/http.ts
  - apps/server/src/infra/edit/edit.ts
  - apps/server/src/infra/edit/edit-open.ts
  - apps/server/src/infra/edit/write-piece.ts
  - apps/web/src/lib/use-edit.ts
  - scripts/emit-openapi.ts
---

# The Hub's API

## How it works

### An operation

An [operation](../../glossary.md#code) is one declaration with `defineOperation` in
[`packages/contracts`](../../../packages/contracts/src/core/operation.ts): its id, method, path, body limit,
the Zod schemas of its input and success, and the failure codes it can answer. The server, the
client and the OpenAPI document all read that declaration. A reply may depend on who asks:
`listSavedQueries` answers the asker's queries and, if they read the lake, the company's shared ones.

A session is required unless the operation says otherwise: `session: 'optional'`,
`session: 'none'` or `edge: true`. A create marked `attemptKey` takes the `Idempotency-Key`
header, a UUID ([code C37](../../rules/code.md)).

[`localized-text.ts`](../../../packages/contracts/src/core/localized-text.ts) mirrors the connector kit's
language list and wire shape: `pt-BR` and `en`. Screen replies use it for connector texts,
the label of a refused check read, copy and treatment metadata, and table labels in notices.
`OfferedRead` keeps its Portuguese label and summary as strings for agents and apps.

### The route

`serve`, in [`http.ts`](../../../apps/server/src/infra/http/http.ts), registers an operation in
Fastify. [`operation-route.ts`](../../../apps/server/src/infra/http/operation-route.ts) turns the
declaration into the route's `schema`: Fastify validates the parts and checks the reply before it
is sent. A path id that cannot parse answers the same `NOT_FOUND` as one that does not exist. The
handler receives the parsed parts and the signed-in person, and returns `answer(body)`.

### Declared access

An operation may declare `access`: the name of a member action in identity's
[`actions.ts`](../../../apps/server/src/platform/identity/actions.ts). Such an operation is served by
`serveMember` ([`door.ts`](../../../apps/server/src/platform/identity/door.ts)), not by `serve`, which
refuses it at typecheck. The handler gets a `door` bound to the person, the company and that action.
`door.write` and, for an action that holds no row, `door.read` admit and open the transaction, so
the handler names no action. An answer given without opening the door is an
`INTERNAL_UNEXPECTED`.

The other operations still check access in their subject.
[`access-not-declared.json`](../../../apps/server/src/platform/identity/access-not-declared.json) lists
them, and [`access-declared.test.ts`](../../../apps/server/src/platform/identity/access-declared.test.ts)
fails for an operation that is neither declared nor listed. To take a migrated operation off the
list, run `node scripts/not-declared.ts`.

### Declared write

An operation that is not a `GET` declares `write`: what it does about a change someone else made
([`write.ts`](../../../packages/contracts/src/core/write.ts)). A `read` only asks. A `command` replaces
nothing anyone read; `onlyAt` names the body field holding the version its author saw; `outside`
says what stays written before a step the database cannot undo, so a crash between the two is found
(card #2422 lists the ones that write nothing). An `edit`
replaces something read: its `state` are the parts a person decides together, and its body, made by
`edit()`, is `{ from, set }` over the parts that change. `last-writer-wins` is a choice written with
its reason. A declaration that does not hold fails at typecheck
([`write.check.ts`](../../../packages/contracts/src/core/write.check.ts)).

The write of an edit belongs to [`edit-open.ts`](../../../apps/server/src/infra/edit/edit-open.ts): in
the command's transaction it takes the lock, reads what stands, compares it with `from` in one
canonical form, checks the summed state and calls the resource's write. The canonical form may leave
out only what stands as sent. A part that already stands is not written again, so a repeat succeeds;
a part that changed since `from` answers 412 `WRITE_STALE`, and so does a read under the lock that
no longer finds the target, such as a removed model account: a resource's `read` answers `undefined`
for it. A handler cannot answer without it, and a writer that takes its transaction runs nowhere
else. A resource imports
[`edit.ts`](../../../apps/server/src/infra/edit/edit.ts);
[`write-piece.ts`](../../../apps/server/src/infra/edit/write-piece.ts) opens the piece from the request,
and dependency-cruiser refuses another import. A `command` that writes the same rows is not held by
any of this: review is. Each edit has its case in
[`edit-cases.test.ts`](../../../apps/server/src/platform/identity/edit-cases.test.ts): two saves from one
reading, released together.

On the screen, [`use-edit.ts`](../../../apps/web/src/lib/use-edit.ts) is the only maker of an
edit's body. `useEdit` keeps what the person saw at their first change, sends only the changed
parts, and on a refusal keeps their choice; a control with no draft of its own sends
`changesBetween` what it showed and what was asked. Either refusal shows in `SeenNotice`, from
[`changed-notice.tsx`](../../../apps/web/src/components/changed-notice.tsx), which scrolls it into
view as it appears. Its button is born in the half away from the last press, so a second press
there does not reach it. The button reads again, before showing what stands, any read on screen whose
last read again failed, and keeps the notice when that fails too. Where one refusal can leave another
row under the pointer (an account queue, the automatic switch, a client's account kinds), the notice
stands where the person pressed (`RefusalRow` in a table) and the controls wait for that button.

What is being edited can also leave the screen: the last copied table is unmarked, a person leaves
the company, a table is moved. A screen then calls `useEdit` above its choice of what to show and
passes `there` as `false`: a draft turns `gone` on, which says what a changed value says, and
"Ver como está agora" lets the draft go. With nothing typed the screen only updates. A list whose
rows each hold their own draft keeps the rows that left with
[`use-kept.ts`](../../../apps/web/src/lib/use-kept.ts); a proposal of a change, a command and not
an edit, stands above what its page shows for the same reason.

[`write-not-declared.json`](../../../apps/server/src/platform/identity/write-not-declared.json) lists the
writes still to declare, and
[`write-declared.test.ts`](../../../apps/server/src/platform/identity/write-declared.test.ts) fails for one
neither declared nor listed. The list only shrinks: `node scripts/not-declared.ts`.

### Failures

Every code has one row in `FAILURES` ([`failures.ts`](../../../packages/contracts/src/core/failures.ts) and
the tables it joins): status, category, whether it `settles` a write's outcome, and the Portuguese
sentence and action a person reads. A refusal leaves as `application/problem+json` with the code
and the request's `traceId`. Every operation can also answer `REQUEST_ORIGIN_REFUSED`,
`REQUEST_MALFORMED`, `REQUEST_MEDIA_TYPE_REFUSED`, `REQUEST_TOO_LARGE` and `INTERNAL_UNEXPECTED`.
No route answers `HUB_UNREACHABLE`: the client says it when the request gets no answer at all.

An operation marked `namesRefusedPath` (the two treatment proposals) says in the problem's `path`
which part of the body its `REQUEST_MALFORMED` refused, as a JSON Pointer such as
`/tests/0/column`, never a value, so the form shows the refusal there. Their
`TREATMENT_TEST_INVALID` carries `path` too, which tells its two rules apart: `/tests/0/id` for a
repeated id, `/tests/0/control` for a control that reads past `bronze`.

### The client

[`@conexus/client`](../../../packages/client/README.md) calls an operation: it builds the address,
sends the body and the attempt key, and parses the success with the operation's schema. Any other
end is a thrown `HubFailure`; `outcomeUnknown` is `false` only when the [Hub](../../glossary.md#the-product)'s whole answer settles
what happened. A call has a 10 s deadline unless it names another, and the client never retries.
The screens reach it only through
[`lib/hub.ts`](../../../apps/web/src/lib/hub.ts).

### The OpenAPI document

`pnpm run openapi` ([`emit-openapi.ts`](../../../scripts/emit-openapi.ts)) prints an OpenAPI 3.1
document from every declared operation, with the same `routeOf` the server uses. It is never
committed. `bodyLimit` is not in it.

A declared operation has a route: [`openapi-contract.test.ts`](../../../apps/server/src/openapi-contract.test.ts)
fails when one has none on its listener, the [dispatcher](../../glossary.md#apps)'s own for an operation of the dispatcher and
the public one for every other.

## Where it lives

| What | Code |
| --- | --- |
| Operations, schemas and failure rows, by [subject](../../glossary.md#code) | [`packages/contracts/src/`](../../../packages/contracts/src/) |
| The client | [`packages/client/src/`](../../../packages/client/src/) |
| The route | [`operation-route.ts`](../../../apps/server/src/infra/http/operation-route.ts), [`http.ts`](../../../apps/server/src/infra/http/http.ts) |
| The emitter | [`emit-openapi.ts`](../../../scripts/emit-openapi.ts) |

## What exists today

`pnpm run openapi` emits every operation.
[`openapi-contract.test.ts`](../../../apps/server/src/openapi-contract.test.ts) also checks a real Hub's answers against the document for a success and the [platform](../../glossary.md#the-product)'s refusals.

## How to change it

Declare the operation with `defineOperation`, export it from the package's `index.ts` and register
it in its subject: a member's operation declares `access` and takes `serveMember`, any other takes
`serve`. A new failure code takes a row in the failure tables.

## Decisions and rules

- Fastify: [0004](../../decisions/platform/0004-fastify-for-the-hub.md).
- One schema per shape and the OpenAPI read from it: [code C27 to C29](../../rules/code.md).
- Attempt keys: [code C37](../../rules/code.md). The screens' one `fetch`: [web W9](../../rules/web.md).
