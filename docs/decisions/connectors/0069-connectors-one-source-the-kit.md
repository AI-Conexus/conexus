# 0069. Connectors: one definition of each system, our kit

Status: Accepted

## Context

[0056] put every connector in the kit behind one executor. H5 then gave the Nango what it has and
the kit the rest, with a factory writing Nango functions. The founder asked which source runs a
connector and chose one, on 2026-11-14.

## Decision

- The kit `@conexus/connectors` is each system's one definition; it may layer over open source,
  today Singer ([0071]).
- Authorization login, token storage and renewal stay in the kit, with our login app in each system.
- The Nango stays out of the code. It is a reference for patterns only (link lifetime, credential
  fields, authorization and token pages).
- The connector factory writes kit definitions. The AI writes each from the system's API
  documentation, and a test read checks it.

## Criterion

| # | Check | Passes when |
| --- | --- | --- |
| 1 | The workspaces' `package.json` files and imports | None names a Nango package or calls its API |
| 2 | A new system's definition | It passes the kit's conformance and one test read |

## Result

Not proved: no connector is built from documentation yet.

## Consequences

The Nango's prebuilt operations, which run only on its paid plan, are not used. A copy has one
engine. A new system costs a definition and its test read.

## Reopens when

A system's API cannot be declared as data in the kit, or the factory's definitions fail the test
read more often than a person's do.

## State

Accepted 2026-11-14. The founder chose our kit only (the option's label is a retired name, not
quoted), the Nango a pattern reference, replacing H5. Builds on [0056]. Amended 2026-11-21
by [0071]: copies left our own copy engine for Singer taps. Founder, 2026-11-18: "o nosso kit de
conector ele pode ser uma camada em cima dessas, por exemplo, open source"; 2026-11-30: "D5 A"
([record](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/fora-de-uma-etapa.md)).

[0056]: 0056-connectors-kit-and-one-executor.md
[0071]: 0071-connectors-kit-live-copies-singer.md
