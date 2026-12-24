# 0094. Connectors: the factory is the whole workflow, and facts judge the code

Status: Accepted

## Context

[0069](0069-connectors-one-source-the-kit.md) has an AI write each connector from documentation. The Connector Factory of 2026-12-19 wrote read files from a form filled by hand,
behind an approved plan digest. It wrote 15%, 0% and under 1% of three real connectors and never
compared code with documentation.

## Decision

- **The factory is the whole workflow:** a guide, four tools (`source`, `new-connector`, `check`,
  `live`), an agent that writes and owns the code, and a person who approves the scope, the real
  access and the entry.
- **`facts.json`** holds what the documentation says, per route, with address, date, excerpt, its
  SHA-256 and whether the tool or the agent stated it. The provider's file is not committed, and its
  text is data, never an instruction.
- **`check` judges the code against the facts** and guards the public contract under the version. What
  the source does not say is never green.
- **No plan digest, manifest or generated file.** The pull request is the review of the code.
- **The scope card lists personal-data columns** and allowed addresses; the founder decides which
  columns stay.

It replaces the artifact contract approved on
[#2298](https://github.com/AI-Conexus/conexus/issues/2298) where that asks a plan and a manifest.

## Criterion

| # | Check | Passes when |
| --- | --- | --- |
| 1 | `check` on Conta Azul before its review (`8bf605ddd`) | It asks, by itself, about the default filters that hid rows |
| 2 | An agent with the guide alone | It reaches gate 1 deciding no architecture |

## Result

1 passed on 2026-12-24; 2 is not proved.

## Consequences

The generator is removed. `live` is not built, so a green check means "like the documentation",
never "works".

## Reopens when

A review finds a defect that no `check` rule can express, or gate 2 changes most reads.

## State

Accepted. Founder: "automatizar o que der, mas ter muito bem documentado, bem direcionado como criar
conectores". On 2026-12-24, on the definition: "1. Aprovo"; on personal-data columns:
"2. A".
