# The build brief

The instructions that start a build session: what firstmate writes and the builder follows.

## What the brief carries

1. **At the top, in at most 120 words, the goal and the done line.** The goal: the unit or group,
   the base commit and the branch. Done: each of the unit's criteria green by its test, `pnpm run
   check:local` passed, the group's checkpoint run. The card's "Pronto quando" block is the done line
   when the card has one; the brief points to it and writes none of its own.
2. **The verification and the stops**, beyond the skill's: the checkpoint's batch, one heavy process
   at a time; criterion against criterion or code, and a reference the builder could not open, are each
   a `needs-decision`. The stops to avoid: announcing the next step without doing it, and offering an
   alternative "se preferir".
3. **The package.** Two or three sub-issues grouped by radius, the `AGENTS.md` of
   the packages in that radius, the native doc each unit cites, and this skill; the worker does not
   search GitHub for context.
4. **The house rules by pointer.** "The method is the repository's; this brief does not repeat it":
   `AGENTS.md`, this skill and the card. A rule the brief restates drifts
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
