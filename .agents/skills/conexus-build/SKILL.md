---
name: conexus-build
description: Builds one unit of an approved Conexus step card as one commit of the step's pull request, builds a low-risk card from its short issue, or fixes a defect. Use when instructions name a step card and a unit, a low-risk card, or a defect to fix.
---

# Build

One commit per unit ([delivery L9](../../references/delivery.md)): every criterion green by a test
that fails without the change. The session that wrote the cartão never builds it. A low-risk card
([delivery L30](../../references/delivery.md)) has no units: read its short issue as the unit.

## Before code

- Take the first step of [the brief](../../references/brief.md).
- A change to what a person sees, a new behaviour, a change of structure or a choice hard to undo
  builds only from a confirmed `## Alinhamento` or an approved cartão
  ([conexus-spec](../conexus-spec/SKILL.md)). Otherwise stop and ask.
- Load `pstack:poteto-mode` and follow its playbook (founder, 2026-12-05): pstack owns the method.
- Read the unit's sub-issue, the `AGENTS.md` of the packages in its radius and the native doc it
  cites, and open each row's `file:line` at the installed version. Load the skills it names and
  `typescript-best-practices`, no other stack skill.
- Copied code follows [bring](references/bring.md), a defect [bug](references/bug.md), a screen
  [screen](references/screen.md), a connector [`conexus-connector`](../conexus-connector/SKILL.md).

## Stops

Report the evidence and stop when a decision is missing, a criterion cannot turn green without
changing the cartão, a guide and the cartão contradict, the unit outgrows its estimate, or the code
needs a file, shape, behaviour or row the sub-issue does not name
([delivery L7](../../references/delivery.md)). Never invent a product rule, value or boundary, or
weaken a test or authority, to turn a test green. Never decide it in the code.

## Before the push

`pnpm run check:local [test files]` passes on the commit
([delivery L29](../../references/delivery.md)); CI owns the full suites, the full typecheck and
Stryker (L15). A changed screen was looked at in its changed states. A `knowledge/` page whose
`code` the diff touches is updated here or in the next pull request.

## The pull request and the report

One pull request per card ([delivery L9](../../references/delivery.md)), its text as
[pull request](references/pull-request.md). Report what ran and its result, what was not proved,
each criterion with its test, each hand mutation, files outside the card's folders and screens seen.
A red criterion is fixed, never handed to the review. End with "O que aprendemos". Fix rounds follow
[bug](references/bug.md#the-fix-round).
