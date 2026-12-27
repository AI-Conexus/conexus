---
name: conexus-scope
description: "Writes the cartão of a Conexus card in the card's own GitHub body: the founder's page, the acceptance criteria, the study's reference table, and one sub-issue per unit with its six-part contract. Checks parts 2 and 3 of the study in code first. Use after the study, or straight from a card with a clear problem and solution, and before any full-risk build."
---

# Scope

The cartão is the spec: one page for the founder on top, the technical part below. It lives in the
GitHub card's body, below the `## Alinhamento` section, which stays; each unit is a sub-issue. There is no cartão pull request. The agent that
writes it never builds it. Only a full-risk card has one
([delivery L30](../../references/delivery.md)).

## What it receives

The card (objective in the founder's words, the screen test, the track and priority), the summary
[conexus-align](../conexus-align/SKILL.md) left in it, the study if the card had one, [the vision](../../../VISION.md), [architecture](../../../docs/architecture.md),
and the guide each unit needs, in the spec shape of [the brief](../../references/brief.md). Take
its first step before step 1.

## Steps

A change that [conexus-align](../conexus-align/SKILL.md) makes mandatory has its confirmed summary
before the cartão. A founder's decision still open goes back there.

1. **Check the study in code first.** Reopen parts 2 and 3 of the study (what `main` has, the
   native table) at today's `main` and the installed version. A row that no longer holds goes back
   to the study. A card without a study gets its own parts 2 and 3 here.
2. Write the sentence of use and the use script, as [the test plan](references/use-script.md):
   three to six actions, as a person sees them, each with what must result, which a person could do
   on the test installation without a terminal.
3. List what enters and stays out. Estimate each unit's changed lines; past the budget of
   [delivery L2](../../references/delivery.md), split.
4. Write the acceptance criteria, each observable from outside, refusals included, each refusal
   naming the route that reaches it. Fill the failure table for every write the step adds.
5. Split into units that each end green on their own, grouped so that one worker takes two or three
   with the same radius, in the pull requests [delivery L9](../../references/delivery.md) allows. A
   contract lands with its first implementer, and a migration that changes the catalog snapshot
   lands with the unit that owns `database-grants.sql`. Shape a contract that crosses a module with
   pstack `architect`.
6. Write each unit as a sub-issue with the six parts of [card](references/card.md), self-contained:
   its builder reads only that issue, the `AGENTS.md` of the packages in its radius and the
   native doc it cites. The six headings are [the template's](references/card.md), nobody else's. Copy the reference table, its rows as [code C75](../../../docs/guides/code.md) says, each with its unit or "fica de
   fora" and why.
7. For a screen, [screens](references/screens.md) and
   [Impeccable's rules](../../../docs/reference/impeccable.md); list the `components/` pieces and the
   reference of each new one ([design V62](../../../docs/guides/design.md)).
8. Write the founder's page in Portuguese, one page: the problem, what the person will do,
   decisions, out, proof.

## Reviews, in order

One independent reader who did not write it reads the whole cartão once, with
[the reader's questions](references/card.md#the-readers-questions). Then firstmate. Then the
founder approves the page. A panel of reviewers runs only when he asks.

## Stop and ask

- An expensive choice lacks proof: back to the study.
- The sentence of use does not fit a few minutes of use.
- A unit would need a whole file or a second implementation: split it.

## When it closes

The founder approves the page. A change after that is an amendment, which rewrites the page listing
what changed.
