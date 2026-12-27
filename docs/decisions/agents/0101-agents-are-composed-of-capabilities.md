# 0101. Agents are composed of capabilities

Status: Accepted

## Context

The first agent would otherwise take its tools one by one, and a second craft, such as finance,
would have no shape to arrive in. Mastra 1.91 has the loose pieces (tools, skills, workflows,
scorers) and no bundle of them.

## Decision

A capability is the kit of one craft: a folder of our code that joins native Mastra pieces under one
name, with its tools, skills, fixed paths, the company context and connections it asks for, and the
questions with known answers that prove it. It holds no data, secret or permission, and adds no
engine or catalog.

The foundation needs seven things from the first step:

1. An agent's record lists capabilities; no tool is attached to an agent directly.
2. A tool gets the company and the person from the server, never from the model or the capability.
3. A capability declares what it reads and what it writes.
4. It has a name and a version, recorded on every turn.
5. Tool and skill names carry the capability's prefix, and a collision is an error.
6. Every saved context says whose it is, company, agent or person, and where it came from.
7. Its proofs live beside it and run on the eval scale.

## What waits

A store or an install screen; capabilities written by a company or a third party; versions kept in
the database or several live at once; automatic updates; dependencies between capabilities. Until
then one version is live, and a version that asks for more gets nothing until someone approves.

## Criterion

**Question.** Do two agents with the same capability and different people see different data?

Checks: at step 2, a person with the access reads the figure and one without it is refused.

## Result

Not built or tested.

## Reopens when

A capability cannot be expressed with the native pieces of the pinned Mastra.

## State

Founder, 2026-12-26, to composing the base of the agents by capabilities from the first step: "Sim".
