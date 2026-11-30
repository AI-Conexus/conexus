---
name: conexus-study
description: "Studies a Conexus roadmap step before its card: finds how the installed libraries and the references (Mastra Code and Factory, airbyte-platform and Meltano for the lake, Nekt and Databricks for its screens, vibesdk) already do each piece the use script touches, criticises every earlier decision against them, proves by running any claim that the native path does not fit, and recommends the fewest lines that stay correct, in a reference table the card copies. Use at the start of every step, including one that brings code."
---

# Study

The study decides what the card builds ([report](references/report.md)).

## The goal

For each piece the use script touches, the fewest lines that stay correct, counted in `main` before
and in the recommendation after.

## What weighs most

1. The installed library's native feature at the pinned version, and the North Star: Mastra Code
   and Factory for agents, airbyte-platform and Meltano for the lake, Nekt and Databricks for its
   screens, vibesdk for the AI build flow.
2. A decision whose own reason still holds at the installed version.
3. A decision resting only on "decided before", "implemented so" or "only tested so". It never
   outweighs 1.

Decisions of the founder and firstmate, records, reports, guide rules and the brief are input,
never the table's frame. Criticise each as a senior engineer: what it solved, whether the library
at our version already solves it, what it costs in lines. None justifies a design until re-checked
against today's `main`; "already exists" needs `file:line` there (founder, 2026-11-30). One the
native contradicts goes to its decider with the native how beside it
([delivery L6](../../../docs/guides/delivery.md)); a product choice stays the founder's.

## The study rule

Native wins until a run says otherwise. A claim that the native path does not fit, conflicts with
a policy, guard or table, or costs more, is proven by the smallest prototype that settles it, an
hour or so in a throwaway copy outside the repository, or it falls. Its command, output and line
count are the row's proof; the verdict follows ([code C75](../../../docs/guides/code.md)).

A piece of `main` stays only citing that proof or a decision whose reason holds; **herdado** alone
takes it out. A brought part stays only if written that way from nothing; past a third of its lines
changed, it is written new. Its measure: lines brought and changed until the criteria pass, old
tests passing unchanged through the public door, session hours.

## How to work

- Start from the question a person asks and its premise, the step's
  [knowledge page](../../../docs/conhecimento/README.md), and each touched library's maintainers'
  skill ([stack](../../../docs/reference/stack.md)); read sources as [sources](references/sources.md)
  says.
- Per row, read together the closest reference traced end to end, what `main` has, and what was
  decided and why.
- Run what a verdict hinges on: the prototype, the old product for what it did, one reference where
  what a person sees changes ([screens](references/screens.md)). Record a library shape the code
  reads ([testing T26](../../../docs/guides/testing.md)).
- Find special cases ([lens](references/lens.md)); a one-way door gets a
  [proof](references/proof.md).
- Run pstack `architect`, at least two structurally distinct designs (founder, 2026-11-30).
  Recommend what you would write from zero and what of `main` it deletes; where references diverge,
  each option with its how.

## Guardrails

- No verdict, conflict or cost from reading alone when a run could settle it.
- Our own code, or a reference in another situation, never grounds a verdict.
- No theory to the founder: an open row names the platform test that closes it
  ([delivery L28](../../../docs/guides/delivery.md)).
- A reader that wrote none of it runs the verification pass before the report is final.

## Stop and ask

Through firstmate, with an example and a recommendation: a product choice, or references diverging
on what a person sees; a remendo with no cheap prototype; a guide rule the step needs that rests
only on "implemented so". A correct native solution stays against a guide (code C75).

## When it closes

When every cell holds at a pin and the coverage list holds. A study opened after the card's
approval reopens the card before any unit it touches builds.
