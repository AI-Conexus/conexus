# 0086. The Assistant and the agent builder share the Builder's harness and machine

Status: Accepted

## Context

The question was whether the Assistant and the agent builder need a machine of their own, as the
Builder has.

## Decision

The Assistant and the agent builder run on the same harness and the same kind of machine as the
Builder: they run code, test tools and build flows with the same pieces. What differs between them
is configuration, such as instructions and tools, not a second harness.

## Criterion

None written before.

## Result

None run.

## Consequences

A step for the Assistant or the agent builder reuses the Builder's pieces and does not add a
parallel runtime.

## Reopens when

The pinned Mastra, or a reference run, shows that one of them cannot run on the Builder's harness.

## State

Accepted 2026-12-05. Founder, 2026-11-24: "Pra mim eles teriam que ter a mesma harness";
2026-12-05: "1. A". Amended by [0099].

[0099]: 0099-a-conversation-machine-starts-only-when-the-work-asks.md
