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
  - apps/server/src/hub/connectors/
  - apps/web/src/hub/connectors/
---

# Connectors

A connector is one value of `defineConnector` in `packages/connectors/src/<id>/`: the login, the
operations, the writes, the tables a copy reads and the written part of the skill of one
system; its folder also holds the double. It is the one place that holds a provider's facts; the live calls and the lake copy read the same
definition.

## How it works

A company links a connection: it pastes the keys, or authorizes at the provider. The Hub seals the
credential. **Testar** sends only the connector's `check`. A connection is released to a Projeto, and
what a person may use of it follows the role and the company's grants
([permissions](../access/permissions.md)).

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
- **Lake.** A copy task reads the kit's tables with a Singer adapter that names no connector
  ([lakehouse](../lakehouse/overview.md)).

For pasted keys, someone outside the screen can also give them: a connection link, made in the Hub,
lets whoever opens it answer with the keys, with no session (`connection-links.ts`).

## Where it lives

| Part | Where |
| --- | --- |
| The core a connector is written on | [`packages/connector-sdk`](../../packages/connector-sdk/) ([kit](kit.md)) |
| The connectors, one folder per system | [`packages/connectors`](../../packages/connectors/) |
| Connections, executor, doors, grants to Projects | [`hub/connectors`](../../apps/server/src/hub/connectors/) |
| Integration screens | [`apps/web/src/hub/connectors`](../../apps/web/src/hub/connectors/) |

## What exists today

The connectors are `sankhya`, `hubspot`, `mercado-livre` and `google-agenda` (connects and reads
live; it copies no table yet). Connections, Testar, the release to a
Projeto, the calls of apps and the copies run. The doors for the Assistant, the Builder and saved
tools are built, but nothing on `main` calls them ([live](live.md)).

## How to change it

Follow the skill [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md): a new
system adds a folder and its registration, and no Hub code.

## Decisions and rules

- [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md): one executor.
- [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md): one definition of
  each system.
- [0057](../../docs/decisions/connectors/0057-connections-by-oauth.md): connections by OAuth.
- [0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md): live and copy.
- [security S36](../../docs/guides/security.md).
