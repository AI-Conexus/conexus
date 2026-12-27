# 0099. A conversation's machine starts only when the work asks

Status: Accepted

## Context

[0086] gives the Assistant, now the Conexus agent, and the agent builder the Builder's harness and
the same kind of machine. A question such as a sales figure is answered by a read through the access
contract and runs no code.

## Decision

- The pieces stay shared: no second harness and no parallel runtime, as in [0086].
- A machine is resolved only when the work asks for one, such as running code or building a file. A
  turn that only reads and answers starts none.
- A machine that starts is the same kind as the Builder's.
- Instructions, tools and permissions differ by composition, as in [0086].

## Criterion

**Question.** Does a turn that only reads start no machine?

Checks: a data question ends with no machine resolved, and a request for a spreadsheet resolves one.

## Result

Not run yet.

## Reopens when

The pinned Mastra cannot resolve a machine on demand for a conversation.

## State

Founder, 2026-12-26, to the seven steps of the agentic part, among them the machine only when the
work asks: "Sim". Amends [0086].

[0086]: 0086-assistant-and-agent-builder-share-the-builders-harness.md
