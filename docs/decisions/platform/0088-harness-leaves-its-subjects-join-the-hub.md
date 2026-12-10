# 0088. `harness/` leaves: model accounts and network are subjects of the Hub

Status: Accepted

## Context

`builder/` became `harness/` on 2026-11-24, when it held the Builder's harness and machine. The old
harness left on 2026-11-28 (#1523) and the Builder moved to `packages/agents` on 2026-11-30 [0084].
What stayed is screen configuration a company edits: model accounts and the machine's network on the
server, plus observational memory on the web. No reference keeps a second subject tree for agents
beside the product's: n8n (`modules/agents`), LobeHub (`services/agentRuntime`) and Twenty
(`engine/metadata-modules/ai`) keep the agent glue as an ordinary subject, and the engine lives in a
package, as Mastra Factory does with `@mastra/factory`.

## Decision

- `harness/` leaves the server and the web. `model-accounts` and `network` become subjects of
  `hub/` on both sides; `observational-memory` too on the web.
- `harness/schema` (the `builder` schema and its `OWN` filter) goes where its readers are; the
  server pull request decides the folder.
- `@mastra/*` is imported only in `mastra/` and `hub/model-accounts/` on the server; the web's rule
  on it leaves, since no web file imports it.
- `hub/` and `platform/` keep their names (#2039).

The order: this record and the guides first, then one server pull request and one web pull request
of paths only (#2042; the web move is card #2044's U6).

## Criterion

No folder named `harness/` under `apps/server/src` or `apps/web/src`; model accounts and the
network open and save as before.

## Result

Not run yet: the two move pull requests prove it.

## Consequences

The walls get simpler: the dependency-cruiser patterns lose `|harness`, and
`hub-does-not-import-harness` leaves, replaced by a named rule only if the boundary matters.

## Reopens when

A part of the agents needs its own tree that a reference keeps apart from the product's subjects.

## State

Accepted. Founder, 2026-12-10, on the server-structure study: "D1 A", and "Pode ser" to the card
beside the frontend refactor.

[0084]: ../apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md
