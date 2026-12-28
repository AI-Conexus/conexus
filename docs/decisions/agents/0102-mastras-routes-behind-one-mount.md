# 0102. Mastra's routes behind one mount, for the Lab and the conversation

Status: Accepted

## Context

The Lab (#2540) was to put server operations in front of Mastra's routes; [0050] opens those routes to
the conversation. Two designs for one engine.

## Decision

- **Rule.** What Mastra stores or runs, shown as it is, comes from Mastra's route. What Conexus
  computes or decides is an operation in `packages/contracts`.
- **Mount.** `mountMastra(api, { mastra, prefix, open, guard })`, in `modules/agents/mastra/mount.ts`,
  registers a fixed list of routes by `@mastra/fastify`'s public `registerRoute`, inside the server's
  API scope. An unknown route stops the boot.
- **Guard.** Ours: it admits or throws, and its return is the only request context the run sees. The
  Lab admits the operator; the conversation, its owner. `init()` and `server.auth` stay with the
  Studio [0084].
- **Client.** Only `apps/web/src/lib/mastra.ts` imports `@mastra/client-js`; its failures become
  `HubFailure`.
- **Lab.** Its own `Mastra`, schema `mastra_lab`, no retention, in `modules/agents/mastra/lab/`.
- Mastra's routes are never the outside API.

## Criterion

**Question.** Does one mount serve both and keep the server's refusals?

## Result

Run 2026-12-28, server 1.91.0, mock model. No session 401; another person 404; another site 403;
closed route 404; forged context dropped; database out, a Problem. The Lab read 40 questions on
PostgreSQL; the Builder answered over the stream. Not run: real login, tool approval, restart.

## Consequences

One exception, in code C28. `client-js` weighs 214 KB gzip. A changed field fails the web's
typecheck.

## Reopens when

`registerRoute` leaves the public API, most Lab reads are computed, or upgrades break the screens
twice in a quarter.

## State

Founder, 2026-12-28, delegating: "Eu confio em você baseado nos resultados para julgar ser crítico e
escolher baseado nos princípios do conexus e poteto mode o correto". Amends [0050]: the routes live
inside the API scope.

[0050]: 0050-conversation-on-the-agent-controller.md
[0084]: ../apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md
