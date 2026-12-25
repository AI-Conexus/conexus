# @conexus/connector-sdk

The core a connector is written on: the definition, operations, logins (pasted keys and OAuth), sessions, the copy's tables, the skill and the conformance. A connector lives in [`@conexus/connectors`](../connectors/AGENTS.md) and imports this package by name. Decision: [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md). Skill: [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md).

Entry points (`exports`): `.` (writing a connector, and the Hub) and `./testing` (the conformance, the loopback and OAuth doubles, the documentation page reader, and `caderno`, the invented connector whose account has tables, from `src/test-connector-account.ts`), for tests and doubles only.

Test: `pnpm run check:local packages/connector-sdk/src/<file>.test.ts`. A test that needs "a connector" uses the invented one, `src/test-connector.ts` with its double `src/test-connector-fake.ts`; OAuth and what a real connector declares are tested in `packages/connectors/src/*.test.ts`.

Never: import `apps/`, other packages, `pg`, `drizzle-orm`, `fastify` or `@mastra` (rule `connector-sdk-stands-alone`); name a provider (security S36); load `./testing` in a production file (rule `sdk-doubles-only-in-tests-and-doubles`).
