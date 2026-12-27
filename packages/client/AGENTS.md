# @conexus/client

The typed client of the Hub's operations: the address, the send, the reply parse and the failure (`createHubClient`, `HubFailure`). The operations themselves belong to `@conexus/contracts`; see [the README](README.md) for the files.

Entry: `src/index.ts`, the only export.

Test: `pnpm run check:local packages/client/src/<file>.test.ts`.

Never: keep a second copy of an operation (code C28); generate code (types come from the Zod operations); add a cache or query keys (those are the web's, TanStack Query).
