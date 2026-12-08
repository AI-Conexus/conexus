# @conexus/connectors

The catalog of connectors: one folder per connector (`sankhya/`, `mercado-livre/`, `hubspot/`, `google-agenda/`) and `CONNECTORS`, the list the Hub reads. Each connector is written on [`@conexus/connector-sdk`](../connector-sdk/AGENTS.md). Decisions: [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md), [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md). Skill: [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md).

New connector: `pnpm run new-connector <id> "<Name>"` copies `meu-sistema/`, the template, an invented system that is never in `CONNECTORS`. Then, in order: add the new one to `CONNECTORS`, the one registration, and see it in Integrações of the local Hub; record the real answers; replace each invented line that `src/catalog.test.ts` lists; declare its tables, so it can appear in Dados; open the pull request. The skill's [add](../../.agents/skills/conexus-connector/references/add.md) page has each step.

Entry points (`exports`): `.`, `./calls` (what an app may read) and `./testing` (the doubles).

Test: `pnpm run check:local packages/connectors/src/<file>.test.ts`. A double answers with bodies recorded from the real service (`pnpm run record-connector`, testing T29). `pnpm run test:docs` reads the live Sankhya spec and needs `SANKHYA_SPEC_ONLINE=1`.

Never: import `apps/`, a package other than `@conexus/connector-sdk`, `pg`, `drizzle-orm`, `fastify` or `@mastra` (rule `connectors-kit-stands-alone`); use the kit outside `apps/server/src/hub/connectors/` (security S36); answer a double with a body typed by hand (testing T29); name a connector in `apps/extraction`.
