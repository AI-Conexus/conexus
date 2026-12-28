---
title: The Connector Factory
description: The tools of the factory, one that reads a provider's documentation into facts, one that checks a connector against them and one that proves it on the real system, and what they refuse.
packages:
  - "@conexus/connectors"
code:
  - packages/connectors/scripts/facts.ts
  - packages/connectors/scripts/source.ts
  - packages/connectors/scripts/document.ts
  - packages/connectors/scripts/openapi.ts
  - packages/connectors/scripts/schema.ts
  - packages/connectors/scripts/check.ts
  - packages/connectors/scripts/verdict.ts
  - packages/connectors/scripts/rules.ts
  - packages/connectors/scripts/request-rules.ts
  - packages/connectors/scripts/read-rules.ts
  - packages/connectors/scripts/table-rules.ts
  - packages/connectors/scripts/parameters.ts
  - packages/connectors/scripts/requests.ts
  - packages/connectors/scripts/samples.ts
  - packages/connectors/scripts/contract.ts
  - packages/connectors/scripts/live.ts
  - packages/connectors/scripts/live-session.ts
  - packages/connectors/scripts/live-run.ts
  - packages/connectors/scripts/live-tables.ts
  - packages/connectors/scripts/live-judge.ts
---

# The Connector Factory

## How it works

The factory is the whole way from a system's name to a connector in use
([0094](../../docs/decisions/connectors/0094-connectors-factory-is-the-whole-workflow.md)). Its tools
run from `packages/connectors/scripts/`; no server, Hub or extraction code imports them. Only `live`
calls a provider's API.

- **Facts** (`facts.ts`): `facts.json`, in a connector's folder, holds the allowed addresses, per
  route a list of facts and the answered questions. A fact says one thing (the route, a parameter,
  where the rows or the total come, an error status) with the address, date, excerpt, SHA-256 of the
  excerpt and whether the tool or an agent stated it. A file does not read when an excerpt and its
  SHA-256 disagree, when an address is not a web address, or when an agent's excerpt for a parameter
  does not hold its name and each default, limit and value the fact states. An answer records the
  default it answered for.
