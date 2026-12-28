# The review checklist

Apply each line to connector work beside [`conexus-review`](../../conexus-review/SKILL.md). A line
that fails is a finding with its file and line; the review skill labels it.

## One source

- No provider name, route, field, error code or limit outside `packages/connectors` (S36). Search
  the diff's Hub, web and prompt files for the connector id and its codes.
- No Python, card or prompt redeclares a system the kit declares
  ([0074](../../../../docs/decisions/lakehouse/0074-python-for-extraction-in-apps-extraction.md)).
- No Nango or other connector platform package or call
  ([0069](../../../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md)).

## The facts and the scope

- The connector's folder holds `facts.json`, and `connector-check` in CI shows no red and no open
  question. Read each "not checked" line; for facts stated by the agent, open the excerpt.
- `pnpm run connector-source <id> --check` says `unchanged`: `connector-check` does not see a fact
  edited by hand.
- Each `answers` entry has a reason that holds. `hides-no-row` needs the provider's words, and a doubt
  is `gate-2`.
- `origins` are the scope card's addresses, and the columns with personal data are the ones the
  founder kept there.
- A defect this review finds that `connector-check` could have found is a finding against the check
  too.

## The contract

- A changed public contract (an id, an input schema, a paging kind, an output, the login, a table
  declaration) raised the version. Read by hand each changed output that is built by code.
- Past gate 2 every recording says `"writtenFrom": "service"`.
- No operation id renamed and no change to `{ linhas, temMais }`: the five places in
  [live](../../../../docs/explanation/connectors/live.md) still read the same ids, and today's tests pass without changing what they expect.
- New ids are Portuguese and named as the system's users say them.

## The definition and the login

- `credentialClass` is `EXCLUSIVE` unless a measurement in the PR or a decision proves `SHAREABLE`.
- An OAuth login has PKCE `S256`, the `grant` and `app` refusal lists, and `revoke` when the
  provider documents one; each fact cites the provider's page.
- `numbers` is `EXACT` when answers carry fractions or large integers; the PR and the release note
  say that such values reach apps as text.
- `callLimit` says where the provider counts, by app or by account, with the page that says so.
- The logo is the provider's square symbol and passes `logoProblems`.

## Each operation

- `request` builds only a path and query on the fixed origin, through the kit's helpers.
- `answer` turns every non-2xx into a kit failure with the provider's code and message, and never
  carries a 2xx body on a failure.
- The `output` reads only fields a recording holds. Find the recording for each shape the tests
  feed; a typed shape is a finding (T29). Before gate 2 a body marked `documentation` counts.
- A list read declares `list`, and the conformance walks every page of the double once.
- `summary` and `label` are Portuguese and say what the read returns, its page cap and window.

## Each write

- Declared in `writes`, with `uncertain`, `idOf` and `fixed`
  ([0062](../../../../docs/decisions/connectors/0062-a-write-declares-its-provider-facts.md)), never
  idempotent, never retried.
- The Hub learns nothing of the provider from it: no Hub branch on its id or code.
- An agent tool that writes follows [the skill](../SKILL.md), "Approval of a write tool".

## Each lake table

- The PR answers the [four questions](lake.md#before-a-table-goes-to-the-lake) for each table, with
  the link to the system's document. A client's base counts only as a measurement.
- Each table names its read mode, its delete strategy and, for a `CHANGED` table, whether the count
  found any row with an empty change date ([sync strategies](sync-strategies.md)). The pull request
  says it in words; counts and shares from a company's base stay outside the repository (S40).
- The table checks of `runConformance` ran, and `packages/connectors/src/tables-fixture.ts` changed
  when the discovery did ([tables](tables.md)).

## The skill

- The written part names no tool (`<connector>_<operation>`) and does not list operations by bare
  id. The load-time check only catches the prefixed name, so read the text: the Mercado Livre
  review found a list by bare id that passed every test.
- It promises no tool, screen or copy that does not exist today. The Mercado Livre review found a
  line telling the agent to propose a copy after that tool had left.
- It keeps the comments and facts that hold a reason the code cannot show (a founder's word, a
  provider page, a security rule).

## The double and the tests

- Every body the double sends is a recording or, before gate 2, a body marked `documentation`, and
  one written in the double's own code needs its reason. Values are invented; no real name, document number,
  token or company data (S40).
- `runConformance` runs for the connector, and every recorded refusal is read.
- A change to a connector in use cites its row of [changes](changes.md), and the pull request says
  what a running copy sees; a row that says "stop and ask" has its answer on the card.
- Each new kit line has a hand mutation that turns a test red (T27). The conformance cases that
  cannot fail count as no proof.
- The app SDK's declaration test and the model request snapshots ran when types or the skill's
  frontmatter changed ([live](../../../../docs/explanation/connectors/live.md)).

## The references

- Each kit piece the PR adds or changes names its reference at a commit and line, and says "same
  situation" or names the difference ([kit](../../../../docs/explanation/connectors/kit.md)). A piece no reference has is a remendo with its
  `docs/reference/boundaries.md` entry, and a departure goes to the founder (delivery L28).
- A new kit piece is named for no provider and serves the next connector too ([gaps](gaps.md)).
- A card that builds a piece the guide marks "not built" changes that line ([sources](sources.md),
  [gaps](gaps.md), [tables](tables.md)) in the same pull request.
- No line exists only because the old code had it: no guard against a shape nothing uses, no
  leftover queue, no kept compatibility beyond the five-place contract.
