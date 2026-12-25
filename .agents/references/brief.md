# The brief

The first message of a worker session. Firstmate fills it in, and this file owns its shape. The
founder approved this pattern on 2026-12-08 (`metodo.md`). It follows Infinitary at commit
`a5437dc2`: there the host fills a fixed template, and no model writes it
(`intentBrief.ts:24-31`, in its folder `src/core/orchestrator`). A short brief in a fixed form is better than a long
one. The house rules are given by pointer: `AGENTS.md`, the skill for the type and the card. A rule
that the brief restates drifts away from its guide.

## The frame, in this order

Each field is one line that starts with its exact label, `Label: value`, so that a check can read it.

1. **The founder's words, verbatim.** The lead line "The founder's words, verbatim: they outrank
   everything below, your own reading included.", then the words as `> ` lines. With no words, only
   the line "The founder gave no words for this task; its goal stands in for them."
   (`intentBrief.ts:180-188`).
2. `Type:` one of `build`, `review`, `qa`, `spec`, `study`.
3. `Goal:` one line: the card, the units or the pull request, the base commit and the branch.
4. `Constraints:` each kind chosen from this closed list, separated by commas
   (`intentBrief.ts:33-39`, wording at `79-86`):
   - `read-only`: change nothing; commit nothing, push nothing, open no pull request.
   - `operation`: make the named effect and verify it; commit nothing, open no pull request.
   - `tests-required`: extend or add tests for the stated intent (testing T32).
   - `no-new-deps`: add no dependency.
   - `minimal-diff`: make the smallest change that meets the goal.
   - `free`: one sentence, for a limit that the list does not cover.
5. `Delivery:` how the work leaves: a commit on the branch and a pull request ready for review, a
   comment on a pull request, or a file in the task folder. Add one optional note.
6. The required fields below. Write "none" in a field that is empty. Never leave a field out.

## Required fields, for every type

- `Reading:` the files to read first. Where two of them disagree, the newest wins.
- `Access to check:` each tool, account, address and secret name that the work needs.
- `Machine limits:` memory, ports and containers that are not the worker's, and one heavy process
  at a time.
- `Out of scope:` what this worker does not touch or decide.
- `Report first line:` the exact line that the final report starts with.

Infinitary has no such fields. This goes beyond it.

## By type

| `Type` | Skill | The goal names | Reading adds | Usual constraints | `Report first line` |
| --- | --- | --- | --- | --- | --- |
| `build` | [`conexus-build`](../skills/conexus-build/SKILL.md) | 2 or 3 units of the same radius (or a low-risk card), the base, the branch | the sub-issues, the `AGENTS.md` files of the radius, the native doc and the skills that each unit names | `tests-required` | `done: <pull request URL> at <head>` |
| `review` | [`conexus-review`](../skills/conexus-review/SKILL.md) | the pull request, its head commit and, when so, that it is a screen card's last | the card and its sub-issues, the skills the units name, and nothing from the builders' conversation | `read-only` | `verdict: <Aprova \| Pede mudanças> at <head>` |
| `qa` (QA proof) | [`conexus-qa`](../skills/conexus-qa/SKILL.md) | the pull request head, or the card on `teste.conexus.fun` | the card, its use script, the task folder | `read-only` | `QA of <head or version>: <n> PASS, <n> FAIL` |
| `spec`, `study` | [`conexus-scope`](../skills/conexus-scope/SKILL.md), [`conexus-study`](../skills/conexus-study/SKILL.md) | the card | the card's knowledge page, the reference checkouts at their commits | study `read-only`; spec `free` (the card body and its sub-issues only) | `study: <path>` or `spec: <card URL>` |

A comment or a file in the task folder is the delivery of a `read-only` worker, and that
constraint does not forbid them.

A build brief also says the following:

- **Done.** Each criterion of the unit is green by its test, `pnpm run check:local` passes and the
  checkpoint of the group runs. When the card has a "Pronto quando" block, the brief points to it
  and does not write a done line of its own.
- **The stops.** A criterion against another criterion or against the code is a
  `needs-decision`. So is a reference that the builder could not open. Two stops to avoid:
  announcing the next step without doing it, and offering an alternative "se preferir".

## The worker's first step

Do this before the first edit. A reviewer, QA or a study does it before its first run. Infinitary
`piResources.ts:336-337` (folder `src/core/pi`):

> First brief yourself: restate the goal, derive acceptance criteria from it and the user's words,
> and list constraints. The user's words outrank every elaboration, including yours.

> Before your first edit, confirm you can deliver and prove your work. Name needed tools and
> access - pushing your branch, opening the pull request and reading its checks when shipping
> through one; a workflow log or artifact reader, runner, launcher, account or device for
> evidence - and confirm each with the cheapest call that changes nothing: tool availability, git
> push --dry-run, a host read or the runner's version.

Write the restated goal, the criteria, the constraints and each confirmed call in `self-brief.md`
in the task folder. A `read-only` worker may write outside its copy only its report and its status
line (firstmate's scout write rule), so it puts the self-brief at the top of its report, in
firstmate's `data/<task>/` folder. Report it in one `working:` line. When only someone else can close a gap,
report `blocked` before building, and say what can be built meanwhile.

## Its size

Before dispatch, firstmate prints the size of each brief in words, with its type, and keeps that
count with the brief. There is no bound yet. A later test checks whether size matters (item 6 of
the founder's approval). Infinitary bounds its fixed context with a test
(`promptBudget.ts:25-82`, folder `tests/helpers`).

## A change mid-task

Change the brief, not a pile of messages. Firstmate rewrites the goal or the field in place and
leaves the founder's words untouched. Then it appends a line to an **Amendments** list at the end
of the brief: the date, what changed and why, and the founder's words when he gave some. Infinitary
does the same: "Goal edits amend host scope, never the captain's verbatim words"
(`taskFieldEdits.ts:530-545`, folder `src/core/tasks`, `amendBriefGoal` at `intentBrief.ts:219-236`). The
worker reads the brief again and repeats its first step for what changed.

## Other references

- Claude's prompting guide, "Seja claro e direto", read 2026-11-17: the goal, the format and the
  constraints, written for a reader with no context.
- The guide's Opus 5.5 page, read 2026-11-17: in an autonomous run, keep a checklist that the
  model updates, because a turn that ends in text is a report and not proof that the work is done.
  Name the early stops to avoid and the stops that are wanted.
