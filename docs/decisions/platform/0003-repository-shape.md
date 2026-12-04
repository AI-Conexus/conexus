# 0003. One tree, a package per owned subject, walls checked by a machine

Status: Accepted

## Context

The old code's folder rules were prose, broken in practice. The founder asked to study structure, imports and packages against references. The first rule (two consumers or a versioned contract) no longer fits.

## Decision

**The rule.** A package exists where it gives a subject its own owner, door (`exports`) and documentation, even before a second consumer; a Hub subject becomes a package only after its dependency audit; publishing outside the repository is the founder's call.

**Today.** One pnpm workspace (`pnpm-workspace.yaml`, `nodeLinker: hoisted`), one lockfile; the site keeps its own (card #1797). These `package.json`:

- root: scripts and shared tools.
- `apps/server`, `apps/web`, `apps/edge` (dispatcher, outbound wall), `apps/edge-teste` (the test link's door).
- `apps/extraction/tap`: the extraction's adapter over the kit; the rest is Python [0074].
- `infra/aws`: the CDK platform [0073].
- `packages/agents` (agents [0084]), `packages/hub-api` (the Hub's routes), `packages/client` (Hub client), `packages/app-contract` (the generated app's versioned contract), `packages/connectors` (connector kit).
- `packages/app` (app SDK; nothing outside imports it), `packages/app-authoring` (skills, starter; `starter/` is outside the workspaces).

The Hub and `platform` are folders. dependency-cruiser enforces the import law, subject walls included. A new package enters this list in its pull request.

**Other repositories.** None is method or architecture source; their code enters only by a card.

- `conexus-os`: historic, read only per `AGENTS.md`.
- `conexus-hq`: historic, the former supervisor's home, pointing to `conexus-os`.
- `conexus-harness`: active, the Builder's reference lab; not product, not a Conexus package.

## Criterion

None written before. Brought from earlier work.

## Result

The walls run in CI (`pnpm run deps`).

## Consequences

No published package: `exports` point at `.ts` source, so publishing needs a build and amends [0002]. No import alias.

## Reopens when

The checker cannot express a rule the guides need, or a subject needs to be deployed alone.

## State

Brought. Founder, 2026-10-13: "5. B", "6. A", "7. A". Amended by [0073], [0074]. Rule rewritten 2026-11-30. Founder: "1. Aprovo". "5. Sim": the founder archives `conexus-os` and `conexus-hq` on GitHub.

[0002]: 0002-typescript-node-24-run-directly.md
[0073]: ../lakehouse/0073-platform-by-cdk-one-stack-per-company.md
[0074]: ../lakehouse/0074-python-for-extraction-in-apps-extraction.md
