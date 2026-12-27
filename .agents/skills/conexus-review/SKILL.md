---
name: conexus-review
description: "Reviews a Conexus code pull request at its exact commit, as one reviewer that did not build it, and posts one verdict with two separate readings: what was asked, and how well it is made. Its own design is written before the solution is read, and a change a person sees is used in the running program. A pull request that already has a verdict is re-reviewed. Use when instructions name a pull request to review."
---

# Review

## When to use

Every code pull request, at its exact head commit; a full-risk card's whole once more, never an
approved diff again ([delivery L9](../../references/delivery.md)). One reviewer. A panel
(`thermo-nuclear`, several models) runs only when the founder asks.

## What it receives

The pull request, its head commit, the card (full risk: and its sub-issues), nothing from the
builders' conversation, in the review shape of [the brief](../../references/brief.md). Take its first step
before step 1. A low-risk card ([delivery L30](../../references/delivery.md)) has only its short
issue, which stands for the sub-issues, founder page and criteria below; a changed file outside
L30's low list stops the review.

## Steps

The verdict answers two questions apart, so that one does not hide the other.

1. Read the rules from `main`: `AGENTS.md`, [the vision](../../../VISION.md), this skill, the
   [checklist](references/checklist.md), the card's founder page and criteria, [code](../../../docs/guides/code.md)
   and the card's guides. For code load `typescript-best-practices` and the skills the units name (a unit that calls a
   `stack.md` row with a skill but names none is a card finding), for connectors
   [`conexus-connector`](../conexus-connector/SKILL.md).
2. **Your own design first.** From the criteria (with no card, the problem) and your own search of the references, write in a few
   lines how you would build it and what you would delete, before reading the solution: the units, the
   reference table, the pull request's text or the diff. It is not revised afterwards; later evidence
   goes in findings.
3. Read the sub-issues, the pull request and every file of the diff, with the `knowledge/` pages its
   `code` crosses.

### Reading 1: what was asked

4. Per criterion and founder-page line: what is missing, what is extra, and what looks right and is
   wrong. Check the diff against the cartão's owning module, its new interface and what `main.ts`
   gains. **Run it**: the changed path on the base and on the head with the same input, then make it
   fail once. Try a counterexample to each criterion and run the refusal criteria on
   `teste.conexus.fun` or a real database, saying what you ran (a claim not run is "read").
5. **A change a person sees is used**: run the head on the local Hub and click each new or changed
   control with the pointer, each new or changed state seen ([screen](references/screen.md)). Read
   QA's report if posted.
6. **New tests on the base.** Run the new tests on the base commit and show each fails for the
   reason its criterion names; one that passes there does not catch it, a Tests finding. A probe
   must be able to fail. Code special-cased to pass a test is a Bloqueia (L12); firstmate then starts
   a separate test agent.

### Reading 2: how well it is made

7. Compare each built piece with your design and the reference ([compare](references/compare.md)).
8. **Hunt redundancy and native workarounds.** A mechanism that an installed library, our own code
   or an existing piece already does is the finding, not the individual repairs
   ([code C75](../../../docs/guides/code.md)); fewer lines or several implementation defects alone
   do not prove a better design. Walk the reference table: a nativo row uses the named API, an
   embrulhado row adds only its line, and a remendo whose native candidate serves or was not run is
   a Bloqueia. So is a new piece, stored field or guard with no row, and a changed file no row or
   contract explains, unless the build report declares it under L7. A row on a reference that is not
   **mesma situação** ([sources](../conexus-study/references/sources.md)), or that keeps a piece of
   `main` the [study](../conexus-study/SKILL.md) takes out, is a finding. A defect fix walks its
   report's rows.
9. Hand-mutate the key lines ([T27](../../../docs/guides/testing.md)); one no test kills is a
   finding (L12). Never run Stryker locally. Read every CI job's log; when the change touches the
   test selector, its inputs or a dependency, confirm the plan ran everything. Read the test meter's
   warning in the `check` job; a new test that no mutation of the change makes fail alone is a
   finding (T32), unless it is a negative case of T10.
10. Fill the checklist's sweep table, then read the diff against
    [the rubric](../../references/rubric.md), answering each test no tool asks. A screen:
    [design V62](../../../docs/guides/design.md).
11. **The vision.** Per section the diff touches: alinha, deve ser recusada (L12) or não toca. Only
    its lines count.

### The verdict

12. Label each finding by [delivery L12](../../references/delivery.md), a code quality one citing its
    rubric item and test letter or its rule, each with its
    [fix line](references/compare.md#the-fix-line). Before approving, argue the strongest case for
    request changes, naming the consumer or configuration most likely to break; if it survives the
    evidence, request changes, else write in one line why it fails. Write one verdict.

## The re-review

The pull request already has a verdict and its head changed: follow
[rereview](references/rereview.md) instead of steps 2 to 12.

## What it produces

One verdict posted on the pull request with its head commit, always, also when firstmate keeps a
copy, in [the template](references/compare.md#the-verdict-template).
Without "Meu desenho", both readings and "Comparação com as referências" it is incomplete and
approves no head.

## Stop and ask

The card contradicts a guide: report both lines, choose neither. A piece departs from the
references: bring it to the founder as [delivery L28](../../references/delivery.md) says. A
missing approval or label is no finding: firstmate checks those before the merge.
