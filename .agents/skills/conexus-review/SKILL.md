---
name: conexus-review
description: "Reviews a Conexus pull request at its exact commit, as the one Opus reviewer that did not build it: writes its own design before opening the diff, runs the new tests on the base and shows each fails for the right reason, hunts redundancy and native workarounds (a simpler existing way is the finding), asks of every line whether it exists only because the old code had it, compares each built piece with the reference's own code, tries to break every criterion, checks the vision, labels findings Bloqueia, Fechamento or Issue futura and gives one verdict. A second review reads only what was fixed. Use when instructions name a pull request to review."
---

# Review

## When to use

A pull request of two or three units, at its exact head commit; the whole card once more, never an
approved diff again ([delivery L9](../../../docs/guides/delivery.md)).

## What it receives

The pull request, its head commit, the card and its sub-issues, nothing from the builders'
conversation.

## Steps

1. Read the rules from `main`: `AGENTS.md`, [the vision](../../../VISION.md), this skill, the
   [checklist](../../../docs/reference/checklist.md), the card, [code](../../../docs/guides/code.md)
   and the card's guides. For code load `typescript-best-practices`, for connectors
   [`conexus-connector`](../conexus-connector/SKILL.md).
2. **Your own design first.** From the sub-issues and the references, write in a few lines how you
   would build it and what you would delete, before opening the diff. It is not revised after the diff opens; later evidence
   goes in findings.
3. Read every file of the diff against its sub-issue and the `knowledge/` pages its `code` crosses.
   Compare each built piece with your design and the reference ([compare](references/compare.md)).
4. **Hunt redundancy and native workarounds.** A mechanism that an installed library, our own code
   or an existing piece already does is the finding, not the individual repairs
   ([code C75](../../../docs/guides/code.md)); fewer lines or several implementation defects alone
   do not prove a better design. Walk the reference table: a nativo row uses the
   named API, an embrulhado row adds only its line, a remendo row's native candidate was run at the
   installed version; one that serves or has no run is a Bloqueia. A changed file no row or
   contract explains is a Bloqueia, unless the build report declares it under L7. A row on a
   reference that is not **mesma situação** ([sources](../conexus-study/references/sources.md)), or
   that keeps a piece of `main` the [study](../conexus-study/SKILL.md) takes out, is a finding. A
   defect fix walks its report's rows.
5. **New tests on the base.** Run the new tests on the base
   commit, record it in the verdict, and show each fails for the reason its criterion names; one that passes there does not
   catch it, a Tests finding. A probe must be able to fail.
   Code special-cased to pass a test is a Bloqueia (L12); firstmate then starts a separate test agent.
6. Try a counterexample to each criterion and run the refusal criteria against the step on `teste.conexus.fun` or
   a real database, saying what you ran (a claim not run is "read"). Read every CI job's log; when
   the change touches the test selector, its inputs or a dependency, confirm the plan ran
   everything. Drive the browser in doubt; read QA's report if posted.
   Hand-mutate the key lines ([T27](../../../docs/guides/testing.md)); one no test kills is a
   finding (L12). Never run Stryker locally.
7. Fill the checklist's sweep table. A screen: [screen](references/screen.md) and
   [design V62](../../../docs/guides/design.md).
8. **The vision.** Per section the diff touches: alinha, deve ser recusada (L12) or não toca. Only
   its lines count.
9. Label each finding by [delivery L12](../../../docs/guides/delivery.md), each with its
   [fix line](references/compare.md#the-fix-line). Before approving, argue the strongest case for request changes, naming the consumer or
   configuration most likely to break; if it survives the evidence, request changes, else write in
   one line why it fails. Write one verdict.

## The second review

Reads only `git diff <reviewed>..<new>` and the earlier Bloqueia findings: is each closed, did the
fix create one. The author counts it in the body ("conferência 1 de no máximo 3").

## What it produces

One verdict posted on the pull request, in [the template](references/compare.md#the-verdict-template).

## Stop and ask

The card contradicts a guide: report both lines, choose neither. A piece departs from the
references: bring it to the founder as [delivery L28](../../../docs/guides/delivery.md) says. A
missing approval or label is no finding: firstmate checks those before the merge.
