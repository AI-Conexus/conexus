# @conexus/app-dispatcher

The Cloudflare edge for generated apps ([0018](../../docs/decisions/apps/0018-apps-on-workers-for-platforms.md)). Each app version is a Worker in a Workers for Platforms namespace. `src/dispatcher.ts` receives every request to an app host and provides the `Db` and `Connectors` entrypoints an app uses; `src/outbound.ts` is the wall that ends every `fetch` an app makes (`wrangler.outbound.jsonc`). Wrangler config: `wrangler.jsonc`.

Test: `pnpm run check:local apps/app-dispatcher/src/<file>.test.ts`; the typecheck runs `wrangler types`, which writes the untracked `worker-configuration.d.ts`.

Never: give an app a binding or a secret (0018); let `outbound.ts` pass a request ([security S4](../../docs/guides/security.md)); read the Hub's data here except through `@conexus/contracts` and `@conexus/app-contract`.
