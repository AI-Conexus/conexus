# 0092. Connectors: a connector does not know how it is reached

Status: Accepted (the guideline and the scope split); Proposed (which private tunnel ships first)

## Context

The copy reaches public endpoints only ([connectivity](../../../knowledge/connectors/connectivity.md)).
Card [#2277](https://github.com/AI-Conexus/conexus/issues/2277), in M2, opens the database family, and
companies keep systems in private networks. Nekt, Airbyte and Databricks were compared
([references](../../../knowledge/connectors/connectivity-references.md)).

## Decision

- A connector stays independent of the mechanism that reaches its system. A path of access can
  change or grow without refactoring a connector.
- Use technology that already exists. Simplicity is proportional to the stage.
- Four classes: direct connection; tunnels and private transports (SSH, Cloudflare); enterprise
  connectivity (VPN, VPC peering, PrivateLink, Direct Connect); hybrid execution (a local data
  plane, agents).
- **M2:** the direct connection and one private tunnel kind. **Future:** the other tunnel kind, a
  fixed egress address, key-ordered chunked reads. **Not built without a concrete need:** classes
  three and four.
- Nothing is built because of this study, and no earlier M2 decision is reopened.

## Open

Whether SSH or Cloudflare ships first is not decided. It stays with the founder.

## Reopens when

A client's network needs class three or four, or the first tunnel kind fails its proof.

## State

Accepted 2026-12-17. Founder: "O Conexus deve manter os conectores independentes do mecanismo de
conectividade, aproveitar tecnologias existentes e permitir evolução dos caminhos de acesso sem
refatorar os conectores." Earlier the same day: "simplicidade proporcional ao estágio do Conexus".
