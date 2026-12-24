# 0003. One tree, a package per owned subject, walls checked by a machine

Status: Accepted

## Context

The old code's folder rules were prose, broken in practice. The founder asked to study structure, imports and packages against references. The first rule (two consumers or a versioned contract) no longer fits.

## Decision

**The rule.** A package exists where it gives a subject its own owner, door (`exports`) and documentation, even before a second consumer; a Hub subject becomes a package only after its dependency audit; publishing outside the repository is the founder's call.

**Today.** One pnpm workspace (`pnpm-workspace.yaml`, `nodeLinker: hoisted`), one lockfile; the site keeps its own (card #1797). These `package.json`:

- root: scripts and shared tools.
- `apps/server`, `apps/web`, `apps/app-dispatcher` (dispatcher, outbound wall), `apps/app-test-dispatcher` (the test link's door).
- `apps/extraction/tap`: the extraction's adapter over the kit; the rest is Python [0074].
- `infra/aws`: the CDK platform [0073].
- `packages/agents` (agents [0084]), `packages/contracts` (the Hub's operations and schemas, one folder per domain), `packages/client` (Hub client), `packages/app-contract` (the generated app's versioned contract), `packages/connector-sdk`, `packages/connectors` (kit).
- `packages/app-sdk` (app SDK; nothing outside imports it), `packages/app-authoring` (skills, starter; `starter/` is outside the workspaces), `packages/evals`.

**The server.** `apps/server/src` holds `main.ts` with the files that wire it, `testing/` (the test support that builds the whole Hub), and three folders:

- `infra/`: technique without a subject (database, HTTP, AWS, Cloudflare, mail).
- `platform/`: what every module uses (identity, audit, notifications, operations, status, projects).
- `modules/`: the product (access, connectors, lakehouse, data, ontology, saved-queries, apps, agents).

`modules/` imports `platform/`, which imports `infra/`, never the other way. A subject has one door, `index.ts`, and keeps its tables in `schema.ts`; a foreign key's table leaves by `public-schema.ts`. A new subject is a folder of `platform/` when more than one module needs it and it needs no module, else of `modules/`. dependency-cruiser enforces this; an exception is a named file in the rule, and the list only shrinks.

Folder, package and file names follow the market's words when the change moves only paths. Persisted ids, Worker names, domains and the public API keep theirs. A new package enters the list above in its pull request.

**Other repositories.** None is method or architecture source; their code enters only by a card.

- `conexus-hq`: historic, the former supervisor's home.
- `conexus-harness`: active, the Builder's reference lab; not product.

## Criterion

None written before. Brought from earlier work.

## Result

The walls run in CI (`pnpm run deps`).

## Consequences

No published package: `exports` point at `.ts` source, so publishing needs a build and amends [0002]. No import alias.

## Reopens when

The checker cannot express a rule the guides need, or a subject needs to be deployed alone.

## State

Brought. Founder, 2026-10-13: "5. B", "6. A", "7. A". Amended by [0073], [0074]. Rule rewritten 2026-11-30. Founder: "1. Aprovo". "5. Sim": the founder archives `conexus-os` and `conexus-hq` on GitHub. Amended 2026-12-05: "3. Não se le até remove que ele existe", "8. Sim". Amended 2026-12-24. Founder: "eu concordo com suas recomendações nas 5 perguntas". Replaces the folders of card #1642. The folders move in the 15 blocks that follow M2; until then `main` keeps the old names.

[0002]: 0002-typescript-node-24-run-directly.md
[0073]: ../lakehouse/0073-platform-by-cdk-one-stack-per-company.md
[0074]: ../lakehouse/0074-python-for-extraction-in-apps-extraction.md
