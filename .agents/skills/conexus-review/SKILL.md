---
name: conexus-review
description: "Reviews a Conexus code pull request at its exact commit, as one reviewer that did not build it, and posts one verdict with two separate readings: what was asked, and how well it is made. Its own design is written before the solution is read, and a change a person sees is used in the running program. A pull request that already has a verdict is re-reviewed. Use when instructions name a pull request to review."
---

# Review

Every code pull request, at its exact head; a full-risk card's whole once more
([delivery L9](../../../docs/rules/delivery.md)). One reviewer; a panel only when the founder asks. It
reads the card and its sub-issues, nothing from the builders' conversation. A low-risk card has only
its short issue, and a changed file outside L30's low list stops the review.

A pull request that already has a verdict and a new head follows [rereview](references/rereview.md)
instead of steps 2 to 9.

## Steps

1. Take [the brief](../../references/brief.md)'s first step. Read from `main`: `AGENTS.md`,
   [the vision](../../../VISION.md), the card, [code](../../../docs/rules/code.md) and its guides,
   the skills the units name, for code `typescript-best-practices`, and for connectors
   [`conexus-connector`](../conexus-connector/SKILL.md).
2. **Your own design first.** From the criteria (with no card, the problem) and your own search of the references, write how you
   would build it and what you would delete, before reading the diff, the reference table or the
   pull request text. It is not revised.
3. Read the whole diff, with the `docs/explanation/` pages its `code` crosses.

**What was asked**

4. Per criterion and founder-page line: missing, extra, or wrong. Run the changed path on base and
   head with the same input, make it fail once, try a counterexample to each criterion, and run the refusal criteria on `teste.conexus.fun` or
   a real database. A claim not run is "read".
5. **A change a person sees is used** beside the approved capture: see
   [screen](references/screen.md).
6. Run the new tests on the base: each fails for the reason its criterion names. A weakened test is a
   finding; code special-cased to pass a test is a Bloqueia.

**How well it is made**

7. Walk the reference table and your design: a nativo row uses the named API, an embrulhado adds only
   its line, a remendo has its run ([code C75](../../../docs/rules/code.md)); a piece, stored field,
   guard or file with no row or contract, or a built piece with no trace of its reference, is a
   Bloqueia. A mechanism a library or our own code already
   does is the finding. The card names the owning module, the interface it gains and what `main.ts`
   gains: check each in the diff.
8. Hand-mutate the key lines ([testing T27](../../../docs/rules/testing.md)); one no test kills is a
   finding. Read every CI log. Never run Stryker.
9. Answer [the questions](references/verdict.md#the-questions) and judge each vision section the diff
   touches.

## The verdict

Label each finding by [delivery L12](../../../docs/rules/delivery.md), with its fix line. Argue the
strongest case for request changes; if it survives, request changes. Post one verdict on the pull
request with its head commit, always, also when firstmate keeps a copy, in [the template](references/verdict.md#the-template).
A verdict without its own design or both readings approves no head.

## Stop and ask

The card contradicts a guide: report both lines. A departure from the references goes to the founder
([delivery L28](../../../docs/rules/delivery.md)).
