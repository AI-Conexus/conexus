# 0056. Connectors: a kit of definitions and one executor in the Hub

Status: Accepted

## Context

A company links its own system, the Sankhya first, and reads it without anyone seeing the
credential. [0031] named a raw `connectors.fetch`, never proved. Basis: the connectors study and
the founder's words of 2026-10-28 on step 19's card (`A1`, `I1`, `K1`, `L1`, `M1`,
`N`).

## Decision

- The kit (`@conexus/connector-sdk` and `@conexus/connectors`, [#1650]) is walled:
  it imports only `zod` and Node; only `apps/server/src/hub/connectors/` imports it (`K1`).
- A connector is a definition: a fixed origin, a declared login, a version, typed operations and a
  read door. Every operation declares `read`, `write` or `destructive`, with no default (`M1`).
- The kit builds each request on the fixed origin, as data; it never sends one.
- One executor in the Hub opens the seal, asks the token and sends one call at a time, with a
  deadline, a 2 MiB cap and no redirect (`N`). A connection is the company's, sealed for
  `connection`, and keeps the connector's version (`L1`).
- A local double (`HUB_CONNECTOR_ORIGINS`, loopback only) is the only other origin.
- Testar sends only the connector's `check`.

## Criterion

| # | Check | Passes when |
| --- | --- | --- |
| 1 | `pnpm run deps` | The wall holds both ways |
| 2 | Conformance against the Sankhya double | Each operation has a class and an answered probe |
| 3 | Testar against the double | Step 19.1's criterion 19 |
| 4 | Testar with the founder's read-only user | `WORKING` (criterion 21) |

## Result

Step 19 U3: rows 1 to 3 met in the step's tests.

**Not proved.** Row 4: no real Sankhya is called in a test (S40).

## Consequences

A connector is code reviewed here. No token is kept between calls until step 20.

## Reopens when

A provider needs a call the kit cannot declare as data, or a Worker cannot reach the executor.

## State

No founder word here; step 19 approved
([approval](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/e19-conectores.md)). Amended by
[0062](0062-a-write-declares-its-provider-facts.md),
[0071](0071-connectors-kit-live-copies-singer.md) and [0096](0096-connectors-a-system-may-have-more-than-one-fixed-origin.md).

[#1650]: https://github.com/developmentconexus-ops/conexus/issues/1650
