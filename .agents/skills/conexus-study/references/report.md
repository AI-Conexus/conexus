# The study report

Kept outside the repository ([delivery L21](../../../../docs/guides/delivery.md)); the card copies
its reference table, and a one-way door leaves a decision record. The founder's page fits one page;
the rest is evidence, each claim with `file:line`, the version or commit, and a short verbatim
snippet.

## The template

```markdown
# Study: step <n>, <name>

**Base**: `main` at <commit>. **Earlier studies used**: <which, and what this corrects>.

## 1. A página do fundador (Portuguese)

What a person will do and see at the end, with an example; what the references do, in plain words;
what we build and how many lines it leaves against today. Decisions only where they are really his
([delivery L6](../../../../docs/guides/delivery.md)): a product choice, references diverging on what
a person sees, a remendo with its run proof, or an earlier decision of his the native contradicts.
Each one lettered, with a recommendation and the native how in one plain line. Only a **mesma
situação** row says what a reference does here ([sources](sources.md)).

## 2. The question and its premise

Each question in one sentence; the premise as it arrived; whether it held, and the root cause if not.

## 3. The reference table

<the table below, one row per piece>

Searched: <where, with each analog's pin; set aside, with why>.

Verification pass ([sources](sources.md)): <the reader; rows checked, fixed, dropped, and what rested
on each dropped one>.

Options a guarantee rests on: <library and constructor, option, default at the installed version
with `file:line`, value to use and why, documentation warning>. Errors the library handles itself,
with the option that sends them to the central handler (code C50).

## 4. Recommendation

What to build, written from zero, what of `main` it deletes, and the line count before and after
with the command that counted. Where references diverge, every option with its how: native
primitives (`package@installed`: API, `file:line`), how the vendor's products do it (`file:line`),
and what we write ourselves and why. Rejected options with their reason. Every number with its
source.

For each brought part: the old file at the frozen commit, lines today, the lines its refactor will
change, the old decisions it carries with their basis, and whether it would be written this way
from nothing. Then every claim the card rests on, with its label, and every relay not reopened.

## 5. Not read, not run

What the coverage list leaves open, and why.

## 6. What a person saw

Only for a step with a screen: old and new side by side, per state ([screens](screens.md)).
```

## The reference table

The study fills every column but "Unidade" and "Arquivo novo", which the card adds; the verdicts
are [code C75](../../../../docs/guides/code.md)'s.

| Peça | Unidade | Hoje no main | Referência | Como a referência faz | Veredito | Prova, se não for nativo | Linhas, hoje e depois | Decidido antes, e se resiste | Decisão | Arquivo novo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| What a person sees, or the mechanism | U&lt;k&gt;, or "fica de fora" and why | `file:symbol`, or "nenhum" | `package@installed` or `repo@commit`, `file:line`, the situation and its match label ([sources](sources.md)); "nenhuma faz" beside the search list | The traced flow in one line (entry, shape, state, pieces, errors), each hop `file:line` **lido**; for a Mastra row, Mastra Code or Factory beside `node_modules` | nativo, embrulhado (and what ours adds) or remendo | The prototype's command and output, or the decision record when no library does the piece | Lines in `main` for the piece, lines after | Earlier decisions on the piece, the vision's line included, each with words, date, file and its basis; whether that basis holds at the installed version; or "nada registrado" | His words and date, firstmate's with how to undo it (delivery L6), or "não precisa" | Path |

Never one row for "o resto".

When the step touches text the model reads (agent instructions, mode instructions, tool
descriptions, skills), each rule gets a row naming its owner today and after. Criticise the
earlier decisions that put it there ([What weighs most](../SKILL.md#what-weighs-most)) against
Mastra Code's composition, which keeps base, host, project, model and mode prompts apart:
`@mastra/code-sdk` 1.21.0 (Mastra Code 0.50.3), `dist/agents/prompts/index.js:117-139`.

## The coverage list

The study closes when each box holds.

- [ ] Every departure from native proven by a run, its output beside the report.
- [ ] Every library claim from the installed version, the maintainers' skill loaded.
- [ ] Every built row traced in the closest reference's code, `file:line`, **lido**.
- [ ] Lines counted before and after for every row.
- [ ] The old product run for what it did; one reference run where behaviour changes.
- [ ] Every number and limit sourced, a reference's only from a **mesma situação** one, or dropped.
- [ ] The verification pass recorded; no dropped row still grounds a verdict, an option or the
  founder's page.
- [ ] Notes, clones, prototypes, captures and run outputs beside the report.

What each unit writes, in what order, its blast radius and its failure table are the card's work
([`conexus-scope`](../../conexus-scope/SKILL.md)).
