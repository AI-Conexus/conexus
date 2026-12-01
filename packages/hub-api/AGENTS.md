# @conexus/hub-api

The Hub's operations, declared once in Zod (code C28): addresses, failures and the shape of every call, from which the OpenAPI is emitted (`npm run openapi`). It also holds the company-data access contract (`company-data.ts`): describe, read and act, which agents and apps reach data through.

Entry points (`exports`): `.` and `./conformance` (the contract's conformance suite).

Test: `npm run check:local -- packages/hub-api/src/<file>.test.ts`; a change to an operation also runs `apps/server/src/openapi-contract.test.ts`.

Never: change the access contract without an issue labelled `contrato` (delivery L1); import another workspace package but `@conexus/app-contract`.
