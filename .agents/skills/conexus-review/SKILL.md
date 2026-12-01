---
name: conexus-review
description: "Reviews a Conexus pull request at its exact commit, as the one Opus reviewer that did not build it: writes its own design before opening the diff, runs the new tests on the base and shows each fails for the right reason, hunts redundancy and native workarounds (a simpler existing way is the finding), compares each built piece with the reference's own code, tries to break every criterion, checks the vision, labels findings Bloqueia, Fechamento or Issue futura and gives one verdict. A second review reads only what was fixed. Use when instructions name a pull request to review."
---

# Review

## When to use

A pull request of two or three units, at its exact head commit
([delivery L9](../../../docs/guides/delivery.md)). The whole card is read once, beside QA, through
the reference table and the seams between pull requests, never an approved diff again.

## What it receives

The pull request, its head commit, the card and its sub-issues, nothing from the builders'
conversation.

## Steps

1. Read the rules from `main`: `AGENTS.md`, [the vision](../../../VISION.md), this skill, the
   [checklist](../../../docs/reference/checklist.md), the card, [code](../../../docs/guides/code.md)
   and the card's guides. Load pstack `poteto-mode`, for code `typescript-best-practices`, for
   connectors [`conexus-connector`](../conexus-connector/SKILL.md).
2. **Your own design first.** From the sub-issues and the references, write in a few lines how you
   would build it and what you would delete, before opening the diff.
3. Read every file of the diff against its sub-issue and the `knowledge/` pages its `code` crosses.
   Compare each built piece with your design and the reference ([compare](references/compare.md)).
4. **Hunt redundancy and native workarounds.** A mechanism that an installed library, our own code
   or an existing piece already does is the finding, not the individual repairs
   ([code C75](../../../docs/guides/code.md)). Walk the reference table: a nativo row uses the
   named API, an embrulhado row adds only its line, a remendo row's native candidate was run at the
   installed version; one that serves or has no run is a Bloqueia. A changed file no row or
   contract explains is a Bloqueia. A row on a reference that is not **mesma situação**
   ([sources](../conexus-study/references/sources.md)) is a finding.
5. **New tests on the base.** Run the new tests on the base commit and show each fails, for the
   reason its criterion names. A probe must be able to fail. Compare each test with the
   criterion's sentence; a weakened test, a special case that passes it, or a test change the
   cartão does not ask for is a finding.
6. Try a counterexample to each criterion and run the refusal criteria against the pull request or
   a real database, saying what you ran (a claim not run is "read"). Read every CI job's log.
   Hand-mutate the key lines ([T27](../../../docs/guides/testing.md)); one no test kills is a
   finding (L12). Never run Stryker locally.
7. Fill the checklist's sweep table. A screen: [screen](references/screen.md) and
   [design V62](../../../docs/guides/design.md).
8. **The vision.** Per section the diff touches: alinha, deve ser recusada (L12) or não toca. Only
   its lines count.
9. Label each finding by [delivery L12](../../../docs/guides/delivery.md), each with its
   [fix line](references/compare.md#the-fix-line). Confront the verdict with your step 2 design
   before approving, and write one verdict.

## The second review

Reads only `git diff <reviewed>..<new>` and the earlier Bloqueia findings: is each closed, did the
fix create one. The author counts it in the body ("conferência 1 de no máximo 3").

## What it produces

One verdict posted on the pull request, in [the template](references/compare.md#the-verdict-template).

## Stop and ask

The card contradicts a guide: report both lines, choose neither. A piece departs from the
references: bring it to the founder as [delivery L28](../../../docs/guides/delivery.md) says. A
missing approval or label is no finding: firstmate checks those before the merge.
