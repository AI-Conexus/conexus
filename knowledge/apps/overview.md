---
title: Apps and the Builder
sidebar_position: 0
description: What an app is made of, from the code its author writes to the version the Hub publishes, and the coding agent that writes it.
packages:
  - "@conexus/server"
  - "@conexus/app"
  - "@conexus/agents"
code:
  - apps/server/src/hub/apps/
  - packages/app/
  - packages/agents/src/builder/
---

# Apps and the Builder

## How it works

An app is code written against the platform's contract, stored by the Hub as versions and run on
Cloudflare behind the dispatcher. The Builder is the coding agent that writes that code; a person
can write it too, with the same skills. One page each:

- [The app package](app-package.md): what an app's code imports, and what a version carries.
- [App authoring](app-authoring.md): the skills and the starter.
- [The app contract and the dispatcher](app-contract-and-dispatcher.md): what runs an app.
- [The Hub side of an app](hub-apps.md): versions, the Prévia, publishing and who uses it.
- [The Builder](builder.md): the coding agent.

## Where it lives

[`packages/app/`](../../packages/app/) is the SDK,
[`apps/server/src/hub/apps/`](../../apps/server/src/hub/apps/) the Hub side and
[`packages/agents/src/builder/`](../../packages/agents/src/builder/) the Builder. Each page names
the rest of its files.

## What exists today

The pages above describe it; the Builder's page says what it still lacks.

## How to change it

Read the page of the part you change.

## Decisions and rules

- Apps on the platform contract: [0055](../../docs/decisions/apps/0055-apps-on-the-platform-contract.md).
- Mastra's agent as the engine: [0027](../../docs/decisions/apps/0027-mastra-builder-engine.md).
