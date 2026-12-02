# Delivery guide

How a roadmap step moves from its card to the founder's use. This guide adapts
[Google's engineering practices](https://google.github.io/eng-practices/) (CC BY 3.0) and
[DORA's small-batch capability](https://dora.dev/capabilities/).
[AGENTS.md](../../AGENTS.md) and its skills own each stage's procedure.

In every guide, each rule uses [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119): **must** and
**must not** state a requirement; **should** and **should not** need a stated reason to break;
**may** is free choice. Brackets name the enforcing machine, "rule to write" for a promised check,
or "review": a Biome or GritQL mark names the exact rule that refuses the case, and a rule no tool
refuses in full also carries "review". Guidance does not authorize violating an approved contract,
product decision, security boundary or operational prohibition.

## 1. Tracks and steps

- **L1.** Product work **must** go to the track owning its folders, **Dados**, **Agentes e
  Apps** or **Redesenho** (only the Hub's shell and pieces). The platform is maintenance, not a track: a defect there follows L4 in the
  track that found it. Once the contract file lands, Agentes e Apps reaches company data
  only through it, changed through an issue labelled `contrato`. A unit touching another track's file waits for
  its units on it. Study, scope and a draft method change can run beside a step in construction without product code. A step that depends on another waits for it; the dependency is written in its card and shown by
  the track position on the board. A small change that
  [AGENTS.md](../../AGENTS.md) exempts from a card is not a step. [review]
- **L2.** A step **should** be usable within a few days, with about 4,000 changed code lines excluding
  tests/generated files; split before build past that budget.
  [review]
- **L4.** A production defect **should** become an explicit fix at the queue's front rather than
  hide in the next scope. [review]

## 2. The card

- **L5.** A card **must** be a GitHub issue on the Projects board: its body holds the cartão, each
  unit is a sub-issue, and no pull request carries it. `docs/steps/` keeps only cards approved
  before the board; a track's page in `docs/steps/trilhas/` is not a card. [review]
- **L6.** The founder **must** approve the cartão in Portuguese, with his words and the date,
  recorded by firstmate as a comment on the card; an edit of the cartão or of a unit afterwards is
  an amendment he approves again. A card approved before the board keeps its approval file in
  `docs/approvals/`, named as its page, and stays valid. The same record holds amendments, his
  mid-step decisions (no new approval) and the use line. Firstmate decides a reversible technical
  call on every track, except L28, with its evidence and how to undo it, and picks the wording when
  an approved text passes a ceiling by a few words, saying so in its report; the founder keeps product,
  spend, security, table permissions, live use, merge words and his own decisions. Firstmate
  **must** write his other decisions on a track the same day, with words and date, on the track's
  page in `docs/steps/trilhas/` or `docs/approvals/fora-de-uma-etapa.md`. [processo, review]
- **L7.** A unit **should** follow its card's folders and contract owners, declaring direct
  consequences of an approved contract/guard in the build report rather than stopping for a missing
  path. A change to visible behavior or scope returns to the card and founder.  
  [review]
- **L28.** A piece departing from the references **must** go to the founder as a decision,
  researched in them first; what they leave open names the platform test that would close it.
  [review]

## 3. Build and review

- **L9.** Review **should** follow the approved protocol. The build groups units into the fewest pull
  requests L2 allows, usually two or three, one commit per unit; a unit never spans two. Beside CI, one Opus reviewer who built none of it reads each pull
  request at its exact head by [`conexus-review`](../../.agents/skills/conexus-review/SKILL.md); a
  changed head is re-reviewed ([re-review](../../.agents/skills/conexus-review/references/rereview.md)). A browser agent (`agent-browser`) proves each pull request
  of a card's units ([testing T25](testing.md)), on the local Hub until the test Hub exists; the
  founder proves the whole card. When the last pull request is in, one reviewer reads only the
  reference table ([code C75](code.md)) and the seams between pull requests. QA and review findings
  form one fix round: fronts that share no file, one commit each, one pull request into `main`; a
  Bloqueia that needs a contract the card lacks follows L7, then is one more front with its own
  re-review, which one reader checks. Documents-only changes outside a card's units follow L20: check-docs and one reader once.
  [review]
- **L11.** Findings **should** cite evidence, file, line and broken rule; fixes address the cause
  and sweep its class through the whole diff. A round is each verdict asking for changes, the first included; the third
  returns the card to the founder, whatever the cause (L27's light method: one re-review).
  An approval with open Fechamentos closes the review, no new round: they go on the closing list
  (L12), settled in the step's last pull request (L19); that request's own become one board
  issue for next card. [review]
- **L12.** Findings **should** be classified by reachable cost, not preference. **Bloqueia** holds
  merge and says "Se for assim para produção, <quem> perde <o quê> quando <situação>"; without that,
  the finding is **Fechamento**. Bloqueia includes a security failure; lost data; a limit hit at the
  card's scale; a break of the card's contract; a hand-made piece on an undocumented API; a
  remendo without its run (code C75); a "must" test that cannot fail; two owners of one rule; a
  change `VISION.md` refuses, by its quoted line; red CI. Fechamento (wording, name, citation,
  guide amendment) goes on the closing list. **Issue futura** (outside scope, future scale with a
  written trigger, development tool) goes to a next-card or method issue. A trigger
  the step's use script or its first live turn reaches is not future: that finding is Bloqueia
  unless the step proves it does not happen. With neither broken rule nor shown defect, start with
  `Nit:`, as Fechamento. On the border, a loss in the use script or operation is Bloqueia; a loss only after a later code change is Fechamento unless two owners
  can diverge. [review]
- **L29.** A pushed commit **must** pass `npm run check:local`, which reruns alone a step the memory
  guard kills; killed twice, it **may** go to CI, named in the pull request. The full typecheck
  and suites are CI's (L15). [review]

## 4. Merge and use

- **L13.** Each build pull request **must** enter `main` as one merge that keeps the commits, after
  its review approves the same commit and CI is green. In a founder-approved card, firstmate's merge
  script merges a pull request that has the approved review at its head, green CI on a head up to
  date with `main`, and the browser agent's proof; the founder's word covers the card's units. A
  proof's decision record carries documents only. [firstmate's merge script]
- **L14.** GitHub's `main` ruleset blocks deletion and force-push, and refuses a merge until `ci` and
  `processo` are green and the branch is up to date with `main`. Nobody but firstmate **may** merge into
  `main`, and only after both checks reported green on that exact commit. After the opening commit nobody **may** push to `main` directly.
  [`main` ruleset, firstmate's merge script, review]
- **L15.** CI **must** have one check, `ci`, that fails when any job of the code fails, is skipped or is cancelled. A second check, `processo`, always present, holds the gates of L6 and L20.
  A pull request **must not** wait on CI while CONFLICTING: it starts no `pull_request` run.
  [CI, review]
- **L16.** CI **must** list every new dependency in the pull request, and the review asks whether one
  is on the list of expensive choices. [CI, review]
- **L17.** After the merge, the step **must** run on `teste.conexus.fun`, checked there by firstmate item by item
  through the card's use script before the founder is told, then used by him through it. His words, the date and the
  address go in the card's approval record (L6), and only then **may** a step that depends on it start.
  Publishing, on his order only, is the merge of a pull request that changes only releases/note.md, whose first line
  names the version; Publish then creates the tag and the Release with the note on the merge commit and puts it live,
  in one run. It **may** leave at once when the green run of the merged head, its suites run, tested
  `main`'s tip at the merge as the base of its test merge; if `main` moved, it waits for green CI on `main`.
  Its names: `v0.N.0` for step N, `v0.N.P` for a fix of
  it, `v1.0.0` with the first company [0035]. A proof **must not** spend a name of this scheme; the card names the
  releases its proof creates. Failed use leaves the step open for a fix. [CI for the names and the note alone,
  firstmate's publish step for the wait]

## 5. Closing a step

- **L19.** Closing **should** fold into the step's last pull request, on every track: confirm acceptance tests, settle the Fechamento list,
  the founder's text review and the reviews' follow-ups, remove taken items from next-card issues, route each lesson by owner (product: a proposed `AGENTS.md` line; method: a guide change; both on the founder's word; operational: firstmate's notes; card-only: a card comment),
  move each remendo row of the reference table into [boundaries](../reference/boundaries.md) with
  its package version; the card closes with the use line, after the use (L17). Each week, an agent
  that built none of the week's steps runs the [CI health review](../how-to/ci-health.md) and sends
  firstmate its findings. [review]
- **L20.** Skills and guides **must** change only in a step's closing, or in a documents-only
  pull request of method changes, one that touches no product file (L1), with the founder's word,
  its date and text, in `docs/approvals/metodo.md`; it may land any day, a step in flight included.
  A new check **must** land in a pull request of its own before the step that needs
  it, as native configuration first (Biome, TypeScript, knip, dependency-cruiser), a script only
  when none serves. A finding that asks for a change waits in the method queue, an issue with the
  method label. [processo for skills and guides, review for checks]

## 6. What the repository keeps

- **L21.** The repository **must** keep only what changes what the next agent does: the use line in
  the card's approval record (L6), a proof's criterion and result in its decision record, a learned rule in its
  guide, the study's reference table in the card; and, in `knowledge/`, one page per subject that describes what `main` holds, written in the pull request that brings the code it names or the next one, never for code that is not in `main`. Study reports and proofs stay in `conexus-estudos`, at `estudos/<folder>/`; what
  only proves a stage was done stays in the pull request. The site publishes only what `PUBLISHED` in `site/docusaurus.config.mjs` names; the rest of `docs/` is for agents and the team, read on GitHub. [check-docs]
- **L23.** What a person uses or decides **should** be in Portuguese: README, roadmap, cards,
  founder's page, operational how-tos and all visible text, accessible names and placeholders,
  with Brazilian presentation of dates/numbers. AGENTS.md, guides, architecture, decisions, skills,
  `knowledge/` and other how-tos stay in English. [review]
- **L24.** A file in `docs/` or `.agents/skills/` **must** have a line in `docs/index.md` and stay
  under its ceiling below, when it has one; links **must** resolve; rule identifiers **must** be
  unique and every cited one exist; a rule **must** live in one file; retired process names **must
  not** appear. They are: wave, N0 to N5, receipts, Factory as the old review robot, Codex review,
  `conexus-spec`, `conexus-prove`, `conexus-development`, dossier; they appear nowhere else. A card's
  words outside the founder's page, divided by its units, stay under 2,500; L21 guards the page and
  `docs/approvals/`. A page in `knowledge/` **must** carry `title`, `description`, `packages` and
  `code`, each path existing; `knowledge/llms.txt` is generated. A decision record **must** carry on its third line `Status:` and whether the decision stands, with or without a recorded founder word: `Accepted`, `Proposed`, `Superseded by [NNNN]`, or `Accepted (<scope>); Proposed (<scope>)`; the line is not counted in its ceiling. [check-docs, review]

| File | Ceiling, in words |
| --- | ---: |
| `AGENTS.md` | 400 |
| `VISION.md` | 1,600 |
| `docs/index.md` | 500 |
| `docs/roadmap.md` | 1,600 |
| `docs/approvals/*.md` | none (L21) |
| `docs/architecture.md` | 2,500 |
| `docs/guides/code.md` | 3,500 |
| `docs/guides/security.md` | 3,000 |
| `docs/guides/data.md`, `design.md` | 2,500 |
| `docs/guides/testing.md`, `web.md` | 2,000 |
| `docs/guides/delivery.md` | 2,300 |
| `docs/decisions/*.md` | 350 |
| A card, in its GitHub body and `docs/steps/*.md` | 2,500 per unit (review), none (L21) on the founder's page |
| `docs/how-to/*.md` | 800 |
| `docs/reference/*.md` | none: one short entry per piece or mechanism |
| `.agents/skills/*/SKILL.md`, body | 1,000 |
| `.agents/skills/*/references/*.md` | 1,500 |
| `knowledge/**/*.md` | 1,500 |

## 7. The light method

- **L27.** After its first milestone, the Dados track **must** use the light method of
  [the pattern card](../../.agents/skills/conexus-scope/references/pattern-card.md): a card from
  that template (2,000 words at most), one Opus unit review, one re-review at most, one step review
  with QA for screens. Dados owns
  `packages/connectors/src/<provider>/` and its fakes, and a change to a shared contract
  (`packages/hub-api`, migrations, `docs/index.md`, guides) **must** be read by the Agentes e Apps track.
  [review]

## 8. Git

- **L26.** Work and commits belonging to others **should** be preserved; this never permits
  reset, clean, stash, force-push or discarding another's work.
  [review]
