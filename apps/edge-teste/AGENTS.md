# @conexus/edge-teste

The test link's door: one Worker (`src/index.ts`) that forwards a request to the dispatcher only when the host names a test Worker `teste-<app>`; anything else answers 404. How it is published: [the Builder](../../knowledge/agents/builder.md).

Test: `npm run check:local -- apps/edge-teste/src/index.test.ts`; the typecheck runs `wrangler types --check`.

Never: open a production app version or a tool from this door; add logic beyond the host check.
