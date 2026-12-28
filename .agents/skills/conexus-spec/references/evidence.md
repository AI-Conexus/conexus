# Evidence in a spec

## Origin on every claim

`file:line` at a pin, an official doc with its date, a run's output, or the founder's word with its
date. Labels: **provado** (run here), **lido** (code at a pin), **documentado** (vendor docs,
dated), **herdado** (our own code or decision: it describes, never justifies), **hipótese**, **não
verificado**. A claim without an origin reaches no verdict, option or founder's page.

- An installed library is read in its `node_modules` package at the lockfile version: `dist/docs`
  first, then the maintainers' skill and Context7 at that version, then the code.
- A library's own products and open-source analogs are read at the shelf commit its manifest
  records; a closed product, in its official docs saved with their date.
- For a Mastra piece, ask Mastra's AI (mastra.ai docs chat) and quote its answers (founder,
  2026-12-01).
- A non-official source (leaked prompt, Kiro, Mitra, G4 OS) shows a shape, never a behavior to
  claim; no text from it enters the repository. Mitra and Kiro are read only from the saved studies.
- For the Builder and generated apps, references include the founder's saved Mitra study, Lovable,
  Base44, Cloudflare vibesdk, Dyad and Mastra Factory (founder, 2026-11-30). Data designs rest on
  Nekt, Databricks, Palantir and OmniGraph. The Builder rests on app and internal-tool builders; a
  data platform may inform it and is never its main basis.

Each reference names the situation it solves and carries one match label: **mesma situação** (both
questions of [code C75](../../../../docs/guides/code.md) answered yes, with `file:line` or a quoted
sentence), **situação diferente: <a diferença>** (shows a shape, never grounds a verdict) or **não
faz** (with where it was searched).

Trace the closest reference's code end to end before a verdict: entry, data shape at each hop, where
state lives, the library pieces called, how errors travel. Native wins until a run says otherwise: a
claim that the native path does not fit is settled by the smallest prototype outside the repository,
or it falls. "Decided before" or "only tested so" never outweighs the native.

Before the page is shown, reopen every cited line, quote and output: does the source say what the
cell claims? A row that fails is fixed or dropped with what rested on it.

## Design

- Only the records in `docs/decisions/` and `VISION.md` bind; a deleted page is history. A founder
  decision never falls alone: it goes back to him with the native how beside it (delivery L6).
- Each way of a choice says **como vai ser feito**: a real example of the stored record, where it
  lives and who writes it, the clicks, the output and the failure message (founder, 2026-11-24).
- A refactor maps the whole execution: per unit, the reference `file:line`, what leaves, what
  enters, and the check list.
- A limit a test finds critical is first suspected to be our implementation, the wrong framework or
  a badly built decision, before it is the stack's.
- Ask him no technical or premature question, such as pricing or limits of what does not exist.
- Look for special cases in the folders touched (`pnpm run cochange --folders <them>` shows what
  changes together): an `if` for one value, a parameter one caller uses, a `catch` that does not
  rethrow, a retry or wait, a disabled test. Each stays with its reason or leaves.

## The reference table

It lives in the card ([delivery L21](../../../../docs/guides/delivery.md)); the verdicts are
[code C75](../../../../docs/guides/code.md)'s. Count lines in `main` before and after: the goal is
the fewest that stay correct.

| Peça | Unidade | Hoje no main | Referência | Como a referência faz | Veredito | Prova, se não for nativo | Linhas, hoje e depois | Decidido antes, e se resiste | Decisão | Arquivo novo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| What a person sees, or the mechanism | U&lt;k&gt;, or "fica de fora" and why | `file:symbol`, or "nenhum" | `package@installed` or `repo@commit`, `file:line`, match label; "nenhuma faz" beside the search list | The traced flow in one line, each hop `file:line` **lido** | nativo, embrulhado (and what ours adds) or remendo | The prototype's command and output, or the decision record | Lines before, lines after | Earlier decisions with words, date, file and whether their basis holds; or "nada registrado" | His words and date, firstmate's with how to undo (delivery L6), or "não precisa" | Path |

Never one row for "o resto". When the step touches text the model reads (instructions, tool
descriptions, skills), each rule gets a row naming its owner today and after.

## A screen

1. Capture today's screen in every state a person reaches, at 1440 and 390 px, both themes. A screen
   whose design the step does not keep goes to the founder with the shot.
2. Study other apps with screenshots at 1280 and 390 px beside today's, then run
   [Impeccable](../../../../docs/reference/impeccable.md) `critique`, then two or three box layouts of
   different organisation.
3. Ask the `shape` phase 1 questions (what the screen is for, who arrives, what they do first, which
   states matter). The phase 3 summary is the card's screens part; `onboard` when the step has a
   first time.
4. **The parity sheet.** For each screen the step builds or changes, the card lists the approved
   prototype captures it follows, by file and prototype address (screen, state, 1366 and 390 px,
   light and dark), and under each the elements it draws. Each element names the unit that builds it,
   or says "fica de fora" with the founder's word or the card's decision. A path to the prototype's
   code is no substitute for its capture. A `DESIGN.md` line that contradicts an approved capture is
   rewritten in that unit.
5. A matrix cell that says "sem detalhe" or "não abre" for something the person sees carries the
   founder's word; without it the cell opens on what the tool keeps.
6. Piece before screen ([design V62](../../../../docs/guides/design.md)): the card lists the
   `components/` pieces each screen uses and the new ones, each with its reference row, showcase entry
   and `DESIGN.md` line in the unit of the screen that uses it.
7. Replace, never beside. A unit that rebuilds a screen deletes the old one, with the pieces, texts,
   routes and tests only it used, in the same commit. Measure what else they reach (search, knip) and
   copy it into the unit's radius.
