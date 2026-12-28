---
name: conexus-build
description: Builds one unit of an approved Conexus step card as one commit of the step's pull request, builds a low-risk card from its short issue, or fixes a defect. Use when instructions name a step card and a unit, a low-risk card, or a defect to fix.
---

# Build

One commit per unit ([delivery L9](../../../docs/rules/delivery.md)): every criterion green by a test
that fails without the change. The session that wrote the cartão never builds it. A low-risk card
([delivery L30](../../../docs/rules/delivery.md)) has no units: read its short issue as the unit.

## Before code

- Take the first step of [the brief](../../references/brief.md).
- Build only from a confirmed `## Alinhamento` or an approved cartão, except what
  [conexus-spec](../conexus-spec/SKILL.md) sends straight to build. Otherwise stop and ask.
- Load `pstack:poteto-mode` and follow its playbook (founder, 2026-12-05): pstack owns the method.
  The change sits in the right flow, as if the requirement had been there from the start: no patch,
  nothing hardcoded. Delete before adding; what the card removes leaves with every caller.
- Tests first, from the unit's stated behaviour, before the code (testing T27, T32).
- Read the unit's sub-issue, the `AGENTS.md` of the packages in its radius and the native doc it
  cites, and open each row's `file:line` at the installed version. Load the skills it names and
  `typescript-best-practices`, no other stack skill.
- Copied code follows [bring](references/bring.md), a defect [bug](references/bug.md), a screen
  [screen](references/screen.md), a connector [`conexus-connector`](../conexus-connector/SKILL.md).

## Stops

Report the evidence and stop when a decision is missing, a criterion cannot turn green without
changing the cartão, a guide and the cartão contradict, the unit outgrows its estimate, or the code
needs a file, shape, behaviour or row the sub-issue does not name
([delivery L7](../../../docs/rules/delivery.md)). Never invent a product rule, value or boundary, or
weaken a test or authority, to turn a test green. Never decide it in the code. Firstmate answers; what a person
sees, or outside the card's folders, is an amendment with the founder.

## Before the push

`pnpm run check:local [test files]` passes on the commit
([delivery L29](../../../docs/rules/delivery.md)); CI owns the full suites, the full typecheck and
Stryker (L15). A changed screen was looked at in its changed states. A `docs/explanation/` page whose
`code` the diff touches is updated here or in the next pull request.

## The pull request and the report

One pull request per card, several only when independent, all from `main`
([delivery L9](../../../docs/rules/delivery.md)); its text as [pull request](references/pull-request.md).
Before the review of a screen card's last one, once the others have merged, merge `main` into its
branch and push. Report what ran and its result, what was not proved,
each criterion with its test, each hand mutation, files outside the card's folders and screens seen.
A red criterion is fixed, never handed to the review. End with "O que aprendemos". Fix rounds follow
[bug](references/bug.md#the-fix-round).
