# 0095. The server is infra, platform and modules

Status: Accepted

## Context

[0003] owns the tree and its packages. The architecture study of 2026-12-24 measured the server's imports and rehearsed the move to this layout. Card #1642 had approved `hub/`, `knowledge/` and `lake/`.

## Decision

**The server.** `apps/server/src` holds `main.ts` with the files that wire it, `testing/` (the test support that builds the whole Hub), and three folders:

- `infra/`: technique without a subject (database, HTTP, AWS, Cloudflare, mail).
- `platform/`: what every module uses (identity, audit, notifications, operations, status, projects).
- `modules/`: the product (access, connectors, lakehouse, data, ontology, saved-queries, apps, agents).

`modules/` imports `platform/`, which imports `infra/`, never the other way. A subject has one door, `index.ts`, and keeps its tables in `schema.ts`; a foreign key's table leaves by `public-schema.ts`. A new subject is a folder of `platform/` when more than one module needs it and it needs no module, else of `modules/`. dependency-cruiser enforces this; an exception is a named file in the rule, and the list only shrinks.

Folder, package and file names follow the market's words when the change moves only paths. Persisted ids, Worker names, domains and the public API keep theirs.

## Criterion

The import rules in CI (`pnpm run deps`) refuse an import against the direction.

## Result

Rehearsed in 15 blocks, not applied.

## Consequences

It replaces the folders of card #1642. The folders move in the 15 blocks that follow M2; until then `main` keeps the old names.

## Reopens when

The checker cannot express a rule the guides need.

## State

Accepted. Founder, 2026-12-24, to the study's five questions: "eu concordo com suas recomendações nas 5 perguntas".

[0003]: 0003-repository-shape.md
