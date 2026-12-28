---
description: The path a piece of work takes in Conexus, which skill owns each step and who decides.
---

# How we work

People decide what Conexus is. Agents find the facts, build and prove. The rules live in
[the delivery rules](../.agents/references/delivery.md); this page only routes.

## Pick the path

| The work | Path |
| --- | --- |
| New screen, behaviour or structure | spec > build > review > merge > qa |
| Large and unclear | map (`wayfinder`, after a yes), then specs |
| Clear defect | build > review > merge |
| Small adjustment, `Risk: low` | short issue > build > review > merge |
| Refactor | spec > build in green blocks > review > merge > qa |
| Connector | `conexus-connector` beside each step's skill |
| Is agent A better than B? | `conexus-eval` |
| I want to understand a step | `conexus-explain` |
| End of a milestone, large rework | `conexus-retro` |
| The method itself | documents-only pull request (delivery L20) |

A spec is one conversation: talk and study together, design, prototype, card. It calls `grilling`,
`domain-modeling`, `codebase-design`, `prototype` and pstack `how` and `architect`.

## How work is divided

| Word | What it is |
| --- | --- |
| Milestone | The result |
| Map | The open decisions, only when needed; never build tasks |
| Spec | The main card |
| Part | A card: a vertical slice a person can use alone, ordered by the native "blocked by" |
| Unit | A commit inside the pull request |

Far milestones hold ideas. Only the present one and the next get detailed cards.

## The skills

| Step | Skill |
| --- | --- |
| Agree, design, spec | [`conexus-spec`](../.agents/skills/conexus-spec/SKILL.md) |
| Build or fix | [`conexus-build`](../.agents/skills/conexus-build/SKILL.md), with pstack `poteto-mode` |
| Review | [`conexus-review`](../.agents/skills/conexus-review/SKILL.md) |
| Proof | [`conexus-qa`](../.agents/skills/conexus-qa/SKILL.md) |
| Look back | [`conexus-retro`](../.agents/skills/conexus-retro/SKILL.md) |

## Who decides

The founder decides the words of Conexus, who sees which data, what a person sees and does, and
architecture hard to undo, and also spend, security, live use and merge. Facts, reversible technical
calls and review fixes are the agent's, each with its proof.

## Always

1. Start from a card and the person's words.
2. Facts are yours: read the code or run it; never ask a person for one.
3. Use what the library and `main` already do before writing. Delete before adding.
4. Who writes the spec does not build it. Who builds does not review it.
5. A claim carries its origin: `file:line`, a document or a run.
6. A missing decision stops the work. Never invent one.
7. A merge needs an approved review of that commit, green CI and the person's yes. A full-risk card
   closes only after its proof.
