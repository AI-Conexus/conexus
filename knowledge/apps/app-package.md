---
title: The app package
description: The SDK an app's code imports, the platform contract it is written against, and what a version carries to the Hub.
sidebar_position: 1
packages:
  - "@conexus/app-sdk"
  - "@conexus/app-contract"
code:
  - packages/app-sdk/
  - packages/app-contract/
---

# The app package

`packages/app-sdk` (`@conexus/app-sdk`) is the SDK an [app](../../docs/glossary.md#apps)'s code imports. The starter every app begins from
lives in another package ([app authoring](app-authoring.md)). The [platform](../../docs/glossary.md#the-product) side of the same
contract, which the [dispatcher](../../docs/glossary.md#apps) and the [Hub](../../docs/glossary.md#the-product) read, lives in `packages/app-contract`
([the app contract and the dispatcher](app-contract-and-dispatcher.md)).

## How it works

### Two packages, one contract

`@conexus/app-contract` is what the platform enforces: the `Manifest` schema and
`versionFiles`, `APP_LIMITS` (1,000 files, 10 MiB a [version](../../docs/glossary.md#apps)), `APP_CALL_LIMITS`, the page's
content security policy and `serveApp`, the Worker entry every app runs
(`packages/app-contract/src/index.ts`). `@conexus/app-sdk` is what the author writes against. Its
`defineOperations` and `defineRoles` only fix types; `query`, `write` and `defineHandlers` are
the server side; `createApi`, `can` and `readCaller` are the screen side
(`packages/app-sdk/src/index.ts`).

The Hub validates a version with the contract when it receives it (`versionFiles` in
`packages/app-contract`), and `serveApp` is the entry of the deployed Worker.

### What gates a version

The [Builder](../../docs/glossary.md#agents) verifies through its native agent. What reaches the Hub is a `VersionFolder` of the
manifest and base64 files, which the Hub validates through `hub.apps.sendFromBuilder`. What happens
to the folder next is in [the Hub side of an app](hub-apps.md).

A version carries no source and no `node_modules`: only `manifest.json` (with the migrations
inline), the minified `worker.js`, and the built screens under `assets/`.

`scripts/app-pack.ts` packs the hand-written test apps in `tests/apps/`. The end-to-end tests and
the publish workflow use it. It bundles with the same Wrangler dry run and checks the same
`versionFiles` and `APP_LIMITS`, so a test version has the shape the Hub accepts.

## Where it lives

| Piece | File |
| --- | --- |
| The SDK's [door](../../docs/glossary.md#code) | [`packages/app-sdk/src/index.ts`](../../packages/app-sdk/src/index.ts) |
| The contract's door | [`packages/app-contract/src/index.ts`](../../packages/app-contract/src/index.ts) |
| The packer | [`scripts/app-pack.ts`](../../scripts/app-pack.ts) |

## What exists today

The SDK has the type helpers, the server helpers and the screen helpers above. The contract holds
the manifest, the limits and the Worker entry. A version has no source on the Hub.

## How to change it

A change to what the platform enforces goes in `packages/app-contract` and reaches the Hub and the
dispatcher through the same package. A change to what an author writes goes in `packages/app-sdk`
([app authoring](app-authoring.md)).

## Decisions and rules

- Apps on the platform contract: [0055](../../docs/decisions/apps/0055-apps-on-the-platform-contract.md).
- One call's limits: [0047](../../docs/decisions/apps/0047-one-call-limits-in-the-dispatcher.md).
