# @conexus/app-contract

The contract between the platform and a Projeto's app, version 1 ([0019](../../docs/decisions/apps/0019-handler-contract.md)): the `Manifest`, the `Caller` and its access, the `Db`, `Connectors` and failure shapes, the limits (`APP_LIMITS`, `APP_CALL_LIMITS`) and the page policy (`appContentSecurityPolicy`). The Hub, the dispatcher (`apps/app-dispatcher`) and the SDK (`@conexus/app-sdk`) all read it.

Entry: `src/index.ts`, the only export.

Test: `pnpm run check:local packages/app-contract/src/<file>.test.ts`.

Never: change a shape without every reader in `apps/server`, `apps/app-dispatcher`, `packages/app-sdk` and `packages/contracts` changing in the same pull request.
