---
name: conexus-retro
description: "Looks back at a Conexus milestone or a large rework: searches the code for architecture to deepen and turns each repeated mistake into structure, a check or a test. Proposes; builds nothing. Use at the end of a milestone, after a large rework, or when someone asks what is wrong with the base or why a mistake keeps coming back."
---

# Retrospective

Run it at the end of each milestone, and right after a large rework: a pull request thrown away, a
merged behaviour reversed, or a card rewritten after approval. The agent did not build what it
judges.

## 1. Architecture to deepen

1. Find the hot spots first: the files and folders that changed most since the last run
   (`git log --since=<date> --name-only`). Improving code nobody changes pays little.
2. Read them with the glossary and the decisions of the area. Look for a concept that takes many
   small files to understand, an interface as large as what it hides, two subjects that know each
   other's insides, and behaviour that no test reaches through a public door.
3. Apply the **deletion test** to each suspect: if the module were deleted, would its complexity
   vanish, or come back in every caller? Deepen what comes back, delete what vanishes.
4. A candidate that contradicts a decision says which, and why the friction justifies reopening it.
5. Record each candidate you reject, with its reason, so it is not proposed again.
6. Before delivering, a fresh-context agent walks the chosen candidate through the code and says
   where it fails.

## 2. Mistakes that repeated

Read the review verdicts, the QA reports, the reworks and the person's corrections of the period. A
mistake counts when it happened twice, or once at the cost of a rework. Fix each at the first level
that fits:

1. **Architecture:** one right path, so the wrong one cannot be written.
2. **Type or lint:** the compiler or a tool refuses it.
3. **Test:** a test fails when it returns.
4. **Text:** last, only for judgment no tool can make. Change the skill or guide that owns the
   moment; delete a rule that changes nothing.

## What it delivers

One short page in Portuguese: at most five architecture candidates, each with the files, the
friction, the change in plain words and how strong the case is; then each repeated mistake with its
fix and level; then the one you would do first. Each accepted item becomes an issue on the board; a
method change follows [delivery L20](../../../docs/rules/delivery.md). A candidate the person picks is
designed by [conexus-spec](../conexus-spec/SKILL.md).

Sources ([licences](../NOTICE.md)): `improve-codebase-architecture` and `retro` from Matt Pocock's
skills; `correct` from pstack.
