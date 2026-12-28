# @conexus/agents

The Builder: the coding agent that writes a Projeto's app, built on Mastra (decision [0084](../../docs/decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md)). `src/builder/` holds the controller, modes, tools, memory and workspace; `src/e2b/` the E2B machine per Projeto. How it works: [the Builder](../../docs/explanation/apps/builder.md).

Entry points (`exports`): `.` (`createBuilder`, `BUILDER_ID`, `e2bMachines`), `./e2b` (names) and `./testing`. The host (`apps/server/src/modules/agents/mastra/`) registers the returned agent and controller in its one `new Mastra`, calls `controller.init()` and `stop()`.

Test: `pnpm run check:local packages/agents/src/<file>.test.ts`; the files run serially.

Never: rebuild what Mastra's `createCodingAgent` and `AgentController` already do ([0027](../../docs/decisions/apps/0027-mastra-builder-engine.md)); import Mastra's `ee` code (`no-mastra-ee`) or start the Mastra Studio in production.
