---
title: The Connector Factory
description: The two build-time tools of the factory, one that reads a provider's documentation into facts and one that checks a connector against them, and what they refuse.
packages:
  - "@conexus/connectors"
code:
  - packages/connectors/scripts/facts.ts
  - packages/connectors/scripts/source.ts
  - packages/connectors/scripts/document.ts
  - packages/connectors/scripts/openapi.ts
  - packages/connectors/scripts/check.ts
  - packages/connectors/scripts/rules.ts
  - packages/connectors/scripts/table-rules.ts
  - packages/connectors/scripts/parameters.ts
  - packages/connectors/scripts/finding.ts
  - packages/connectors/scripts/requests.ts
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
  excerpt and whether the tool or an agent stated it. A file does not read when an excerpt and its
  SHA-256 disagree, when a parameter's excerpt does not name it, or when an address is not a web
  address. An answer records the default it answered for.
- **Source** (`source.ts`, `pnpm run connector-source`): reads an OpenAPI 3 file, from its address or
  a downloaded copy of at most 20 MiB, into the facts of the routes named. For any other text an
  agent states the facts and the tool refuses an excerpt the text does not hold. `--check` reads each
  address again, names the facts that changed (the excerpt, and for the tool's facts what they say)
  and the reads they touch, and writes nothing. The file is read through a schema of the parts used
  (`openapi.ts`): a default counts wherever the schema writes it (`$ref`, `allOf`, `anyOf`,
  `oneOf`), and a `$ref` that leaves the file or points at nothing, or a part of the wrong shape, is
  refused. A parameter whose name pages a list is marked `pages`; an agent's fact corrects that mark,
  and survives a new reading. The provider's file is never written to the repository.
- **Check** (`check.ts`, `pnpm run connector-check`): compares each read's request and each
  `OPERATION` table with the facts, building both by the kit's own path (`requests.ts`): the read's
  schema parses the input, and a table's request is the one its copy sends first. `rules.ts` holds
  the read rules, each one a function over a read as the facts describe it; `table-rules.ts` the
  tables'.
  - Red: a route the source does not have, or a parameter a route the tool read does not list; a
    part of the route unfilled; a required query or body parameter the probe does not send; a paged
    list read with no paging; a page over the source's limit, or one the read's own input refuses; a
    table input the read refuses; an address not allowed.
  - To answer: a source default a table's read does not send, until `facts.json` answers it
    (`pinned`, `hides-no-row`, `gate-2`). A new default asks again.
  - Not checked: a connector with no `facts.json`; what the source says of an answer (rows, total,
    errors), which the connector's own code reads; a parameter or a paging mark that is the agent's
    word; a required header; a read with nothing to probe with, or whose request with every field is
    refused; facts by an agent only; facts read over 35 days ago; a `TABLE` source, the reads that
    tell whether a source is served, writes and the read door.

  It exits 1 on a red or an unanswered question, and never counts "not checked" as passed.
- **Public contract** (`contract.ts`): with `--base`, the check reads the connectors and the SDK of
  that commit and is red when the version did not go up and something a user of the connector names
  changed: an operation's or a door read's input, paging kind or output shape, the login's kind,
  credential class, fields or scopes, or a table's declaration. A reworded label or description is
  not a change. An output built by a transform has no shape to compare, and the check counts those as
  not checked. CI runs it against the pull request's base. `--at` reads another commit the same way,
  without checking it out.

A parameter only an optional filter sends is compared too: besides the `probe`, the check builds a
request from an input that fills every field, without parsing it, to see the names it sends.

Not built: `live`, the tool that proves a connector on the real system.
