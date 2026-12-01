# The study report

Kept outside the repository ([delivery L21](../../../../docs/guides/delivery.md)); the cartão copies
its reference table, and a one-way door leaves a decision record. Each claim carries its origin:
`file:line` with the version or commit and a short verbatim snippet, an official doc with its date,
or the founder's word with its date.

## The template

```markdown
# Study: card #<n>, <name>

**Base**: `main` at <commit>. **Earlier studies used**: <which, and what this corrects>.

## 1. The problem as behaviour

What a person sees and what they should see, with an example; the cause in the current code,
`file:line`. In Portuguese for the founder; the premise as it arrived, and whether it held.

## 2. What `main` already has

`file:line` per piece, and whether it works (run) or only exists.

## 3. The native table

<the table below, one row per piece>

Searched: <where, with each analog's pin; set aside, with why>. Options a guarantee rests on:
<library, option, default at the installed version with `file:line`, value to use and why>. Errors
the library handles itself, with the option that sends them to the central handler (code C50).

## 4. The earlier decisions of the area

<each: its words, date and file; holds, went stale or contradicts the native; the basis and whether
it holds at the installed version. A decision of the founder that the native contradicts becomes a
question in part 6.>

## 5. Two really different ways

Each with its how: native primitives (`package@installed`: API, `file:line`), how the references do
it (`file:line`), what we write and why. The recommended one: written from zero, what of `main` it
deletes, lines before and after with the command that counted. Rejected way and its reason. A
brought part stays only if written that way from nothing; past a third of its lines changed, it
is written new. For each: the old file at the frozen commit, lines today, lines its refactor
changes, and its measure: lines brought and changed until the criteria pass, old tests passing
unchanged through the public door, session hours.

## 6. The contract for the cartão

The screen test that proves it done, the blast radius, what stays out, the founder's questions
(each lettered, with a recommendation and the native how in one line), and a screen's old and new
states side by side ([screens](screens.md)).

## Self-check

Rows reopened, fixed and dropped; what the coverage list leaves open, and why.
```

## The reference table

This is part 3. The study fills every column but "Unidade" and "Arquivo novo", which the cartão adds; the verdicts
are [code C75](../../../../docs/guides/code.md)'s.

| Peça | Unidade | Hoje no main | Referência | Como a referência faz | Veredito | Prova, se não for nativo | Linhas, hoje e depois | Decidido antes, e se resiste | Decisão | Arquivo novo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| What a person sees, or the mechanism | U&lt;k&gt;, or "fica de fora" and why | `file:symbol`, or "nenhum" | `package@installed` or `repo@commit`, `file:line`, the situation and its match label ([sources](sources.md)); "nenhuma faz" beside the search list | The traced flow in one line (entry, shape, state, pieces, errors), each hop `file:line` **lido**; for a Mastra row, Mastra Code or Factory beside `node_modules` | nativo, embrulhado (and what ours adds) or remendo | The prototype's command and output, or the decision record when no library does the piece | Lines in `main` for the piece, lines after | Earlier decisions on the piece, the vision's line included, each with words, date, file and its basis; whether that basis holds at the installed version; or "nada registrado" | His words and date, firstmate's with how to undo it (delivery L6), or "não precisa" | Path |

Never one row for "o resto".

When the step touches text the model reads (agent instructions, mode instructions, tool
descriptions, skills), each rule gets a row naming its owner today and after. Criticise the
earlier decisions that put it there (part 4) against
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
- [ ] The self-check recorded; no dropped row still grounds a verdict, an option or the
  founder's page.
- [ ] Notes, clones, prototypes, captures and run outputs beside the report.

What each unit writes, in what order and its failure table are the cartão's work
([`conexus-scope`](../../conexus-scope/SKILL.md)).
