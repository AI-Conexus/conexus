# @conexus/connectors

The connector kit: one folder per connector (`sankhya/`, `mercado-livre/`, `hubspot/`), the shared `kernel/` (definition, auth, OAuth, conformance) and `CONNECTORS`, the catalog the Hub lists. Decisions: [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md), [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md). Skill: [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md).

Entry points (`exports`): `.`, `./calls` (what an app may read) and `./testing` (the doubles).

Test: `npm run check:local -- packages/connectors/src/<file>.test.ts`. A double answers with bodies recorded from the real service (`npm run record-connector`, testing T29). `npm run test:docs` reads the live Sankhya spec and needs `SANKHYA_SPEC_ONLINE=1`.

Never: import `apps/`, other packages, `pg`, `drizzle-orm`, `fastify` or `@mastra` (rule `connectors-kit-stands-alone`); use the kit outside `apps/server/src/hub/connectors/` (security S36); answer a double with a body typed by hand (testing T29); name a connector in `apps/extraction`.
