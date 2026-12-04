# 0084. The Builder is a server folder, and the Studio is for development only

Status: Accepted

## Context

[0050] put the conversation on one `AgentController` and described "Mastra's routes" as a fixed
list of paths in the Hub. The code that served it was deleted with the old harness. Card `u6-construcao`
brings the Builder in as the server folder `apps/server/src/mastra/agents/builder/`.

## Decision

- **Folder** (amended 2026-11-30): `packages/agents/src/builder/` [0003].
- **The contract.** `createBuilder({ machine, models, tools?, plansDir? })` returns
  `{ agent, controller, stop }`. The host registers `agent` and `controller` in its one
  `new Mastra`, calls `controller.init()` once (idempotent) and `stop()`
  at shutdown, which pauses the machines `Mastra.shutdown()` does not know.
- **Three model functions.** `models` is `{ defaultFor, resolve, memoryFor }`: the model a new
  conversation starts on, the accounts that serve a model (one entry each, tried in order), and the
  observer and reflector of the owner's memory.
- **Mastra's routes.** The Hub does not list them. In a local Hub, `HUB_STUDIO=1` mounts
  `@mastra/fastify` in a scope beside the Hub's, behind Mastra's `server.auth` with the Hub's own
  Better Auth (sign-up off), so the Hub's cookie is the Studio's. Every thread belongs to the person of
  the session in `HUB_STUDIO_COMPANY`, whatever `resourceId` the client sends. `@fastify/cors` allows
  `http://localhost:3000`, with credentials, only in that scope.
- **Never production.** The Studio starts only when `HUB_PUBLIC_ORIGIN` is `http://localhost:<port>`
  (the one plain-http origin `PublicOrigin` accepts); production stays https and never sets the
  variable. The Hub refuses `MASTRA_DEV` always: with it Mastra lets a request with no auth through.
- **Studio process.** `pnpm run studio` runs `mastra studio` at `localhost:3000` against the Hub's port.
- **Left open.** Mastra's routes let the client choose a `resourceId`; the Hub has not proved the
  isolation between companies of those routes, which is why the Studio names one company.

## Criterion

**Question.** Does the Studio stay out of production and behind the Hub's login?

Checks: 401 without the cookie on every route of the scope (but two RFC 9728 metadata routes); no
Mastra route without `HUB_STUDIO`; `HUB_STUDIO` and `MASTRA_DEV` refused off a local origin; sign-up refused.

## Result

None yet.
