# Delivery rules

A roadmap step's path from card to proof, after
[Google's engineering practices](https://google.github.io/eng-practices/) (CC BY 3.0),
[DORA's small batches](https://dora.dev/capabilities/), with RFC 2119 words per
[the delivery guide](../../docs/guides/delivery.md). [AGENTS.md](../../AGENTS.md) and its skills
own each stage's procedure.

## 1. Tracks and steps

- **L1.** Product work **must** go to the track owning its folders, **Dados**, **Agentes e
  Apps** or **Redesenho** (only the Hub's shell and pieces). The platform is maintenance, not a
  track: its defects follow L4 in the finding track. Once the contract file lands, Agentes e Apps
  reaches company data only through it, changed through an issue labelled `contrato`. A unit
  touching another track's file waits for its units on it. Study, scope and draft method changes, with no product code, can run beside construction. A dependent step waits and its card writes the dependency. A change
  [AGENTS.md](../../AGENTS.md) exempts from a card is not a step. [review]
- **L2.** A step **should** be usable within a few days, with about 4,000 changed code lines,
  tests and generated files excluded; split before build past that. [review]
- **L4.** A production defect **should** become an explicit fix at the queue's front, not hide in
  the next scope. [review]

## 2. Risk level and the card

- **L30.** Firstmate **must** class every card at intake, on its body's first line,
  `Risk: low` or `Risk: full`, by the files it will change. **Low** only when each is in:
  - `apps/web/`, except `AGENTS.md`, `index.html`, `vite.config.ts`, `package.json`, `src/routes/`,
    `src/{platform,lib}/{auth-client,auth-failures,hub,storage}.ts`,
    `src/{hub,features}/{access,apps,connectors,identity,model-accounts,network,operations,projects,queries,saved-queries,treatment,transformation}/`,
    and `src/{hub,features}/data/components/export-reads.tsx`;
  - `docs/` outside `docs/guides/`, `knowledge/`, `DESIGN.md`, `PRODUCT.md` or `README.md`.

  The list alone decides: any other or unknown file, or no `Risk:` line, makes it **full**. A
  build or review meeting such a file **must** stop until the card is full.

  Full keeps every step. Low risk takes a short issue (the founder's words, the screen test as
  acceptance, and the files,
  [conexus-align](../skills/conexus-align/SKILL.md)'s summary when mandatory), one L9 review approving its head, `ci`, `processo` and firstmate's
  merge on the founder's yes (L14); firstmate closes it: no study, cartão, unit, approval, QA or
  L17 proof. [review]

- **L5.** A card **must** be a GitHub issue on the Projects board, carried by no pull request. A
  full-risk card's body holds the cartão; each unit is a sub-issue. Tracks, the board's Trilha
  field, run in parallel; a milestone is when each track's part is ready. [review]
- **L6.** The founder **must** approve the cartão, screen texts included, in Portuguese. Firstmate
  records his words and date in a card comment, which also holds amendments, his mid-step
  decisions (no new approval) and the proof's line (L17); a later edit of the cartão or a unit is
  an amendment he approves again. Each product or architecture decision goes to him
  alone, with options. Firstmate decides reversible technical calls on every
  track, except L28, with evidence and undo, and words an approved text that passes a ceiling by a
  few words, saying so in its report; the founder keeps product, spend, security, table
  permissions, live
  use, merge words and his own decisions. Firstmate **must** write his other decisions on a track, dated and in his words, on the
  request's card that day. [review]
- **L7.** A unit **should** follow its card's folders and contract owners, declaring in the build
  report direct consequences of an approved contract or guard instead of stopping for a missing
  path. A change to visible behavior or scope returns to the card and founder. [review]
- **L28.** A piece departing from the references **must** go to the founder as a decision,
  researched in them first; what they leave open names the platform test that would close it.
  [review]

## 3. Build and review

- **L9.** A card (block) **must** be one pull request, or several only when each is independent of
  the others, all from `main`, never stacked. One commit per unit; a unit never spans two. Beside
  CI, one reviewer who built none of it reads each pull request at its exact head by
  [`conexus-review`](../skills/conexus-review/SKILL.md), and
  [re-reviews](../skills/conexus-review/references/rereview.md) a changed head. Before a screen
  card's last pull request merges, that review [compares it with the
  prototype](../skills/conexus-review/references/screen.md) and clicks each new control. A browser
  agent proves each pull request of a full-risk card on the local Hub ([testing
  T25](../../docs/guides/testing.md)). After a full-risk card's last pull request, one reviewer
  reads only the reference table ([code C75](../../docs/guides/code.md)) and the seams between its
  units. QA and review findings form one fix round: fronts sharing no file, one commit each, one
  pull request into `main`; a Bloqueia needing a contract the card lacks follows L7, then is one
  more front. Documents-only changes outside a card's units follow L20: check-docs and one reader
  once. [review]
- **L11.** Findings **should** cite evidence, file, line and broken rule; fixes address the cause
  and sweep its class through the diff. Each verdict asking for changes is a round; the third
  returns the card to the founder, whatever the cause (L27's light method: one re-review). An
  approval with open Fechamentos closes the review: they go on the closing list (L12), settled in
  the step's last pull request (L19); that pull request's own Fechamentos become one `next-card`
  issue. [review]
- **L12.** Findings **should** be classified by reachable cost, not preference. **Bloqueia** holds
  merge and says "Se for assim para produção, <quem> perde <o quê> quando <situação>"; without
  that, it is **Fechamento**. Bloqueia includes a security failure; lost data; a limit hit at the
  card's scale; a broken card contract; a hand-made piece on an undocumented API; a remendo
  without its run (code C75); a "must" test that cannot fail; two owners of one rule; a change
  `VISION.md` refuses, by its quoted line; red CI. Fechamento (wording, name, citation, guide
  amendment) goes on the closing list. **Issue futura** (outside scope, future scale with a
  written trigger, development tool) goes to a next-card or method issue. A trigger the step's use
  script or first live turn reaches is not future: it is Bloqueia unless the step proves it does
  not happen. With neither broken rule nor shown defect, it starts with `Nit:`, as Fechamento. On
  the border, a loss in the use script, screen test or operation is Bloqueia; a loss only after a
  later code change is Fechamento unless two owners can diverge. [review]
- **L29.** A pushed commit **must** pass `pnpm run check:local`, which reruns alone a step the
  memory guard kills; killed twice, it **may** go to CI, named in the pull request. [review]

## 4. Merge and proof

- **L13.** Each build pull request **must** enter `main` as one merge that keeps the commits. Firstmate
  merges it only with his yes, a review approving its head, green CI
  on a head up to date with `main`, and the browser agent's proof, or his word on one that lacked
  environment; merges of what he approved, reviewed and green, **may** share one yes. A proof's decision record carries documents
  only. [firstmate]
- **L14.** GitHub's `main` ruleset blocks deletion and force-push, and refuses a merge until `ci`
  and `processo` are green and the branch is up to date with `main`. Only firstmate **may** merge a
  card's pull request, any other only on a person's word, and only after both checks reported
  green on that exact commit. After the opening commit nobody **may** push to `main` directly.
  [`main` ruleset, firstmate, review]
- **L15.** CI **must** have one check, `ci`, that fails when a code job fails, is skipped or is
  cancelled, and a second, `processo`, that holds L20's gate. A CONFLICTING pull
  request starts no `pull_request` run, so it **must not** wait on CI. No paid or larger runner.
  [CI, review]
- **L16.** CI **must** list every new dependency in the pull request; the review asks whether one
  is on the list of expensive choices. [CI, review]
- **L17.** After a full-risk card's last merge, an agent that built none of it **must** prove it
  on `teste.conexus.fun` with the card's
  [use script](../skills/conexus-qa/SKILL.md#the-use-script), report on the card and put the
  result, version and address in the approval record (L6). Only a passed proof closes the card and unblocks a dependent step.
  While production is parked, only Reiniciar o Hub and Voltar atrás **may** run on it.
  Publishing, on his order only, is the merge of a pull request that changes only
  releases/note.md, whose first line names the version; Publish then creates the tag and the
  Release with the note on the merge commit and puts it live, in one run. It **may** leave at once:
  CI runs on no push to `main` (L14). Its names: `v0.N.0` for step N,
  `v0.N.P` for its fix, `v1.0.0` with the first company [0035]. A proof **must not** spend a name
  of this scheme; the card names the releases its proof creates. [CI for the names and the note
  alone, review]

## 5. Closing a step

- **L19.** Closing **should** fold into the step's last pull request, on every track: confirm acceptance tests,
  settle the Fechamentos and reviews' follow-ups, remove taken items from next-card issues, route
  each lesson by owner (product: a proposed `AGENTS.md` line; method: a guide change; both on the
  founder's word; operational: firstmate's notes; card-only: a card comment) and move each remendo
  row of the reference table into [boundaries](../../docs/reference/boundaries.md) with its package
  version. A
  milestone's end or a large rework runs [conexus-retro](../skills/conexus-retro/SKILL.md). Weekly,
  an agent that built none of the week's steps runs the [CI health review](../../docs/how-to/ci-health.md) and sends firstmate its
  findings. [review]
- **L20.** Skills and guides **must** change only in a step's closing, or in a documents-only
  method pull request, touching no product file (L1), with the founder's word, date and text in
  `.agents/references/metodo.md`; it may land any day. A new check **must** land in its own pull
  request before the step needing it, as native configuration first (Biome, TypeScript, knip,
  dependency-cruiser), a script only when none serves. A finding asking for a change waits in the
  method queue, an issue with the method label. [processo for skills and guides, review for checks]


## 7. Light method

- **L27.** After its first milestone, a full-risk Dados card **must** use the light method of
  [the pattern card](../skills/conexus-scope/references/pattern-card.md). Dados owns
  `packages/connectors/src/<provider>/` and its fakes, and a change to a shared contract
  (`packages/{hub-api,contracts}`, migrations, `knowledge/llms.txt`, guides) **must** be read by the Agentes e Apps track.
  [review]

