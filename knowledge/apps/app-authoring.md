---
title: App authoring
description: The skills and the starter an agent or a person writes an app with, and how the Builder and Claude Code take them.
sidebar_position: 2
packages:
  - "@conexus/app-authoring"
code:
  - packages/app-authoring/
---

# App authoring

`packages/app-authoring` (`@conexus/app-authoring`) is what an agent, or a person, writes an [app](../../docs/glossary.md#apps)
with. The package's only [door](../../docs/glossary.md#code) is its `"."` export, which gives the folders an agent reads from disk
(`packages/app-authoring/src/index.ts`). The SDK the app's code imports is another package
([the app package](app-package.md)).

## How it works

### The skills

`packages/app-authoring/skills/`, `skillsDir` in the door, holds three Agent [Skills](../../docs/glossary.md#agents):

- `conexus-app-plan` plans a new app or a change and gets it approved before any code.
- `conexus-app-build` builds in small steps, each proved by `npm run check` and by using the app in a
  browser (`references/browser.md` covers `agent-browser`), then publishes when the host can.
- `conexus-app-screens` is how screens look and are built, with complete example files in
  `references/`.

They name actions, such as "ask the person" or "publish", never one host's tools: the [Builder](../../docs/glossary.md#agents) names
its own in its instructions, and Claude Code uses its own. An app saves nothing today, so the skills
say to keep sample data in a typed module the screens read through TanStack Query. There is no skill
for the app's server until the Builder publishes a Worker.

A test type-checks every `.ts` and `.tsx` reference against a copy of the starter, each at the path
its first line names, builds the example system, and checks each skill with Mastra's
`validateSkillContent` (`packages/app-authoring/src/skills.test.ts`), so an example that drifts from
the starter fails CI.

The Builder takes the folder as the agent's own skills (`createCodingAgent({ skills: [skillsDir] })`
in `packages/agents/src/builder/controller.ts`), which Mastra reads from the server's disk and lists
to the model. The machine's workspace carries no skill, so every app's Builder sees the same three.
The production image therefore holds `packages/app-authoring`.

The folder is also a Claude Code plugin (`.claude-plugin/plugin.json`); how to use it is in
[the how-to](../../docs/how-to/app-authoring-in-claude-code.md).

### The starter

`packages/app-authoring/starter/`, `starterDir` in the door, is a plain Vite project: React 19,
TanStack Router and Query, Tailwind, a shadcn-style kit on Base UI under `src/components/ui/`,
Recharts and TanStack Table. It has its own `package.json` and lockfile, outside the workspaces, and
one route, an empty state that says "Este app ainda está vazio". It has no `shared/`, no `server/`
and no generated client. Its recipes are `npm run dev`, `npm run build` and `npm run check`, which
type-checks and builds. The Builder's `publish` runs `npm run build` and uploads `dist/`. The
Builder's machine template copies the starter to `/home/user/app` and runs `npm ci` there
(`packages/agents/src/e2b/builder-template.ts`).

Two details exist for the content security policy: `main.tsx` tells Base UI not to write style
elements, and `vite.config.ts` sets `assetsInlineLimit: 0` because the policy allows no `data:`
address. Chart colors are set on the container's `style`, in `components/ui/chart.tsx`.

## Where it lives

| Piece | File |
| --- | --- |
| The door (`skillsDir`, `starterDir`) | [`packages/app-authoring/src/index.ts`](../../packages/app-authoring/src/index.ts) |
| The skills | [`packages/app-authoring/skills/`](../../packages/app-authoring/skills/) |
| The starter | [`packages/app-authoring/starter/`](../../packages/app-authoring/starter/) |
| The skills' test | [`packages/app-authoring/src/skills.test.ts`](../../packages/app-authoring/src/skills.test.ts) |

## What exists today

Three skills and one starter with one empty route. The starter has no server side and no generated
client.

## How to change it

A skill changes in `skills/`, and its example files must type-check against the starter. A starter
change needs a new Builder machine template ([the Builder's template](../../docs/how-to/builder-template.md)).

## Decisions and rules

- The Builder's folder: [0084](../../docs/decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md).
- Apps on the platform contract: [0055](../../docs/decisions/apps/0055-apps-on-the-platform-contract.md).
