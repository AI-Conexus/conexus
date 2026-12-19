# 0092. Connectors: a connector does not know how it is reached

Status: Accepted

## Context

The copy reaches [public endpoints only](../../../knowledge/connectors/connectivity.md). Card [#2277](https://github.com/AI-Conexus/conexus/issues/2277) (M2) opens the database family. [Study](https://github.com/AI-Conexus/conexus-notes/blob/440627e34eee2c0a7c5964143b379dae8fe7b829/cards/2277-conectores-banco-de-dados/2277-1-research-v1.md).

## Decision

- A connector stays independent of the mechanism that reaches its system, so a path can change
  without refactoring a connector. Existing technology comes first; simplicity matches the stage.
- Four classes: direct connection; tunnels (SSH, Cloudflare); enterprise connectivity (VPN);
  hybrid execution (agents).
- **M2:** the direct connection, and Cloudflare Tunnel as the private path, with the bridges on `conexus.fun`
  in the current account.
- **Not decided:** SSH is not built in M2 and was not discarded; a later card may take it up on need.
- **Only on concrete need:** classes three and four; a universal tunnel manager; checkpoints or
  resumable and chunked reads.

## Account and domain

Founder, 2026-12-17: "As pontes podem ficar no `conexus.fun`, na conta Cloudflare atual."
This replaces the separate account approved earlier that day ("in a separate Cloudflare account").
No new domain or account; a dedicated pair is COULD. Credentials keep the least privilege
possible; the management token stays in the backend; each bridge has its own execution token; the
Hub's operations are limited in code to `ponte-*`. Cloudflare grants tunnel permissions per account
and DNS per zone, so that limit is not enforced by Cloudflare. The founder accepted the shared risk
at this stage.

## Criterion

Proved on the test Hub against a synthetic PostgreSQL on a private host:
discovery, copy, a drop and the retry.

## Result

Not yet proved: one of five lab sessions dropped.

## Consequences

No code changes; a new path is one more kind of reach.

## Reopens when

A client's network needs class three or four, or the Cloudflare path fails its proof.

## State

Accepted 2026-12-17. Founder: "O Conexus deve manter os conectores independentes do mecanismo de
conectividade, aproveitar tecnologias existentes e permitir evolução dos caminhos de acesso sem
refatorar os conectores." On #2277: "Caminho privado: B — Cloudflare Tunnel. Aprovado." and
"Utilizar o mecanismo de retry existente, sem criar infraestrutura adicional de checkpoint ou
retomada."
