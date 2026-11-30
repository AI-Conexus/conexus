# The app package

`packages/app` (`@conexus/app`) is everything the Builder writes an app with. It has three parts:
the skills that teach the Builder, the starter every app begins from, and the SDK the app's code
imports. This page
explains how each part works. The old Builder's turn, which ran them on a machine, left the
repository in the removal of the old harness. The Builder in
`packages/agents/src/builder/` does not load this package's skills. The platform side of the same contract, which the
dispatcher and the Hub read, lives in `packages/app-contract`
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

## The skills

`packages/app/skills/` holds five skills:

- `conexus-plan-new` plans a new app: explore, find the data, design the screens, interview the
  person, write the plan under `.conexus/plans/` and ask for approval with `submit_plan`.
- `conexus-plan-change` does the same for a change to an existing app, tracing what depends on
  the part that changes.
- `conexus-build` builds an approved plan in small steps, each proved by `conexus_check`, and
  sends a difference the person would notice back to a new plan.
- `conexus-app` is how screens look and are composed: three forms (page, panel, system) and
  complete example pages in `references/`.
- `conexus-data` is the server side: operations in Zod, handlers, roles, connectors, failures
  and migrations.

`readSkills()` reads each folder from the server's own copy of the package
(`packages/app/src/skills.ts`). No agent loads them now: the Builder's machine template copies only
`packages/agents/src/builder/skills`. A test type-checks every example file in
`references/` against the starter, by the path its first line names
(`packages/app/src/skills.test.ts`), so an example that drifts from the kit fails CI. The test runs
`tsc` with the starter's own `tsconfig.json`: the screens against the DOM, and the server and
shared code against Worker types only. It writes the screens' client, `src/conexus/api.gen.ts`,
into the copy of the starter itself.

## The starter becomes version 0

`packages/app/starter/` is a plain Vite project: React 19, TanStack Router and Query, Tailwind,
a shadcn-style kit on Base UI under `src/components/ui/`, Recharts and TanStack Table. It has its
own `package.json` and lockfile and one route, an empty state that says "Este app ainda está
vazio". It has no `shared/`, no `server/` and no generated client. Two details exist for the
content security policy: `main.tsx` tells Base UI not to write style elements, and
`vite.config.ts` sets `assetsInlineLimit: 0` because the policy allows no `data:` address.

The starter's files were committed as "Start the app" in a Git repository per Project, and a version's number counted the commits after that one, so the starter was version 0; that repository left with the old Builder.


## What gates a version

The old check program left the package: the Builder verifies through its native agent (the
founder's decision of 2026-11-29). The skills still name its tool, `conexus_check`, and the client
it wrote. What reaches the Hub is a `VersionFolder` of the manifest and base64 files, which the Hub
validates through `hub.apps.sendFromBuilder`. What happens to the folder next is in
[the Hub side of an app](hub-apps.md).

A version carries no source and no `node_modules`: only `manifest.json` (with the migrations
inline), the minified `worker.js`, and the built screens under `assets/`.

`scripts/app-pack.ts` packs the hand-written test apps in `tests/apps/`. The
end-to-end tests and the publish workflow use it. It bundles with the
same Wrangler dry run and checks the same `versionFiles` and `APP_LIMITS`, so a test version has
the shape the Hub accepts.
