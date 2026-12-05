# 0085. Old copies and live reads are rebuilt in the new pattern

Status: Accepted

## Context

The Sankhya and Mercado Livre copies, connectors and live layer were built before the one kit [0069]
and the lake [0070].

## Decision

The old copies, connectors and live reads are rebuilt in the new pattern: connection, sign-in, reads
as tools, writes with a card, and the copy to the lake. None is kept because it exists, and no
parallel path remains beside the new one.

## Criterion

None written before.

## Result

None run.

## Consequences

A step that touches one of them replaces it instead of adapting it. The decision gives no word to
delete a company's data.

## Reopens when

The new pattern cannot express what one of those systems needs.

## State

Accepted 2026-12-05. Founder, 2026-11-23: "O ao vivo vai ser refeito também", and "o que a gente
tem atualmente ... do Legacy, de Sunk, Mercado Livre, tem que ser desfeito para entrar o novo jeito";
2026-12-05: "1. A".

[0069]: 0069-connectors-one-source-the-kit.md
[0070]: ../lakehouse/0070-copied-company-data-lives-in-a-lake-on-aws.md
