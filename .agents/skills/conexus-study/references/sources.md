# Reading sources

The failures this prevents: Mastra 1.69 cited for a 1.78 pin; Conexus OS read at a checkout's HEAD
instead of its frozen commit; lines cited from clones that vanished with a worktree; our own code
taken as a reference; a warning that sat on an option's reference page, never in the overview; a
reference read in another situation cited as ours (Airbyte's database discover cited for every
connector kind).

## Where each source is read

- **An installed library**: its `node_modules` package at the lockfile version: `dist/docs` first,
  then the maintainers' skill and Context7 at that version, then the code; a source map holds the
  source when only `dist` ships. A claim about our version comes only from here. For each option a
  step turns on, `grep` its name in the installed `dist` to see what else it switches on.
- **A library's own products** (Mastra Code, Factory, templates): the reference shelf's checkout at
  the tag of our pin. If the shelf trails the pin, say so and read behaviour from `node_modules`.
- **Conexus OS**: only `git show e0353c36:<path>`, or an extraction of that commit.
- **An open-source analog**: the shelf, at the commit its manifest records. Clone a missing one
  there, never inside a task worktree, and add its manifest line.
- **A closed product**: its official docs, each page saved with its date beside the report,
  labelled **documentado**: they say what a product claims, not what it does.
- **A non-official source** (a leaked system prompt, Kiro, Mitra, G4 OS): **não oficial**. It shows
  a shape, never a behavior to claim; a remendo row never rests on it alone, and no text from it
  enters the repository.
- **Mastra's AI**, for every Mastra piece (founder, 2026-11-30): before the plan, ask the AI chat on
  Mastra's documentation site (mastra.ai) for the native way, and quote its answers in the study.

For the Builder and generated apps, references always include the founder's saved Mitra study (on
the reference shelf, as its manifest records), Lovable, Base44, Cloudflare vibesdk, Dyad and Mastra
Factory (founder, 2026-11-30). Each keeps the label of its kind above.

The report's search line says how each source was read (code, docs, run) and how much of it; a
"nenhuma faz" counts only beside it.

## The trace of a built row

The closest reference's code read end to end, not its page or a summary: the entry (route, tool,
hook), the data shape at each hop, where state lives, the library pieces called, and how errors
travel, each with `file:line` at the pin, **lido**. A row whose cell is relay, documentado or
"nenhuma faz" without the search list, while the code exists, goes back to research.

## Labels

Every claim carries one: **provado** (run here), **lido** (code at a pin, `file:line`),
**documentado** (vendor docs, dated), **herdado** (our own code or decision: it describes, never
justifies), **hipótese**, **não verificado**. A claim that the native path does not fit is
**hipótese** until a run makes it **provado**.

## The situation

Each reference names the situation it solves (what input, which user, what trigger) and carries one
match label:

- **mesma situação**: the `file:line` **lido**, or the docs URL and the quoted sentence, and both
  questions of [code C75](../../../../docs/guides/code.md) answered yes.
- **situação diferente: <a diferença>**: it shows a shape, never grounds a verdict, an option or a
  recommendation, and the founder's page never says "a referência faz" for it.
- **não faz**: with where it was searched.

A claim with no `file:line` and no quoted sentence is **não verificado** and never reaches the
founder's page or an option table.

## Readers

A reader gets one source and fixed questions. The author reopens its lines before they enter the
report, or carries them as **relay**, never on the founder's page.

## The verification pass

A reader that wrote none of the report gets the rows that ground a verdict, an option or the
founder's page, and nothing else from the author. For each it reopens every cited `file:line`,
docs quote and prototype output, and answers: does the source say what the cell claims; is the
situation label right; does a native path, a same-situation reference or a decision whose reason
holds contradict the row? A row that fails is fixed and checked again, or dropped with what rested
on it. The report records the reader and the rows checked, fixed and dropped.
