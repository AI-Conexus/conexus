---
title: How to run it
description: The commands of the root package.json, the local database for the server tests, and what the server needs to start.
packages:
  - "@conexus/server"
  - "@conexus/web"
code:
  - package.json
  - scripts/check-local.ts
  - apps/server/package.json
  - apps/server/src/infra/config/config.ts
  - apps/server/src/infra/config/studio.ts
  - tests/e2e/live-hub.ts
---

# How to run it

## How it works

Use Node 24 (`.nvmrc` names the version) and install once, at the root, with `pnpm install --frozen-lockfile`. Each command
in the table is a script of the root [`package.json`](../../package.json), which has them all.

| Command | What it does |
| --- | --- |
| `pnpm run check:local <test files>` | On committed work only: the light checks, Biome on the files changed since `origin/main`, the typecheck of their projects and the tests you name |
| `pnpm run check` | The lint, typecheck and repository gates together |
| `pnpm run verify` | `check`'s main gates, the script and workspace tests and the build; not the journeys |
| `pnpm run docs` | Checks the documents: ceilings, links, paths, the stack map and `knowledge/llms.txt` |
| `pnpm run knowledge` | Writes `knowledge/llms.txt` again |
| `pnpm run docs:site` | Installs and starts the documentation site |
| `pnpm run openapi` | Prints the Hub's OpenAPI document |
| `pnpm run new-connector <id> "<Name>"` | Copies the template connector into `packages/connectors/src/<id>/` |
| `pnpm run build` | Builds the workspaces that have a build script |
| `pnpm run e2e` | Builds the server, the screens and the test apps, then walks the journeys in a headless browser |
| `pnpm run studio` | Opens the Mastra Studio against a running local Hub |

[`check-local.ts`](../../scripts/check-local.ts) says what `check:local` runs and why it stays small.

## The local database

The server tests and the journeys need PostgreSQL 18. [Run the server tests on a local
database](../../docs/how-to/local-database.md) gives the container, the login and the three
variables. `pnpm --filter @conexus/server test` builds first, then runs the server's tests.

## The server

`pnpm --filter @conexus/server start` builds the server's three bundles and runs
[`main.ts`](../../apps/server/src/main.ts). It serves the screens from `apps/web/dist`, so build
them with `pnpm --filter @conexus/web run build` first.

The server reads its settings from environment variables, and secrets from files that variables
ending in `_FILE` name. [`config.ts`](../../apps/server/src/infra/config/config.ts), with the `config-*.ts` files beside it,
is the list; a missing or invalid one stops the start with `CONFIG_INVALID`. It also refuses to start on a
database whose migrations are missing or changed; `node src/main.ts migrate` applies them.

The journeys run a Hub without outside accounts: [`live-hub.ts`](../../tests/e2e/live-hub.ts)
starts the Hub's two listeners in process on a real database and fakes the mail provider, Neon,
Cloudflare, AWS, the Sankhya and Mercado Livre.

The Studio needs `HUB_STUDIO=1`, `HUB_STUDIO_COMPANY` and a `HUB_PUBLIC_ORIGIN` on
`http://localhost` ([`config-studio.ts`](../../apps/server/src/infra/config/studio.ts)).
`pnpm run studio` also reads `HUB_PORT` and a `studio-presets.json` kept outside Git.

## Where it lives

| What | Where |
| --- | --- |
| The scripts | [`package.json`](../../package.json) and each workspace's `package.json` |
| The server's settings | [`apps/server/src/infra/config/config.ts`](../../apps/server/src/infra/config/config.ts) and the `config-*.ts` files beside it |
| The journeys | [`tests/e2e/`](../../tests/e2e/) |
| The production server | [Set up the Hub server](../../docs/how-to/hub-server.md) |

## What exists today

The repository holds no ready-made environment file for a developer's server: to run the whole Hub
by hand, give each variable of the `config*.ts` files yourself.

## How to change it

A new setting enters `config.ts` or a `config-*.ts` file and, for production,
[`compose.yaml`](../../infra/compose.yaml) or the server's `hub.env` when it names an account.

## Decisions and rules

- The test database: [0037](../../docs/decisions/platform/0037-postgresql-18-and-drizzle-1-for-the-hub-database.md), [data D9](../../docs/guides/data.md), [testing T19](../../docs/guides/testing.md).
- The Studio, development only: [0084](../../docs/decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md).
- What runs locally before a push: [delivery L29](../../.agents/references/delivery.md).
