# The app package

`packages/app` (`@conexus/app`) is the SDK an app's code imports. This page explains how it works.
The starter every app begins from lives in another package
([app authoring](app-authoring.md)). The platform side of the same contract, which the dispatcher
and the Hub read, lives in `packages/app-contract`
([the app contract and the dispatcher](app-contract-and-dispatcher.md)).

## Two packages, one contract

`@conexus/app-contract` is what the platform enforces: the `Manifest` schema and
`versionFiles`, `APP_LIMITS` (1,000 files, 10 MiB a version), `APP_CALL_LIMITS`, the page's
content security policy and `serveApp`, the Worker entry every app runs
(`packages/app-contract/src/index.ts`). `@conexus/app` is what the author writes against. Its
`defineOperations` and `defineRoles` only fix types; `query`, `write` and `defineHandlers` are
the server side; `createApi`, `can` and `readCaller` are the screen side
(`packages/app/src/index.ts`).

The Hub validates a version with the contract when it receives it (`versionFiles` in
`packages/app-contract`), and `serveApp` is the entry of the deployed Worker.

## What gates a version

The old check program left the package: the Builder verifies through its native agent (the
founder's decision of 2026-11-29). What reaches the Hub is a `VersionFolder` of the manifest and
base64 files, which the Hub validates through `hub.apps.sendFromBuilder`. What happens to the folder next is in
[the Hub side of an app](hub-apps.md).

A version carries no source and no `node_modules`: only `manifest.json` (with the migrations
inline), the minified `worker.js`, and the built screens under `assets/`.

`scripts/app-pack.ts` packs the hand-written test apps in `tests/apps/`. The
end-to-end tests and the publish workflow use it. It bundles with the
same Wrangler dry run and checks the same `versionFiles` and `APP_LIMITS`, so a test version has
the shape the Hub accepts.
