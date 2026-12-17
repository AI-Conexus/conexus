---
title: How a copy reaches a source
description: The four classes of path from the copy to a company's system, what reaches only public endpoints today, what the M2 card plans, and what waits for a concrete need.
packages:
  - "@conexus/server"
  - "@conexus/infra-aws"
  - "@conexus/connector-sdk"
code:
  - infra/aws/lib/copy.ts
  - apps/server/src/platform/aws-copy.ts
  - packages/connector-sdk/src/definition.ts
---

# How a copy reaches a source

A [connector](../../docs/glossary.md#connector) says what to read from a system. This page is about
the other half: the network path from the copy task to that system. Nothing here is built for a
private network yet; each statement says whether it is built (today) or planned
([#2277](https://github.com/AI-Conexus/conexus/issues/2277), milestone
[M2](https://github.com/AI-Conexus/conexus/milestone/6)). The references behind the classes are in
[the connectivity references](connectivity-references.md).

## How it works

The guideline the founder approved on 2026-12-17: connectors stay independent of the reach
mechanism, use technology that already exists, and let the paths of access change without
refactoring a connector ([0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md)).
A connector or a database declaration names the system and what to read; how the network gets
there is the connection's concern. A new path is then one more kind of reach, and no connector
changes.

There are four classes of path, from the simplest. Each is judged by what the company's IT must
do and whether the company opens an inbound port.

| Class | What it is | What the company's IT does | Inbound port | Place |
| --- | --- | --- | --- | --- |
| **1. Direct connection** | The copy connects to a public address over TLS with a read-only user | Creates the read-only user; allows the copy's source address if it filters by address | The source is already exposed | M2 |
| **2a. Cloudflare Tunnel** (outbound bridge) | A connector inside the company's network dials out to Cloudflare; the copy reaches a local address through it | Runs one machine or container with one command and a token; allows outbound port 7844 | None | M2, if chosen first |
| **2b. SSH tunnel** (bastion) | The copy opens an SSH forward through a host the company exposes | Runs a Linux host with SSH on port 22, a user only for Conexus, one pasted public key | Yes, port 22; our address changes each round, so it is open to the internet | M2, if chosen first |
| **3. Enterprise connectivity** | VPN site-to-site, VPC peering, PrivateLink, Direct Connect | A paired IPsec gateway or a circuit, routes, non-overlapping addresses | Varies | Only on concrete need |
| **4. Hybrid execution** | The executor, a local data plane or an agent, runs inside the company's network; only control and metadata leave | Hosts, updates and supervises the executor | None | Only on concrete need |

Which of 2a and 2b ships first in M2 is **open with the founder**. This page does not decide it.

## Scope

**In M2 (the card #2277):** the direct connection with a read-only user, and one private tunnel
kind, the one the founder picks.

**Future evolution, each with its own trigger:** the other tunnel kind; a fixed egress address, for
a company that allow-lists a public source; reading a table in key-ordered chunks that a dropped
connection resumes, for long first copies.

**Not built without a concrete need:** enterprise connectivity (class 3); a local data plane or
an agent (class 4), and with it a second executor, credentials of the lake's account on the
company's machine and an update channel; mesh and overlay networks, and the cloud providers'
hybrid session agents.

## Where it lives

- `infra/aws/lib/copy.ts`, `copyNetwork`: the copy's network has public subnets only, no NAT
  gateway, and its security group lets traffic out only on ports 443 and 5432.
- `apps/server/src/platform/aws-copy.ts`, `runTaskInput`: each round's task gets a public address
  (`assignPublicIp: 'ENABLED'`) that changes with the round.
- `packages/connector-sdk/src/definition.ts`, `Connector.origin`: a connector knows one `https`
  origin, the same for every company.

## What exists today

The copy reaches **public endpoints only**. An address inside a company's network (a `10.x`
database, an ERP only the VPN sees) has no route from the task or from the Hub. The company
cannot allow-list the copy, because its address changes every round. The private paths are
planned in #2277 and are not in `main`.

Limits that carry into any plan, from the tests of 2026-12-16 and the vendors' pages:

- **A long Cloudflare Tunnel session can drop.** One of five long sessions dropped after 10.8
  minutes; four held for 45 to 70 minutes. Cloudflare says a release may restart servers and end
  WebSockets. Restarting the company's connector also ends a running read after 30 seconds.
- **The bridge needs outbound port 7844** (UDP or TCP) from the company, a firewall ask that
  "only 443" would not predict.
- **A Cloudflare account holds at most 50 service tokens**, which bounds the bridges of one
  account.
- **An SSH bastion needs port 22 open with no fixed source address**, because the copy's address
  changes each round.
- A dropped connection leaves the database session `idle in transaction` on the company's server
  until the server's own timeout; the tap would set `idle_in_transaction_session_timeout`.

## How to change it

Do not build a path here without a card on the board. The [connector skill](../../.agents/skills/conexus-connector/SKILL.md)
stops a task that needs a database or a private source and asks. A new path is one more kind of
reach beside the others, with its own test of the sentence a refusal shows; the connector
definitions stay untouched.

## Decisions and rules

[0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md) keeps
connectors independent of the reach and records the scope. [0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md)
reopens when a client asks for a database source, which is the card. [0076](../../docs/decisions/lakehouse/0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md)
says how a copy runs, and [0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)
how its credential arrives.
