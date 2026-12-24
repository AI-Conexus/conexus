---
title: The Connector Factory
description: The two build-time tools of the factory, one that reads a provider's documentation into facts and one that checks a connector against them, and what they refuse.
packages:
  - "@conexus/connectors"
code:
  - packages/connectors/scripts/facts.ts
  - packages/connectors/scripts/source.ts
  - packages/connectors/scripts/check.ts
  - packages/connectors/scripts/contract.ts
---

# The Connector Factory

## How it works

The factory is the whole way from a system's name to a connector in use
([0094](../../docs/decisions/connectors/0094-connectors-factory-is-the-whole-workflow.md)). Two of its
tools run at build time, from `packages/connectors/scripts/`; no server, Hub or extraction code
imports them, and neither calls a provider's API.

- **Facts** (`facts.ts`): `facts.json`, in a connector's folder, holds the allowed addresses, per
  route a list of facts and the answered questions. A fact says one thing (the route, a parameter,
  where the rows or the total come, an error status) with the address, date, excerpt, SHA-256 of the
  excerpt and whether the tool or an agent stated it. A file whose excerpt and SHA-256 disagree, or
  whose address is not a web address, does not read.
- **Source** (`source.ts`, `pnpm run connector-source`): reads an OpenAPI file, from its address or a
  downloaded copy, into the facts of the routes named. For a text page an agent states the facts and
  the tool refuses an excerpt the page does not hold. `--check` reads each address again, names the
  facts that changed and the reads they touch, and writes nothing. A `$ref` that leaves the file is
  refused. The provider's file is never written to the repository.
- **Check** (`check.ts`, `pnpm run connector-check`): compares each read's request and each
  `OPERATION` table with the facts.
  - Red: a route or a parameter the source does not have, a part of the route unfilled, a required
    parameter not sent, a paged list read with no paging, a page over the source's limit, an address
    not allowed.
  - To answer: a source default a table's read does not send, until `facts.json` answers it
    (`pinned`, `hides-no-row`, `gate-2`).
  - Not checked: a connector with no `facts.json`, what the source does not say, facts by an agent
    only, facts over 35 days old, a `TABLE` source, writes and the read door.

  It exits 1 on a red or an unanswered question, and never counts "not checked" as passed.
- **Public contract** (`contract.ts`): with `--base`, the check reads the connectors and the SDK of
  that commit and is red when an operation or a table (id, input fields, paging kind, source, key,
  mode, columns) changed and the version did not go up. CI runs it against the pull request's base.
  `--at` reads another commit the same way, without checking it out.

The request a read sends is built from its `probe` and from an input that fills every field, so a
parameter only an optional filter sends is compared too.

Not built: `live`, the tool that proves a connector on the real system.
