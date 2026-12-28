---
title: The Builder
description: The coding agent that writes a Projeto's app, built on Mastra's createCodingAgent and AgentController, with plan and build modes, one E2B machine per Projeto and a test link on Cloudflare.
packages:
  - "@conexus/agents"
  - "@conexus/server"
  - "@conexus/app-authoring"
code:
  - packages/agents/src/builder/
  - packages/agents/src/e2b/
  - packages/app-authoring/skills/
  - packages/app-authoring/starter/
  - apps/server/src/conversations-of.ts
  - apps/server/src/modules/agents/mastra/
  - apps/server/src/infra/cloudflare/publish-test-app.ts
  - apps/server/src/infra/config/studio.ts
  - apps/app-test-dispatcher/
---

# The Builder

The [Builder](../../glossary.md#agents) is the coding agent that turns what a person describes into a small working web [app](../../glossary.md#apps).
It is a Mastra agent made by `createCodingAgent`, run by an `AgentController` (`@mastra/core`
1.91.0), and it lives in [`packages/agents/src/builder`](../../../packages/agents/src/builder/).
It runs inside the server program; the files it writes and the commands it runs live on one E2B
machine per [Projeto](../../glossary.md#apps).

Conexus configures Mastra's agent and does not rebuild it
([0027](../../decisions/apps/0027-mastra-builder-engine.md)). So most behaviour on this page is
Mastra's: Conexus picks the modes, the tools, the machine, the models and how a build leaves the
machine.

:::warning
Today only the Mastra Studio opens the Builder, on a developer's machine, for one configured
[company](../../glossary.md#people-and-access). No [Hub](../../glossary.md#the-product) screen or Hub route talks to it yet ([`main.ts`](../../../apps/server/src/main.ts),
`studioLabelOf`).
:::

## How it works

[`createBuilder`](../../../packages/agents/src/builder/controller.ts) makes the agent and its
controller and returns both, with a `stop` for shutdown:

```ts title="packages/agents/src/builder/controller.ts"
const controller = new AgentController({
  id: BUILDER_ID,
  agent,
  modes: createBuilderModes({ plansDir: deps.plansDir ?? DEFAULT_PLANS_DIR }),
  defaultModeId: BUILD_MODE_ID,
  memory,
  workspace,
  initialState: { yolo: true },
  disableBuiltinTools: [...CONTROLLER_BUILTIN_TOOL_IDS],
})
```

The package never reaches the Hub by itself. The host hands it everything as `BuilderDeps`, in
`subjectsOf` ([`main.ts`](../../../apps/server/src/main.ts)):

| Dependency | What the Hub gives |
| --- | --- |
| `machine` | `e2bMachines`, from the E2B key, the template name and `conexus-<installationId>` |
| `models` | `hubModels`, which picks a model through the company's and the person's model accounts |
| `sendTestApp` | `testAppSender`, which uploads a build to Cloudflare |
| `testAppLabelOf` | The address of the app's Projeto, only when the Studio is on |

[`conversations-of.ts`](../../../apps/server/src/conversations-of.ts) registers the agent and the
controller in the Hub's one `Mastra`. At start, `prepare` creates Mastra's tables and calls
`controller.init()`; at shutdown, `close` calls the Builder's `stop` before `mastra.shutdown()`.

## One turn

```mermaid
sequenceDiagram
  accTitle: One Builder turn
  accDescr: The person writes in the Studio, the controller runs the agent in its mode, the agent works on the Projeto's E2B machine and publish uploads the build to Cloudflare.
  participant P as Person (Studio)
  participant C as AgentController
  participant A as Builder agent
  participant M as Model
  participant S as E2B machine
  participant H as Hub (testAppSender)
  P->>C: message on a thread
  C->>A: run in the session's mode (build or plan)
  A->>M: stream, model picked by hubModels
  M-->>A: tool calls
  A->>S: read, write, run commands in /home/user/app
  A->>S: publish: npm run build, read dist/
  A->>H: send dist/ files
  H-->>A: https://<label>--teste.<appsDomain>/
  A-->>P: reply with the test link
```

The hops inside the controller (sessions, threads, events to the Studio) are Mastra's own code.

## Plan and build

A conversation runs in one of two modes, both in
[`modes/`](../../../packages/agents/src/builder/modes/). Build is the default.

| Mode | What it may do | Ends with |
| --- | --- | --- |
| `build` | Every tool: read, write, run commands, publish. Its instructions only say so; how to build an approved plan is the `conexus-app-build` [skill](../../glossary.md#agents) | A test link |
| `plan` | Read, search, ask, write and edit files. No commands, no delete, no `publish`. Its instructions limit writing to Markdown plans in `.conexus/plans` | `submit_plan` |

Plan mode is a whitelist of tool names; the plan folder is an instruction, not a check. The list is `PLAN_MODE_AVAILABLE_TOOLS` in
[`plan.ts`](../../../packages/agents/src/builder/modes/plan.ts). Its `transitionsTo: 'build'` tells
Mastra to switch to build when the person approves the plan. No Conexus code switches modes.

## Tools

The agent's tools come from four places:

- **Mastra's tools, owned by the Builder** ([`tools/index.ts`](../../../packages/agents/src/builder/tools/index.ts)):
  `ask_user`, `submit_plan`, `task_write`, `task_update`, `task_complete`, `task_check`,
  `web_search` and `web_fetch`. The controller's built-in copies of the first six are turned off
  with `disableBuiltinTools`, so the agent has one of each.
- **The workspace** ([`workspace.ts`](../../../packages/agents/src/builder/workspace.ts)): Mastra's
  file and command tools on the Projeto's machine.
- **The skills** ([`controller.ts`](../../../packages/agents/src/builder/controller.ts), `skills`):
  the three skills of [`@conexus/app-authoring`](app-authoring.md),
  `conexus-app-plan`, `conexus-app-screens` and `conexus-app-build`. Mastra reads them from the
  server's disk, not from the machine, and adds `skill`, `skill_read` and `skill_search`.
- **`publish`**, the one tool Conexus writes (next section).

A host may add tools through `deps.tools`; a name that clashes with one of the Builder's throws.
The Hub adds none today.

## No approval prompts

`initialState: { yolo: true }` starts every session in yolo, so Mastra runs each tool call without
asking the person first ([0053](../../decisions/apps/0053-builder-tools-run-without-asking.md)). The
only pauses are the two tools that suspend a run by design: `ask_user`, which waits for an answer,
and `submit_plan`, which waits for approval or feedback.

## The machine

Each Projeto gets one E2B sandbox, made in
[`e2b/machines.ts`](../../../packages/agents/src/e2b/machines.ts):

```ts title="packages/agents/src/e2b/machines.ts"
const sandbox = new E2BSandbox({
  id: `${deps.sandboxPrefix}-app-${appId}`,
  template: deps.template,
  apiKey: deps.apiKey,
  timeout: MACHINE_LIFETIME_MS,
})
```

- [`AppSandboxes`](../../../packages/agents/src/builder/sandboxes.ts) creates the machine on the
  first request for an app and reuses it after. It does not start it: Mastra starts it on the
  first tool call.
- A request without an app id fails. Two Projetos never share a machine.
- Each machine gets a 30-minute E2B timeout, counted from when it is created or reconnected.
  `@mastra/e2b` sets E2B's `onTimeout: 'pause'` by default, so E2B pauses the machine when the
  timeout ends. The Builder's `stop` pauses every machine it made, because `Mastra.shutdown()`
  does not know them.
- The template is `conexus-builder:<commit>`.
  [`builder-template.ts`](../../../packages/agents/src/e2b/builder-template.ts) says what the
  machine carries: Node 24, the `agent-browser` CLI and, in `/home/user/app`, the Conexus starter
  with its packages installed.
  [`build-template.ts`](../../../packages/agents/src/e2b/build-template.ts) builds it and tags it
  with the commit.

## The test link

`publish` turns the machine's work into a link the person can open, in
[`tools/publish.ts`](../../../packages/agents/src/builder/tools/publish.ts):

1. It asks the host for the Projeto's address label. Without one it fails with "This app is no live
   Projeto with an address, so it has no test link."
2. It runs `npm run build` in `/home/user/app`, with a five-minute limit. A failed build throws
   the last 4,000 characters of its output, so the model sees the error and can fix it.
3. It reads every file under `dist/`.
4. The Hub's [`testAppSender`](../../../apps/server/src/infra/cloudflare/publish-test-app.ts) uploads them as
   the Worker `teste-<label>` in the apps' namespace, served from its static assets.
5. The tool returns `https://<label>--teste.<appsDomain>/`.

The Cloudflare credential stays on the Hub; the machine never sees it. The link opens through the
test door, [`apps/app-test-dispatcher`](../../../apps/app-test-dispatcher/), with no sign-in. This is a test link, not
a publication: publishing a Projeto's app goes through the Hub's requests.

## Models and memory

The agent's model is chosen per conversation
([`model.ts`](../../../packages/agents/src/builder/model.ts)). A new session gets the host's default
through `defaultFor`; each call resolves the session's `modelId` with `resolve`. In the Hub both
come from [`modules/agents/mastra/models.ts`](../../../apps/server/src/modules/agents/mastra/models.ts), which tries the company's
and the person's model accounts in order.

Memory is Mastra's observational memory, per thread
([`memory.ts`](../../../packages/agents/src/builder/memory.ts)). The company chooses its observer and reflector
models: the conversation's model, the cheap model of the same provider, or a named one.

Threads, memory and traces live in Mastra's own Postgres schema, through a login of its own
([`modules/agents/mastra/storage.ts`](../../../apps/server/src/modules/agents/mastra/storage.ts)). The Hub keeps only its own
conversation row, and deleting a conversation clears Mastra's session, thread and memory through
[`conversation-threads.ts`](../../../apps/server/src/modules/agents/mastra/conversation-threads.ts).

## The Studio

`mountStudio` ([`modules/agents/mastra/studio.ts`](../../../apps/server/src/modules/agents/mastra/studio.ts)) serves Mastra's
routes from the Hub only when `HUB_STUDIO=1`, `HUB_STUDIO_COMPANY` names a company and the public
origin is local ([`config-studio.ts`](../../../apps/server/src/infra/config/studio.ts)). It signs in
with the Hub's own Better Auth, with sign-up off, and maps each user to
`company:<company>:person:<id>`. The Hub refuses to start when `MASTRA_DEV` is on, because that
flag lets unauthenticated requests through.

## Where it lives

| Piece | File |
| --- | --- |
| Agent, controller, `stop` | [`builder/controller.ts`](../../../packages/agents/src/builder/controller.ts) |
| Modes | [`builder/modes/`](../../../packages/agents/src/builder/modes/) |
| Tools and `publish` | [`builder/tools/`](../../../packages/agents/src/builder/tools/) |
| Machines | [`builder/sandboxes.ts`](../../../packages/agents/src/builder/sandboxes.ts), [`e2b/`](../../../packages/agents/src/e2b/) |
| The Hub's `Mastra`, models, storage, Studio | [`apps/server/src/modules/agents/mastra/`](../../../apps/server/src/modules/agents/mastra/) |
| Upload of the test app | [`infra/cloudflare/publish-test-app.ts`](../../../apps/server/src/infra/cloudflare/publish-test-app.ts) |

## What exists today

The Builder writes, runs and tests an app on its machine and sends a test link, driven from the
Studio. It has no Git history of its own, no Hub screen, and no approval step for tools.

## How to change it

A new mode goes in `modes/` and `createBuilderModes`. A new tool goes in `tools/` and
`builderTools`; a tool the plan mode may use also enters `PLAN_MODE_AVAILABLE_TOOLS`. A new
machine dependency changes [`builder-template.ts`](../../../packages/agents/src/e2b/builder-template.ts)
and needs a new template, built by [`build-template.ts`](../../../packages/agents/src/e2b/build-template.ts).

A skill or the starter changes in `packages/app-authoring/`
([app authoring](app-authoring.md)), and a starter change needs a new
template too ([the Builder's template](../../how-to/builder-template.md)).

## Decisions and rules

- Mastra's agent as the engine: [0027](../../decisions/apps/0027-mastra-builder-engine.md).
- Conversations on the controller: [0050](../../decisions/agents/0050-conversation-on-the-agent-controller.md).
- Tools run without asking: [0053](../../decisions/apps/0053-builder-tools-run-without-asking.md).
- Model accounts: [0049](../../decisions/agents/0049-model-accounts-keys-sign-ins-queues.md).
- The machine: [0051](../../decisions/apps/0051-builder-machine-git-and-copy-in-r2.md).
- The Builder's folder and the Studio for development: [0084](../../decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md).
