# 0093. Connectors: a database is a second family of source

Status: Accepted

## Context

[0071](0071-connectors-kit-live-copies-singer.md) reopens when a client asks for a database source.
Card [#2277](https://github.com/AI-Conexus/conexus/issues/2277) (M2) links a company's PostgreSQL and
takes the chosen tables to the lake. How it is reached is
[0092](0092-connectors-do-not-know-how-they-are-reached.md).

## Decision

- **A declaration of its own.** A `DatabaseSource` lives in `DATABASES`, beside the kit's
  `CONNECTORS`: it has no operation, write, HTTP login or origin, so the tools, grants and live
  reads of the kit never see it. What serves every connection (seal, list, link) reads both.
- **Our tap.** A thin subclass of the Singer SDK's `SQLTap`. The ready PostgreSQL taps are licensed
  so that they cannot be offered as a hosted service, or are archived.
- **Whole reads.** Every table is read whole on each round, with the version in milliseconds, so a
  deleted row leaves. Reading by what changed waits for a real table that asks.
- **Table ids.** `<schema>__<table>` when both names are plain and fit; otherwise the table is listed
  and cannot be marked.
- **The reach is the connection's.** `connectors.database_reach` holds it, with one writer, fixed
  once linked. Through Cloudflare: one bridge per connection, named from its id, made with the link
  and removed with the connection or its company. A failed link removes what it made.
- **TLS.** Required through the internet; preferred through the bridge, where Cloudflare encrypts up
  to the company's machine.
- **Retry.** `COPY_SOURCE_BRIDGE_OFFLINE` and `COPY_SOURCE_CONNECTION_DROPPED` use the existing
  retry. No checkpoint or resumable read.
- **No stored command.** The bridge's command is read from Cloudflare each time it is shown.

## Criterion

The one of 0092, on the test Hub against a synthetic PostgreSQL.

## Result

Not yet proved on the test Hub.

## Consequences

Amends [0071](0071-connectors-kit-live-copies-singer.md): a copy of a database runs our tap, not the
kit's adapter.

## Reopens when

A second database asks for what the declaration cannot say, or a real table is too large to read
whole.

## State

Accepted. Founder, 2026-12-16: "6: A. PostgreSQL", "7: C. Túnel ou agente dentro da empresa".
2026-12-17, on #2277: "Caminho privado: B — Cloudflare Tunnel. Aprovado.", "Utilizar o mecanismo de
retry existente, sem criar infraestrutura adicional de checkpoint ou retomada.", "A prova no Hub real
permanece concentrada no Cloudflare Tunnel" and "As pontes podem ficar no `conexus.fun`, na conta
Cloudflare atual."
