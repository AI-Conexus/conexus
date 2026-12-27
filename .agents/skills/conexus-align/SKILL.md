---
name: conexus-align
description: "Interviews a person in rounds until both mean the same thing, before anything is built: what a person sees, new behaviour, structure, or a choice hard to undo. Writes each settled word, decision and summary where it lives. Use when someone says \"vamos alinhar\", \"me interroga\" or \"grill me\", asks to plan or brainstorm a change, or brings an idea whose direction is still open."
---

# Align

Reach one understanding with the person before the work starts.

## When it is mandatory

A change to what a person sees, a new behaviour, a change of structure, or a choice hard to undo.
Two things go straight to [build](../conexus-build/SKILL.md): a clear defect, and a small
adjustment, which changes how something looks or reads and leaves what the person can do, who sees
what and the structure as they are.

Work too big for one conversation, with the way unclear, gets a [decision map](references/map.md):
the first round settles its destination.

## Who decides what

Facts are yours: find each in the code, the docs or a run, and never ask the person for one.
Decisions are theirs: never answer one for them.

These four are the founder's:

1. The words of Conexus.
2. Who sees which data.
3. What a person sees and does.
4. Architecture hard to undo: show two really different designs (pstack `architect`) and recommend
   one. The study reuses them.

Product, spend, security, table permissions, live use and merge words are his too
([delivery L6](../../references/delivery.md)). When the person in the session is not the founder,
his questions stay open in the card until he answers. A reversible technical call is yours: decide
it and say so.

## The rounds

1. Before the first question, look for a card or issue that already holds the subject, then read it,
   [the glossary](../../../docs/glossary.md), [the vision](../../../VISION.md), the decisions of the
   subject (listed in [the map of documents](../../../knowledge/llms.txt)) and the code it touches.
2. Ask in one round every question that can be decided now. A question that depends on another still
   open waits for the next round.
3. Each product or architecture decision is its own question with options, never bundled into
   another. Each question is in Portuguese, plain words, with one concrete example, your recommendation first
   and its reason.
4. Use the harness's options tool (`AskUserQuestion` in Claude Code), splitting a long round into
   several calls. Without one, number the questions and say which answer is yours, so "sim" accepts
   them all. The person may always answer in their own words. A worker with no person in its session
   sends the round to whoever launched it and waits; only the person's own words, quoted, answer it.
5. Challenge as you go: a word used against the glossary, a vague word (propose the exact one), a
   claim the code contradicts, an edge case that splits two concepts.

## Prototype a screen or a new way of using

For a new screen or a new way of using one, build 2 or 3 really different options the person can
click, outside the repository, with invented data, as soon as the questions they depend on are
settled, and ask which. A small adjustment needs none. A question a run can answer (does this flow work, how fast is it) is yours to run, not to ask.

## Write as it settles

Each fact has one home, and a later correction changes it there:

| What settled | Where |
| --- | --- |
| A word of the product | [`docs/glossary.md`](../../../docs/glossary.md), one or two sentences, no code detail |
| A choice that is hard to reverse, and surprising without its context, and had a real alternative (all three) | a record in `docs/decisions/<module>/`, shaped like its neighbours |
| The summary: what was agreed, the prototype chosen, each rejected idea likely to come back | a section `## Alinhamento` in the card's issue body, in Portuguese, with the date and the person's words |

With no card yet, open the issue with that section. The glossary and decision changes are files:
they go in a documents-only pull request, or in the card's first one.

## The end

The round with nothing left ends with the understanding in a few lines: the problem, what the person
will do, the decisions, what stays out, and how it will be proved. Ask them to confirm it. Only the
confirmation ends the conversation, and it is not an order to build. Next comes the
[study](../conexus-study/SKILL.md) when the card has one, else the
[cartão](../conexus-scope/SKILL.md). For a question of a [decision map](references/map.md), next is
the answer on its sub-issue.

The method comes from [Matt Pocock's skills](../NOTICE.md) (`grilling`, `domain-modeling`,
`prototype`).
