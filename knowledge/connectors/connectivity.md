---
title: How a copy reaches a source
description: What the copy network and the Hub's live reads can reach today, which is public endpoints only, and where the plan for private paths is written.
packages:
  - "@conexus/server"
  - "@conexus/infra-aws"
  - "@conexus/connector-sdk"
code:
  - infra/aws/lib/copy.ts
  - apps/server/src/platform/aws-copy.ts
  - apps/server/src/hub/connectors/send.ts
  - packages/connector-sdk/src/definition.ts
---

# How a copy reaches a source

## How it works

A [connector](../../docs/glossary.md#connector) says what to read from a system, and it knows one
`https` origin. Two things reach that origin. A live call leaves the Hub's server
(`sendRead` in `apps/server/src/hub/connectors/send.ts`, over `fetch`). A [copy](../../docs/glossary.md#copy)
runs as one Fargate task per round ([0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md))
and reaches the system from AWS over the internet.

## Where it lives

- `infra/aws/lib/copy.ts`, `copyNetwork`: public subnets only, no NAT gateway, and a security
  group that lets traffic out only on ports 443 and 5432.
- `apps/server/src/platform/aws-copy.ts`, `runTaskInput`: each round's task gets a public address
  (`assignPublicIp: 'ENABLED'`) that is not the same from one round to the next.
- `packages/connector-sdk/src/definition.ts`, `Connector.origin`: one `https` origin, the same for
  every company.

## What exists today

The copy and the live calls reach **public endpoints only**. An address inside a company's network
(a `10.x` database, a system only the company's VPN sees) has no route from the task or from the
Hub. A company cannot allow-list the copy by address, because the address changes every round.

No private path is built. The plan is card
[#2277](https://github.com/AI-Conexus/conexus/issues/2277) in milestone
[M2](https://github.com/AI-Conexus/conexus/milestone/6); its classes of path, its scope and its
limits are in decision [0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md) and in
[the study](https://github.com/AI-Conexus/conexus-notes/blob/440627e34eee2c0a7c5964143b379dae8fe7b829/cards/2277-conectores-banco-de-dados/2277-1-research-v1.md).

The planned bridges (`ponte-*`) will sit on `conexus.fun`, in the current Cloudflare account, not
in a separate one (founder, 2026-12-17). Cloudflare grants tunnel permissions per account and DNS
per zone, so the `ponte-*` limit is in the Hub's code and Cloudflare does not enforce it; the
founder accepted that risk for now. A dedicated domain and account are optional later.

## How to change it

A task that needs a database or a private source stops and asks, as the
[sources reference](../../.agents/skills/conexus-connector/references/sources.md) says. When the card's
code lands, this page changes in the pull request that brings it.

## Decisions and rules

[0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md) holds the
guideline and the scope. [0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md)
reopens when a client asks for a database source. [0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)
says how a credential reaches the task.
