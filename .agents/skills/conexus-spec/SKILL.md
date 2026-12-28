---
name: conexus-spec
description: "Agrees a Conexus change with the person, studies and designs it, prototypes it and writes its spec in the card, all in one conversation. Use before building anything that changes what a person sees, behaviour, structure or a choice hard to undo; when someone says \"vamos alinhar\", \"me interroga\", \"grill me\" or \"quero ver antes\"; when a card needs a study or a spec; or when an idea's direction is still open."
---

# Spec

One conversation, in firstmate, from first question to approved page: talk and study together,
then design, prototype, spec. Its author never builds.

A clear defect, or a small adjustment (how something looks or reads, not what a person can do, who
sees what or the structure), goes straight to [build](../conexus-build/SKILL.md), unless it touches one of the four
decisions below. When `main` already does what the card asks, say so with `file:line` and stop.

When a talk grows past one session or stays foggy, propose a decision map. After his yes, and only
then, read [`wayfinder`](../wayfinder/SKILL.md) and follow it, with
[the map on our board](references/tracker.md).

## The skills it calls

- `grilling` (rounds), `domain-modeling` (words, decisions), `codebase-design` (module, interface),
  `prototype`.
- pstack `how` (what the code does today) and `architect` (two really different designs, only for a
  choice hard to undo; panels only when the founder asks).

This page wins where they differ.

## Ours

- **Facts are yours** (code, docs, a run): never ask a person for one.
- **Four decisions are the founder's**, never answered for him: the words of Conexus; who sees which
  data; what a person sees and does; architecture hard to undo. So are spend, security, live use and
  merge ([delivery L6](../../references/delivery.md)). Open, they wait in the card. A reversible
  technical call is yours.
- **Ask in Portuguese**, plain words, one example, recommendation first, with `AskUserQuestion`,
  one decision per question. With no person in the session, send the round to whoever launched you.
- **Before recommending**, check it against his recorded words (card, decisions, [the log](../../references/metodo.md));
  one that goes against them says so.
- **Words** live only in [`docs/glossary.md`](../../../docs/glossary.md), never a `GLOSSARY.md`, in
  [its format](../domain-modeling/GLOSSARY-FORMAT.md) where it fits (words to avoid), the on-screen
  Portuguese beside; **decisions** in `docs/decisions/<module>/`, shaped like their neighbours.
- **For each thing a person sees or the system keeps, ask** what happens when it is empty, gone,
  unmarked, failed, over a limit, or its person leaves. A blank, a fallback sentence, a cap or a
  threshold is a product decision unless a run proves it a fact.

## 1. Talk and study

Read the card, the glossary, [the vision](../../../VISION.md), the area's decisions and pages
([the map](../../../knowledge/llms.txt); the code wins over a page) and the code. Grill while you
look at what `main` has (`file:line`, run when a run can tell) and what the installed library already
does ([code C75](../../../docs/guides/code.md)). Each claim carries
[its origin](references/evidence.md). A choice hard to undo and unproven gets a
[proof](references/proof.md).

## 2. Design

A full-risk card ([delivery L30](../../references/delivery.md)) states, or says why one does not
apply:

1. The module that owns each responsibility, and what `main.ts` gains.
2. Each touched module's interface: signatures, invariants, ordering, error modes.
3. Who calls whom.
4. The API operations.
5. The data: tables, columns, migration.
6. Failure, retry, concurrency and going back to the previous image.
7. What `main` loses.

## 3. Prototype

`prototype`, before the spec, with invented data:

- **A rule or a state** (what happens when a thing is empty, gone, failed, or its person leaves) that
  reads right on paper and may not be: its logic branch, tried by clicking.
- **A screen or a new way of using**: three really different variants, with the real Conexus
  components, readable on a phone. When the look is open, the parts before whole screens
  ([design V62](../../../docs/guides/design.md)).

Build it in a throwaway copy, never committed here; keep it in `conexus-notes`, `cards/<n>-<name>/`,
with captures in the card.

## 4. In the card

Write the card from [the template](references/card.md): the founder's page in Portuguese (problem,
what the person will do, his decisions, what stays out, proof), then the design, the criteria,
the reference table ([columns](references/evidence.md)) and one sub-issue per unit. A low-risk card
has only its short issue with `## Alinhamento`: what was agreed, his words and date.

Every criterion and screen state names **who decided it**: his words and date, a decision record, a
rule id, or `precedent only`, which is a question for him.

One reader who did not write it answers [the reader's questions](references/card.md#the-readers-questions);
then firstmate; then the founder approves the page. A later change is an amendment that says what
changed.

## Stop and ask

A card against a guide (quote both lines); a unit needing a whole file or a second implementation.

## The end

The last round ends in a few lines: problem, use, decisions, out, proof. Only the person's confirmation ends it, and it is not an order to build.
