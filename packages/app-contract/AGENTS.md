# @conexus/app-contract

The contract between the platform and a Projeto's app, version 1 ([0019](../../docs/decisions/0019-handler-contract.md)): the `Manifest`, the `Caller` and its access, the `Db`, `Connectors` and failure shapes, the limits (`APP_LIMITS`, `APP_CALL_LIMITS`) and the page policy (`appContentSecurityPolicy`). The Hub, the dispatcher (`apps/edge`) and the SDK (`@conexus/app`) all read it.

Entry: `src/index.ts`, the only export.

Test: `npm run check:local -- packages/app-contract/src/<file>.test.ts`.

Never: add a dependency beyond `zod`; import another package; change a shape without every reader in `apps/server`, `apps/edge`, `packages/app` and `packages/hub-api` changing in the same pull request.
