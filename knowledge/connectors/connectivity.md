---
title: How a copy reaches a source
description: What the copy and the Hub's live reads can reach, and the one private path built, a database's Cloudflare bridge.
packages:
  - "@conexus/server"
  - "@conexus/infra-aws"
  - "@conexus/connector-sdk"
code:
  - infra/aws/lib/copy.ts
  - apps/server/src/infra/aws/aws-copy.ts
  - apps/server/src/modules/connectors/send.ts
  - apps/server/src/infra/cloudflare/cloudflare-bridges.ts
  - packages/connector-sdk/src/definition.ts
---

# How a copy reaches a source

## How it works

A [connector](../../docs/glossary.md#connecting-systems) says what to read from a system, and it declares its
`https` origins. Two things reach them. A live call leaves the Hub's server
(`sendRead` in `apps/server/src/modules/connectors/send.ts`, over `fetch`). A [copy](../../docs/glossary.md#data)
runs as one Fargate task per round ([0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md))
and reaches the system from AWS over the internet.

## Where it lives

- `infra/aws/lib/copy.ts`, `copyNetwork`: public subnets only, no NAT gateway, and a security
  group that lets traffic out only on ports 443 and 5432.
- `apps/server/src/infra/aws/aws-copy.ts`, `runTaskInput`: each round's task gets a public address
  (`assignPublicIp: 'ENABLED'`) that is not the same from one round to the next.
- `packages/connector-sdk/src/definition.ts`, `Connector.origin` and `origins`: the `https` origins
  of the system's API, the same for every company.

## What exists today

A live call reaches **public endpoints only**. A [database source](../../docs/how-to/database-source.md)'s
copy has two reaches, chosen when it is linked: the internet (a public IPv4 address, port 5432) or a
Cloudflare bridge into the company's network, on `conexus.fun` in the current account
([0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md), "Account and domain").

- `apps/server/src/infra/cloudflare/cloudflare-bridges.ts`: makes and removes a bridge.
- `apps/server/src/modules/connectors/database-connectivity.ts`: what the Hub keeps of each connection's reach.
- `apps/extraction/src/conexus_extraction/copy/reach.py`: how the task opens the path.

Enterprise VPNs, SSH and agents inside the company are not built.

## How to change it

A new path is one more kind of reach; a connector does not learn it. A system that needs a path not
built here stops and asks.

## Decisions and rules

[0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md) holds the
guideline and the scope. [0093](../../docs/decisions/connectors/0093-a-database-is-a-source-of-its-own.md) holds the
database family. [0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)
says how a credential reaches the task.
