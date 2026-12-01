# The build brief

The instructions that start a build session: what firstmate writes and the builder follows. The
failure this prevents: in the G3 of Registro e conformidade, the session whose brief said "no local
typecheck" left a top commit that did not compile, its one Bloqueia in two blind reviews; the
session with this brief left every commit green, in less time and fewer tokens, with one stop
against three. One pair, under unequal conditions; the one clear difference, the typecheck, came
from the instruction.

## What the brief carries

1. **At the top, in at most 120 words, the goal and the done line.** The goal: the unit or group,
   the base commit and the branch. Done: each of the unit's criteria green by its test, `npm run
   check:local` passed (step 7), the group's checkpoint run. The card's "Pronto quando" block is the done line
   when the card has one; the brief points to it and writes none of its own.
2. **The verification it may run.** `npm run check:local` on each commit before its push
   (step 7) and the checkpoint's batch, one heavy process at a time.
3. **The named stops.** Criterion against criterion, criterion against the code, a shape outside
   the contract, and a reference the builder could not open are each a `needs-decision` with the
   evidence ("Stop and ask"), never a choice made in the code. The stops to avoid: announcing the
   next step without doing it, and offering an alternative "se preferir".
4. **The package and the task list.** Two or three sub-issues grouped by radius, the `AGENTS.md` of
   the packages in that radius, the native doc each unit cites, and this skill; the worker does not
   search GitHub for context. The brief asks for a task list kept current (done and left, each
   turn), and carries the line: do not special-case code to pass a test; an independent reviewer
   will read it.
5. **The house rules by pointer.** "The method is the repository's; this brief does not repeat it":
   `AGENTS.md`, this skill, the card and pstack `poteto-mode`. A rule the brief restates drifts
   from its guide.

## The references

- Claude's prompting guide,
  https://platform.claude.com/docs/pt-BR/build-with-claude/prompt-engineering/claude-prompting-best-practices,
  read 2026-11-17: "Seja claro e direto" (the goal, the format and the constraints, for a reader
  without context); "Fluxos de trabalho em múltiplas janelas de contexto", items 2 and 5 (tests
  tracked in a structured file such as `tests.json`; tools that verify without a person); "Melhores
  práticas de gerenciamento de estado" (structured state, free-form progress notes, git).
- The Opus 5.5 page of the same guide, `prompting-claude-opus-5-5`, read 2026-11-17: in an
  autonomous run, a checklist the model updates, since a turn that ends in text is a report and
  not proof of completion; name the early stops to avoid and the stops wanted.
