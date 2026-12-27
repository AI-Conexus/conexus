# 0090. The lake's layers are Bronze, Silver and Gold

Status: Accepted

## Context

The screens said Copiado, Tratado and Negócio and the SQL said `current`, `tratado` and `negocio`:
names of our own for the medallion architecture. Databricks keeps each layer in a schema of its
name ([medallion][databricks]); Nekt recommends `bronze`, `silver` and `gold` so people and agents
read a table's stage from its path ([layers][nekt]).

## Decision

| Layer | On screen in Portuguese | In SQL and AWS |
| --- | --- | --- |
| Bronze | Bronze | `bronze` |
| Silver | Prata | `silver` |
| Gold | Ouro | `gold` |

- `raw`, where a copy lands before `bronze` takes it, keeps its name. It is part of the Bronze and
  nobody reads it.
- Documents in English say Bronze, Silver and Gold; Portuguese text says Bronze, Prata and Ouro.
- The path stays in English in every company: it is one name for the platform, not a locale's.
- The server's one list is [`lake-areas.ts`](../../../apps/server/src/infra/aws/lake-areas.ts).

## Criterion

No screen names a layer Copiado, Tratado or Negócio, and a query reads `bronze.<table>`.

## Result

The rename is on `main` (pull requests 2043 and 2108).

**Not proved.** The use script of card 1983 on the test installation.

## Consequences

A lake of the earlier recipe is deleted and created again. The Dados page keeps its old address
values (`?layer=treated`, `business`), so links already sent still open.

## Reopens when

A company needs a layer the three do not hold.

## State

Accepted 2026-12-10, on card 1983. Founder, 2026-12-09: "Tira nossos nomes e colocar Bronze,
Silver and Gold medalion architecture", then "2. Sim"; 2026-12-10: "Bronze, Prata e Ouro em
portugues" and "A = a; P = aprovo".

[databricks]: https://docs.databricks.com/aws/en/lakehouse/medallion
[nekt]: https://docs.nekt.com/catalog/layers
