# 0028. E2B is the build machine

Status: Accepted

## Context

The Builder compiles and tests apps outside the server.

## Decision

E2B machines compile and test, under a key used by this installation only, with E2B's own outbound blocking by domain. Basis: Implemented so and decided before; accepted for pause and resume, and because changing later is cheap.

## Criterion

None written before. Brought from earlier work.

## Result

Two turns used two machines, each carrying only its own conversation's id. A shared key let another installation's cleanup delete a machine.

## Consequences

One key for all companies of this installation.

## Reopens when

Price, or a machine reaching another.

## State

Brought. Kept from the old code. Note, 2026-10-24: one machine per conversation again, as the Result
found, by name and with no id stored ([0051](0051-builder-machine-git-and-copy-in-r2.md), the fifth
amendment of step 14.2). No founder word on the choice of E2B is recorded.
