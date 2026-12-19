---
title: The Connector Factory
description: The build-time commands that turn pinned documentation into the typed operation files of a connector, and what they refuse.
packages:
  - "@conexus/connectors"
code:
  - packages/connectors/scripts/factory.ts
  - packages/connectors/scripts/factory/
---

# The Connector Factory

## How it works

`pnpm run factory` is a build-time tool in `packages/connectors/scripts/`; no server, Hub or
extraction code imports it. The steps an agent follows and the manual part are in the Factory
reference of the connector skill.

- **Sources** (`factory/source.ts`): a pins file fixes each source by commit and SHA-256 and gives each
  operation its evidence. For a narrative page the evidence is the SHA-256 of the pinned line ranges.
  For a single OpenAPI file, parsed with the `yaml` package, it is the operation's node and the
  closure of its `#/` references; a reference that leaves the file is refused (the multi-file profile
  is not built).
- **Plan and approval** (`factory/plan.ts`): the plan's digest is the SHA-256 of its content with
  sorted keys (`factory/canonical.ts`). An approval names that digest, the approver and the `HEAD` it
  was given on. An operation with no evidence carries none and stays in review. A plan made with
  `--previous` lists the operations affected, unchanged, added and removed.
- **Compose and publish** (`factory/compose.ts`, `factory/render.ts`): the operation file follows the
  typed `meu-sistema/operations/registros.ts` and is written through the repository's Biome. Values
  no source gave (the expired-key status, a cursor's age) keep the template's `.invalid` marker, so the
  report and `catalog.test.ts` list them. Compose
  works in a staging folder next to a copy of the live folder; publish takes a lock, checks `HEAD`
  and the live generated files against what compose saw, writes the manifest first with both hashes
  of each changing file, then the files, then the final manifest, so a crashed publish resumes.
- **Report** (`factory/report.ts`): evidence links, the diff, the conformance of the staged test and
  each `.invalid` line.

- **Paging** (`factory/plan.ts`, `factory/render.ts`): `NONE`, `CURSOR` and `LINK`. A `LINK` operation is
  ready like any other and renders a typed read in the shape of the kit's `lancamentos` and `historico`
  (`connector-sdk/src/test-connector-link.ts`): the brief's `next` names the body field that carries the
  next page's full URL (Graph's `@odata.nextLink`), and with no `next` the `Link` header (RFC 8288)
  does, read with `nextLinkOf`. The request goes through `continued`. `base` is optional and written
  into `ListPaging.LINK` only when the brief declares it, for a provider whose next link changes
  route (GitHub's `/repos` to `/repositories`); without one the request's route is the base.

Not built: multi-file OpenAPI, writes, a maintenance trigger, and a
publish by Git with an expected head. Two publishes in two processes are kept apart by the lock, which
`factory-compose.test.ts` exercises in one process only.
