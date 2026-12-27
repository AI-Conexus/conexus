# @conexus/app-sdk

The SDK a Projeto's app is written with ([0055](../../docs/decisions/apps/0055-apps-on-the-platform-contract.md)): `defineOperations` and `defineRoles` (operations in Zod), `defineHandlers` with `query` and `write`, `defineData`, `defineConnectors`, and the client side `createApi`, `can` and `readCaller`. Nothing outside imports it ([0003](../../docs/decisions/platform/0003-repository-shape.md)).

Entry: `src/index.ts`, the only export.

Test: `pnpm run check:local packages/app-sdk/src/<file>.test.ts`; `src/types.check.ts` holds the type-level checks the typecheck runs.

Never: import the connector kit except its types, through `@conexus/connectors/calls` (security S36); hand a handler anything but `db`, `caller` and `connectors` (security S4).
