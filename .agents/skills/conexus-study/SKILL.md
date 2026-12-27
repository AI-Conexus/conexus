---
name: conexus-study
description: "Studies a Conexus card before its cartão, in six parts and in order: the problem as behaviour, what main already has, the native table, the earlier decisions of the area, two really different ways with the recommended one, and the contract for the cartão. Every claim carries its origin. Use when firstmate classifies a card as needing a study."
---

# Study

The study decides what the cartão builds. Not every card has one, and a low-risk card never does
([delivery L30](../../references/delivery.md)): firstmate classifies it and says
why, and the founder may change that.

## The goal

For each piece the card touches, the fewest lines that stay correct, counted in `main` before and
in the recommendation after.

## The six parts, in this order

1. **The problem as behaviour.** What a person sees and what they should see, with the cause in the
   current code.
2. **What `main` already has.** `file:line`, and whether it works or only exists. Run it when a
   run can tell.
3. **The native table.** Per need: the piece of the stack that solves it, checked at the installed
   version, and the gap. Only the gap becomes work. The rows and verdicts are
   [code C75](../../../docs/guides/code.md)'s; the columns are in [report](references/report.md).
4. **The earlier decisions of the area.** Only the records in `docs/decisions/` and `VISION.md`
   bind; a deleted page, the data track's included, is history. Each one marked *holds*, *went
   stale* or *contradicts the native*. A decision of the founder never falls alone: it becomes a question to him, with the
   native how beside it ([delivery L6](../../references/delivery.md)).
5. **Two really different ways**, structurally distinct (pstack `architect`; its panel of
   reviewers only when the founder asks), with the recommended one: what to write from zero and what of `main` it deletes.
6. **The contract for the cartão.** The screen test that proves it done, the module that owns the
   change, the interface it gains and what `main.ts` gains, the blast radius, what stays out, and the
   founder's questions.

## Origin on every claim

`file:line` at a pin, an official doc with its date, a run's output, or the founder's word with its
date. A claim with none is *não verificado* and reaches no verdict,
option or founder's page. Where each source is read, and
the labels, are in [sources](references/sources.md).

## How to work

- The brief has the study shape of [the brief](../../references/brief.md). Take its first step
  before your first run.
- pstack owns the method: `poteto-mode` (its Investigation playbook) leads, `how` for what the code does today, `why` for why it is so, `architect`
  for the two shapes.
- Start from the question a person asks and its premise, the card's knowledge page, and the
  maintainers' skill of each touched library ([stack](../../../docs/reference/stack.md)).
- Native wins until a run says otherwise: a claim that the native path does not fit is settled by
  the smallest prototype, outside the repository, or it falls ([code C75](../../../docs/guides/code.md)).
- A decision resting only on "decided before", "implemented so" or "only tested so" never outweighs
  the native or the North Star (Mastra Code and Factory, airbyte-platform and Meltano, Nekt and
  Databricks, vibesdk). None justifies a design until re-checked against today's `main`.
- A piece of `main` stays only citing that proof or a decision whose reason holds; **herdado**
  alone takes it out. A copied part follows [report](references/report.md).
- Trace the closest reference end to end before a verdict; read one more where what a person sees
  changes ([screens](references/screens.md)); look for special cases ([lens](references/lens.md));
  a one-way door gets a [proof](references/proof.md).
- No verdict, conflict or cost from reading alone when a run could settle it.
- Decide and record: a fork where one way is clearly right becomes a written assumption. Only what
  is the founder's stays a question: cut technical ones and premature ones, such as pricing or
  limits of what does not exist.
- An open direction goes to [conexus-align](../conexus-align/SKILL.md) before part 6; large foggy
  work to its [decision map](../conexus-align/references/map.md). Each screen script is compared
  step by step with the reference's flow.
- A refactor study maps the whole execution: per unit, the reference `file:line`, what leaves, what
  enters, and the check list.
- A limit a test finds critical is first suspected to be our implementation, the wrong framework or
  a badly built decision, before it is the stack's.
- Ask Mastra's AI (mastra.ai docs chat) only when Mastra has a piece for the area, and quote it.

## Self-check

No separate reader: run [sources](references/sources.md#the-self-check). Firstmate reads the study and
takes it to the founder.

## Stop and ask

Through firstmate, with an example and a recommendation: a product choice, references diverging on
what a person sees, a remendo with no cheap prototype, a guide rule resting only on "implemented
so".

## When it closes

When the six parts are written and the self-check holds. A study opened after the cartão's approval
reopens the cartão before any unit it touches builds.
