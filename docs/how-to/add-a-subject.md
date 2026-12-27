---
description: What a new Hub subject with tables, an agent tool and a screen touches, in order.
---

# Add a subject to the Hub

A subject is a folder that holds one product theme ([0003](../decisions/platform/0003-repository-shape.md)):
its routes, tables, tests and a `index.ts`. This page lists what a new Hub subject with tables, an
agent tool and a screen touches, in order, and which part of the repository refuses a missing
step. Start from `apps/server/src/modules/lakehouse/provisioning/`, a complete one. `apps/server/src/modules/ontology/`
shows a subject that stops at the tables.

A step that says "nothing refuses it" is held by the review alone. Nothing refuses a subject
that has no `index.ts`, no knowledge page or no line in [the architecture](../architecture.md), so
write those.

## Steps

1. **The card.** A card, a GitHub issue on the board ([delivery L5](../../.agents/references/delivery.md)).
2. **The decision.** A record in `docs/decisions/<module>/` for a choice that is costly to undo, then
   `pnpm run knowledge`, which lists it in the generated map.
3. **The contract.** `packages/contracts/src/<subject>.ts`, each route by `defineOperation`
   (`packages/contracts/src/core/operation.ts`), exported from `packages/contracts/src/index.ts`. `pnpm run
   openapi` emits the contract, and `apps/server/src/openapi-contract.test.ts` compares the routes with it.
4. **The tables.** `apps/server/src/modules/<subject>/schema.ts` (under `platform/` when every module
   uses the subject), with `pgSchema` and a row policy. Drizzle finds every `schema.ts` by the glob in `apps/server/drizzle.config.ts`. Run `pnpm --filter
   @conexus/server run generate` to write the migration. `pnpm run migrations` checks it.
5. **The grants.** The role and grant list changes in a pull request of its own, with the founder's
   word ([data D11](../guides/data.md)), and `apps/server/database-grants.sql` follows. The catalog
   snapshot test `apps/server/src/infra/database/catalog.test.ts` fails when they differ.
6. **The isolation test.** One test that two companies never read each other's rows, as
   `infra/database/isolation-ontology.test.ts` does. Nothing refuses its absence.
7. **The door.** `modules/<subject>/index.ts` exports what other subjects may use, and
   `public-schema.ts` only when another owner needs a foreign key to a table
   (`identity/public-schema.ts`). dependency-cruiser refuses an import that goes around them
   (`subject-only-through-public`, `table-door-only-for-foreign-keys-and-schema`).
8. **The wiring.** `apps/server/src/main.ts` makes the subject and hands its door to the others. A
   Mastra workflow is registered in `createMastra` (`apps/server/src/modules/agents/mastra/index.ts`,
   `workflows`). A queue or a clock that starts and stops with the Hub joins `start`, `settle` and
   `close` in `apps/server/src/conversations-of.ts`, and a pass that runs once at start is called in
   `main.ts` after the Hub listens. dependency-cruiser refuses a wiring that goes around the doors.
9. **The agents' part.** `apps/server/src/modules/agents/mastra/` and `apps/server/src/modules/agents/model-accounts/`, the only places `@mastra/*` may be
   imported in the server. The Builder is `packages/agents/src/builder/`; a subject that reaches another agent waits for its card.
10. **The screens.** `apps/web/src/features/<subject>/`, with `api/`, `components/`, `hooks/` and `utils/`
    as it needs them and no `index.ts` (web W1, W4), its routes in `apps/web/src/routes/`, its lines in
    [the screens list](../reference/screens.md) and its layout tests. `web-tree-shape` refuses a folder
    in the wrong place, and `conexus-qa` walks the screens.
11. **The boundary.** A mechanism written by hand, past what a library does, gets a section in
    [boundaries](../reference/boundaries.md), and `pnpm run boundaries` checks it.
12. **The knowledge page.** A page in `knowledge/<section>/` for how the subject works
    ([delivery L21, L24](../guides/delivery.md)), and a short entry in `docs/architecture.md`.

## Check it

Commit, then run `pnpm run check:local`, which runs `deps`, `docs` and `migrations` among its checks.
