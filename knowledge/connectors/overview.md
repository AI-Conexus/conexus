---
title: Connectors
description: What a connector is, the one definition of each system in the kit, and the two paths that use it, the live call through the Hub and the copy to the lake.
packages:
  - "@conexus/connectors"
  - "@conexus/server"
  - "@conexus/web"
code:
  - packages/connector-sdk/
  - packages/connectors/
  - apps/server/src/modules/connectors/
  - apps/web/src/features/connectors/
---

# Connectors

A [connector](../../docs/glossary.md#connecting-systems) is one value of `defineConnector` in `packages/connectors/src/<id>/`: the login, the
operations, the writes, the tables a [copy](../../docs/glossary.md#data) reads and the written part of the [skill](../../docs/glossary.md#agents) of one
system; its folder also holds the double. It is the one place that holds a provider's facts; the [live calls](../../docs/glossary.md#connecting-systems) and the [lake](../../docs/glossary.md#data) copy read the same
definition.

## How it works

A [company](../../docs/glossary.md#people-and-access) links a [connection](../../docs/glossary.md#connecting-systems): it pastes the keys, or authorizes at the provider. The [Hub](../../docs/glossary.md#the-product) seals the
credential. **Testar** sends only the connector's `check`. A connection is released to a [Projeto](../../docs/glossary.md#apps), and
what a person may use of it follows the [role](../../docs/glossary.md#people-and-access) and the company's [grants](../../docs/glossary.md#people-and-access)
([permissions](../access/permissions.md)).

At Ligar the Hub mints the connection's `slug` from its name, unique in the company and never
changed (`connectionSlugOf` in `packages/contracts/src/identity/address.ts`; `slugs.ts` takes a company lock).
`getConnectionBySlug` reads a connection by it, with the answer of the read by id.

Connectors declare the names and descriptions they author in `pt-BR` and `en`. The Hub sends
both to screens, including the check's label when Testar reports a refused read. Agents and
lake metadata keep Portuguese. Provider names, provider-supplied text and lake identifiers are
not translated.

```mermaid
flowchart LR
  accTitle: The two paths of a connector
  accDescr: The kit defines each system. The Hub's executor makes live calls through it. A copy task reads it too and writes to the lake.
  K[Kit definition] --> E[Hub executor]
  K --> C[Copy task: tap-conexus]
  A[Published or preview app] --> E
  E --> P[Company system]
  C --> P
  C --> L[Lake]
```

- **Live.** A call goes through one executor in the Hub ([live](live.md)).
- **Lake.** A copy task reads the [kit](../../docs/glossary.md#connecting-systems)'s tables with a Singer adapter that names no connector
  ([lakehouse](../lakehouse/overview.md)).

Before a copy, the kit can ask whether it reads this source at all: a connector declares probes
and the reason of each source it does not serve (`tables.served`, `sourceServed` in
[`tables-read.ts`](../../packages/connector-sdk/src/tables-read.ts)). A probe concludes only from an
answer it reads as proof; a refusal proves nothing, and without proof the answer is `UNKNOWN`. The
Sankhya's [probes](../../packages/connectors/src/sankhya/copy-engine.ts) name SQL Server and an Oracle
older than 12c.

On a source it does not serve, the Hub
[lists only the tables marked before](../../apps/server/src/modules/lakehouse/ingestion/lake-view.ts), with the
reason, refuses a new mark with `COPY_SOURCE_NOT_SERVED` before it touches the database or AWS, and
closes a round with that code, with no task and no retry. Unmarking every table ends the rounds.

For pasted keys, someone outside the screen can also give them: a connection link, made in the Hub,
lets whoever opens it answer with the keys, with no session (`connection-links.ts`).

A second family is the **database source** (`DatabaseSource`, registered in `DATABASES`): a system
read through its database. It has fields and a reach, no operation, write or origin, so no agent
tool sees it. The Hub discovers its tables and the copy reads them with a tap of its own
([the guide](../../docs/how-to/database-source.md)).

## The state of a connection's key

[`key-state.ts`](../../apps/server/src/modules/connectors/key-state.ts) alone writes what a login said
about the key. A refused login makes the connection `NEEDS_REAUTH`; Testar and a database discovery
that works make it `ACTIVE`. Testar, a live read, a write, the dictionary reading, an OAuth renewal
and a round whose task answers that the login was refused (`COPY_SOURCE_NEEDS_REAUTH`, or a
database's `COPY_SOURCE_LOGIN_REFUSED`) all tell it, each naming the key it used, so the refusal of an old key says nothing about one connected since. A network failure, a 5xx, a rate
limit and an ended token say nothing either, and a task's refusal is ignored for an OAuth connection,
whose task holds an access key of one hour.

With the key refused, the copy asks nothing of the source: the round ends
`COPY_SOURCE_NEEDS_REAUTH` with no machine, until someone connects it again. A database connected
again while a round is open is read when that round ends, whoever ends it
([`lake-proof.ts`](../../apps/server/src/modules/lakehouse/ingestion/lake-proof.ts)).

A connection that works again starts its copy at once. The screens read one table from state to
action, [`connection-standing.ts`](../../apps/web/src/features/connectors/utils/connection-standing.ts):
a refused login offers "Conectar de novo", a copy that failed for any other cause "Copiar de novo",
each with the day and the hour of the failure. For a refused login that is the hour of the refusal,
not of a later round that only recorded it.

## Disconnecting

A disconnection outlasts one request when a copy holds many tables, so it is a state of the
connection, `REMOVING`, which no other write replaces.
[`unlink`](../../apps/server/src/modules/connectors/connections.ts) sets it first, then
[drops each copied table and deletes its row](../../apps/server/src/modules/lakehouse/ingestion/lake-leave.ts) in a
commit of its own that holds the asker's role, and deletes the connection's row last. A disconnection that stops midway leaves
the connection `REMOVING`, and Desligar again does only what is left. The Hub goes on after the
browser gives up, and the screens reread the connection until it is gone.

While it is `REMOVING`, whatever would start work on it answers `CONNECTION_REMOVING`
([`removing.ts`](../../apps/server/src/modules/connectors/removing.ts)): Testar, connecting again, a
copy saved or run, a discovery and a Silver table's move. The scheduled rounds skip it, live calls
reach only an `ACTIVE` connection, and work begun before cannot write another state back.

## Where it lives

| Part | Where |
| --- | --- |
| The core a connector is written on | [`packages/connector-sdk`](../../packages/connector-sdk/) ([kit](kit.md)) |
| The connectors, one folder per system | [`packages/connectors`](../../packages/connectors/) |
| Connections, executor, doors, grants to Projects | [`modules/connectors`](../../apps/server/src/modules/connectors/) |
| Integration screens | [`apps/web/src/features/connectors`](../../apps/web/src/features/connectors/) |

## What exists today

The connectors are those `CONNECTORS` lists and the database sources those `DATABASES` lists
([`index.ts`](../../packages/connectors/src/index.ts)). Connections, Testar, the release to a
Projeto, the calls of [apps](../../docs/glossary.md#apps) and the copies run. The door for the [Assistant](../../docs/glossary.md#agents) is
built, but nothing on `main` calls it ([live](live.md)).

## How to change it

Follow the skill [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md): a new
system adds a folder and its registration, and no Hub code.

## Decisions and rules

- [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md): one executor.
- [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md): one definition of
  each system.
- [0057](../../docs/decisions/connectors/0057-connections-by-oauth.md): connections by OAuth.
- [0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md): live and copy.
- [0093](../../docs/decisions/connectors/0093-a-database-is-a-source-of-its-own.md): the database family.
- [security S36](../../docs/guides/security.md).
