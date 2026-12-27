---
title: The stack
description: What each runtime, library and outside service does inside Conexus; the reading list and traps stay in the stack reference.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/contracts"
  - "@conexus/agents"
  - "@conexus/app-dispatcher"
  - "@conexus/infra-aws"
code:
  - package.json
  - apps/server/package.json
  - apps/web/package.json
  - apps/server/src/main.ts
  - infra/compose.yaml
---

# The stack

This page says what each piece does in Conexus. [The stack reference](../../docs/reference/stack.md)
owns the other half: where to read about each piece and the traps found. Versions are pinned in each
`package.json` and lockfile.

## How it works

The code is TypeScript. Node runs the server's source directly ([`package.json`](../../package.json)
asks for Node 24; `pnpm start` in `apps/server` runs `node src/main.ts`), and the build bundles only
three files the server loads, such as the invitation e-mail. Python serves one part, the data extraction. One repository holds
`apps/*`, `packages/*`, the tap and `infra/aws` as pnpm workspaces.

### The server

| Piece | What it does here |
| --- | --- |
| Fastify | Serves the Hub's API, the built screens and the edge listener |
| zod and `fastify-type-provider-zod` | One schema validates a request, checks a reply and types the client |
| PostgreSQL and Drizzle | The Hub's tables, their migrations and row policies |
| Better Auth | Sign-in, sessions, organizations as companies, members and invitations |
| Mastra | The one `Mastra` instance: the Builder's agent and controller, workflows, memory, storage and traces ([agents and Mastra](../agents/overview.md)) |
| AWS SDK | Creates each company's lake and starts the copy tasks |
| Neon SDK | Creates the Neon project that holds a company's app databases |
| `pino` | The program's log |

### The screens

| Piece | What it does here |
| --- | --- |
| React and Vite | The screens, built into `apps/web/dist`, which the server serves |
| TanStack Router | One file per route |
| TanStack Query | Reads and writes the Hub through the typed operations |
| Base UI, shadcn pieces and Tailwind | The pieces under `apps/web/src/components/` and their styles |
| `react-hook-form` | Forms, checked by a zod schema, the operation's body schema where one fits |

[The screens](../platform/screens.md) says how the screens are built.

### Agents and machines

| Piece | What it does here |
| --- | --- |
| `@mastra/memory`, `@mastra/pg` | The conversation's memory and Mastra's tables |
| `ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai` | The model providers a person's or company's account calls |
| E2B | The machine where the Builder writes an app |

### The data and the edge

| Piece | What it does here |
| --- | --- |
| AWS CDK | The lake's templates in [`infra/aws`](../../infra/aws/) |
| Meltano, `singer-sdk`, PyIceberg, dbt-athena | The copy and treatment tasks in [`apps/extraction`](../../apps/extraction/) ([lakehouse](../lakehouse/overview.md)) |
| Cloudflare Workers for Platforms | Runs each version of a generated app |
| Cloudflare Tunnel and Workers VPC | The browser's way to the server, and the dispatcher's way to its edge port |
| Docker Compose | Runs the server and `cloudflared` on one machine |

## Where it lives

Each workspace's `package.json` pins its own dependencies:
[`apps/server`](../../apps/server/package.json), [`apps/web`](../../apps/web/package.json),
[`packages/`](../../packages/) and [`infra/aws`](../../infra/aws/). The extraction's Python pins
are in [`pyproject.toml`](../../apps/extraction/pyproject.toml). The production server's containers are in
[`compose.yaml`](../../infra/compose.yaml).

## What exists today

Everything above is on `main`. [Conexus from the inside](index.md) says what exists today.

## How to change it

A new dependency needs a row in [the stack reference](../../docs/reference/stack.md): `pnpm run docs`
refuses a workspace dependency without one.

## Decisions and rules

- TypeScript on Node 24, React and Vite: [0002](../../docs/decisions/platform/0002-typescript-node-24-run-directly.md).
- Fastify: [0004](../../docs/decisions/platform/0004-fastify-for-the-hub.md). Drizzle: [0005](../../docs/decisions/platform/0005-drizzle.md); PostgreSQL 18: [0037](../../docs/decisions/platform/0037-postgresql-18-and-drizzle-1-for-the-hub-database.md).
- Neon: [0008](../../docs/decisions/platform/0008-neon-as-provider.md). Better Auth: [0014](../../docs/decisions/access/0014-better-auth-for-passwords.md).
- Mastra as the Builder's engine: [0027](../../docs/decisions/apps/0027-mastra-builder-engine.md). E2B: [0028](../../docs/decisions/apps/0028-e2b-build-machine.md).
- Workers for Platforms: [0018](../../docs/decisions/apps/0018-apps-on-workers-for-platforms.md). Compose and the Tunnel: [0007](../../docs/decisions/platform/0007-one-server-compose-tunnel.md).
- Prefer the native piece: [code C75](../../docs/guides/code.md).