- **Source** (`source.ts`, `pnpm run connector-source`): reads an OpenAPI 3 file, from its address or
  a downloaded copy of at most 20 MiB, into the facts of the routes named. For any other text an
  agent states the facts and the tool refuses an excerpt the text does not hold. `--check` reads each
  address again, names the facts that changed (the excerpt, and for the tool's facts what they say)
  and the reads they touch, and writes nothing. `schema.ts` reads a value's schema: a default or a
  limit counts wherever the schema writes it (`$ref`, `allOf`, `anyOf`, `oneOf`), and a `$ref` that
  leaves the file or points at nothing, or a part of the wrong shape, is refused. What it does not
  read it names: the fields inside an object, each with its default, and every other keyword that
  limits the value. A parameter whose name pages a list is marked `pages`; an agent's fact corrects
  that mark, and survives a new reading. The provider's file is never written to the repository.
- **Check** (`check.ts`, `pnpm run connector-check`): compares each read's requests and each
  `OPERATION` table with the facts, building both by the kit's own path (`requests.ts`): the read's
  schema parses the input, and a table's request is the one its copy sends first.
  - **Every rule answers** (`verdict.ts`): a rule returns `OK` with what it compared, `PROBLEM`, or
    `NO_FACT` with the fact that is missing. One that returns nothing does not compile. The report is
    derived from the verdicts, and says green only when every one is `OK`. It lists every red and
    question first, then what is not checked, saying once a line several places share.
    `request-rules.ts` holds the rules a read's request and a table's share; `read-rules.ts` and
    `table-rules.ts` add theirs.
  - **Red:** a route the source does not have, or a parameter a route the tool read does not list; a
    part of the route unfilled; a required parameter or body the probe or the table does not send; a
    value over the source's limit or outside its list; a paged list read with no paging; a page its
    own input refuses; a table input the read refuses; an address not allowed.
  - **To answer:** a source default a table's read does not send, until `facts.json` answers it
    (`hides-no-row`, or `gate-2`, which leaves it not checked). A new default asks again. Only what
    the read's own paging sends is excused.
  - **Not checked:** a limit, a default or a list of values the source does not state; a list with no
    recognised paging parameter, whatever its name; an object's fields and a limit the tool does not
    read; the answer (rows, total, errors), which the connector's own code reads; the agent's word
    alone; a required header or cookie; a value only an input fills, another value of a parameter the
    probe sends among them; what the source says outside a schema (a deprecation, the login scopes, a
    body only as a form, a list written as a repeated name, a style) and a default it writes only in
    a description; facts read over 35 days ago; the
    second and later requests of a copy; a `TABLE` source, writes, the read door and the login.

  It exits 1 on a red or an unanswered question, and never counts "not checked" as passed. Because
  no rule compares an answer, a connector with reads is never green today: gate 1 passes on no red
  and no open question, and the review reads the rest.
- **Public contract** (`contract.ts`): with `--base`, the check reads the connectors and the SDK of
  that commit and is red when the version did not go up and something a user of the connector meets
  changed: its origin, account kind, numbers, connections per Projeto or login; an operation's or a
  door read's input, fixed fields, paging kind, change filter or output shape; a table's declaration.
  Each field of a connector is placed in or out of the contract by type, so a new one does not
  compile until it is placed. A reworded label or description is not a change. An output built by a
  transform has no shape to compare, and the check counts those as not checked, as it does a
  connector gone since the base. CI runs it against the pull request's base. `--at` reads another
  commit the same way, without checking it out.

Besides the `probe`, the check builds a request for each value or shape an input field chooses
between (`samples.ts`), to see every parameter name an optional filter sends. A field whose value
changes no request is named.

## The proof on the real system

**Live** (`live.ts`, `pnpm run connector-live`) is gate 2. It runs only when `--at` names the checked
out commit and nothing is uncommitted, with the keys of a released test account and an `--out` folder,
both outside the repository.

- `live-session.ts` sends each request through `toRequest`, only to an address `facts.json` allows,
  signs in, renews and logs out. A login on the system's page comes back to `localhost:8765`.
- `live-run.ts` calls each read's first page as the kit asks it, then its second by the kit's paging
  rule (`placeAfter`, `pageInput`), and sends each filter the person gave a value for (or a listed
  value). `live-tables.ts` copies each declared table whole. They call reads only, and keep counts and
  codes, never a value.
- `live-judge.ts` says of each read and table `EQUAL`, `DIFFERENT` or `NOT PROVED`, and `DONE` of a
  login, renewal or logout. `EQUAL` is only a count of the whole compared with what the person sees on
  the system's screen (`--screen`), never with the API's total, which passes the same filter. A list
  with more to come, a filter and an answer that is no list are not proved, and `--screen` on one is
  refused. A table is counted by key, as the lake keeps it. With `--screen` and no `--at` it judges the
  saved counts again and calls nothing.
- A system that does not answer, or refuses by its rate limit, costs that line `NOT PROVED`; the
  proof does not wait and repeat. The logout ends every session the proof opened, also when it stops.
  A revoke names the account, so after a login that failed before the account was read the grant stays
  and the line says `NOT_REVOKED`. A system that revokes no token by the kit, as Google, keeps the
  grant until the person removes it there.

The real bodies stay in `--out`; the labels of tables are written there and never printed. Turning a
body into a recording of invented values is not built: a person still does it, or, for Mercado Livre,
`pnpm run record-connector`, which this tool does not replace yet. `live-tables.ts` also walks the tables of the account (`withAccountTables`).

## Where it lives

The tools are in [`packages/connectors/scripts/`](../../packages/connectors/scripts/). The check
reads `facts.json` from a connector's folder, or from `--facts`; a connector built before the factory may have none.

## What exists today

`connector-source`, `connector-check` and `connector-live`. CI runs the check against a pull
request's base.

## How to change it

Change the tool and follow the skill [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md).

## Decisions and rules

The factory is the whole workflow:
[0094](../../docs/decisions/connectors/0094-connectors-factory-is-the-whole-workflow.md).
