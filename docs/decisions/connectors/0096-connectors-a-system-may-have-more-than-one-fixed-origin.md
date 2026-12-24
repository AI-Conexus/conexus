# 0096. Connectors: a system may have more than one fixed API origin

Status: Accepted

## Context

[0056](0056-connectors-kit-and-one-executor.md) gives a connector one fixed origin. Google serves a
spreadsheet's file from one address and its cells from another, and card
[#1876](https://github.com/AI-Conexus/conexus/issues/1876) needs both.

## Decision

- A connector declares its `origin` and, by name, any other fixed API origin of the same system
  (`origins`). A request names one in `to`; a name the connector lacks is refused.
- The list stays in the definition, `https` and with no path. A next-page link stays on the origin
  that was asked. No request follows a redirect, and no person types an origin.
- `connector-check` asks for every origin among the addresses the scope card allows.

## Criterion

The kit's tests refuse an undeclared name and a continuation that leaves its origin.

## Result

Met in the kit's tests. No real system was called.

## Consequences

Amends [0056](0056-connectors-kit-and-one-executor.md): one fixed origin becomes a fixed list.

## Reopens when

A system's address is one the company types (TOTVS).

## State

Accepted. Founder, 2026-12-24, asked "Faço o merge da PR 2388, o kit do Google Drive, no head 0589325c, e você aprova a correção do guia de conectores e a decisão 0096, de que um conector pode ter mais de um endereço fixo declarado?": "Sim aprovo".
