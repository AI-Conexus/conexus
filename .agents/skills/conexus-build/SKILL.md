---
name: conexus-build
description: Builds one unit of an approved Conexus step card as one commit of the step's pull request, builds a low-risk card from its short issue, or fixes a defect. Use when instructions name a step card and a unit, a low-risk card, or a defect to fix.
---

# Build

The session that wrote the cartão never builds it. A worker takes two or three same-radius units.
A low-risk card ([delivery L30](../../references/delivery.md)) has no units or cartão: read its
short issue where this skill says unit sub-issue.

## The goal

One commit per unit ([delivery L9](../../references/delivery.md)): every criterion green by a
test that fails without the change, every reference row used as its verdict says
([code C75](../../../docs/guides/code.md)), `main` no more complex than the card requires.

## Before code

- The brief has the build shape of [the brief](../../references/brief.md). Take its first step
  before your first edit.
- A change to what a person sees, a new behaviour, a change of structure or a choice hard to undo,
  low-risk cards included, builds only from a confirmed `## Alinhamento` in its issue
  ([conexus-align](../conexus-align/SKILL.md)) or an approved cartão. Only a clear defect or a small
  adjustment goes straight; otherwise stop and ask.
- Load `pstack:poteto-mode` and follow its playbook for the task (feature, bug fix, refactoring)
  (founder, 2026-12-05). It reaches `how` (before changing unfamiliar code), `why` (before undoing a
  choice) and `architect` (a shape the unit leaves open). The change sits in the right flow, as if
  the requirement had been there from the start: no patch, nothing hardcoded that belongs to
  config or one map.
- Read the unit's sub-issue, the `AGENTS.md` of the packages in its radius and the native doc it
  cites; explore the radius, then load the skills it names and `typescript-best-practices`, and no
  other stack skill; the pull request text lists the skills loaded.
- The unit sub-issues are the card's task list; keep your tool's own, an item per step, updated every turn. A turn ending in text is not proof of completion.
- Open each row's `file:line` at the installed version. A library's shape comes from a `pnpm run record-*`
  recording ([testing T26](../../../docs/guides/testing.md)).
- Copied code follows [bring](references/bring.md), a defect [bug](references/bug.md), a screen
  [screen](references/screen.md), a connector [`conexus-connector`](../conexus-connector/SKILL.md).

## How to work

- Delete before adding: what the card removes leaves with every caller; no shim or parallel path.
- A screen starts from `components/` and the showcase ([design V62](../../../docs/guides/design.md)).
- Tests first, from the unit's stated behaviour, as [testing](../../../docs/guides/testing.md) says
  (T32 the existing test first, T5 the public door, T10 negative cases, T24 and T29 doubles, T27 a
  hand mutation per guard); show each red for the reason its criterion names. Do not special-case
  code to pass a test; a reviewer will read it.
- Comment only a reason the code cannot show (C70). Update the `knowledge/` page whose `code` the
  diff touches, in this pull request or the next one
  ([delivery L21](../../../docs/guides/delivery.md)).
- Run only the unit's test files; a long server set runs in the background.

## Guardrails

- Never invent a product rule, value or boundary to turn a test green, and never weaken a test,
  assertion or authority to pass (T17). A test or criterion you believe is wrong is a stop.
- Touch nothing outside the card's folders unless L7 allows it and the report declares it.
- Do not run what CI owns (L15): full suites, the full typecheck, Stryker, `processo` gates.
- Never loop waiting on your own background job; work beside it or end the turn.

## Stop and ask

Stop and report the evidence when a decision is missing, a criterion cannot turn green without
changing the cartão, a guide and the cartão contradict, the unit outgrows its estimate (L7), or the
code needs a file, shape, behaviour or row the sub-issue does not name. Firstmate
answers: a technical decision inside the radius is recorded on the card; anything a person sees,
or outside the radius, is an amendment with the founder. Never decide it in the code.

## Before the push

Check the diff against [the rubric](../../references/rubric.md) and fix each item it breaks, or say
in the report why it stays.

`pnpm run check:local [test files]` passes on the commit (L29), in the background: your one
typecheck, naming only tests not yet green since your last edit. A changed screen was looked at in
its changed states (T23).

## The pull request

One for the card; more only when each needs nothing from any other, each branched from `main`, never
  on another's branch ([delivery L9](../../references/delivery.md)). Before the review of a screen
  card's last one, once the others have merged, merge `main` into its branch and push. Its text
  follows [pull request](references/pull-request.md).

## The report

What ran, with each result, and what was not proved; each criterion with its test, each row with
its file; each mutation in one line; copied line counts; files outside the card's folders; screens
seen by state, width and theme, or "no screen touched". A red criterion is fixed, never handed to the review. End with "O que aprendemos": one or two lines on what the cartão or this
skill lacked, for firstmate to route to the stage where the error was born.

## The fix round

Follow [bug](references/bug.md#the-fix-round).
