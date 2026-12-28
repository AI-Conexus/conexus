# Add a connector

The steps below build a connector in the pattern. Start from the template (step 1). For what it
lacks, copy the example [sources](sources.md) names for each need. A connector outside the step in
construction needs a card first (AGENTS.md; [delivery L1](../../../../docs/rules/delivery.md)).
A change to a connector in use first reads [changes](changes.md). The whole path is
[the factory](factory.md); these are its build steps.

## Before code

- The approved scope card ([factory](factory.md#the-scope-card-step-1)).
- `facts.json`, written by `connector-source` ([factory](factory.md#facts-step-2)), and the fit
  table with no open "stop".
- The source type, in [sources](sources.md). A way marked "not built" is a stop.
- The system's API documentation, one page per route you will read or write. Each operation cites
  its page, and a test can check the route against it, as `mercado-livre/docs.test.ts` does (online
  only, skipped in CI).
- The credential's class. Measure whether a second login or a renewal kills the first; otherwise it
  is `EXCLUSIVE` ([0077](../../../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md)).
- Whether answers carry amounts with decimals or integers past 2^53: then `numbers: 'EXACT'`.
- The kit pieces the system needs that the kit lacks ([gaps](gaps.md)). Each one goes on the card.

## The two gates

The work passes two gates in order (CF4 §6 of the Connector Foundation study, approved by the
founder on 2026-12-16). No body, no operation, in both: a marked one before gate 2, a
recording after it.

1. **Without real access.** The official documentation, with the link of each page; the source type
   ([sources](sources.md)); the folder from the template (step 1); a body for each answer the
   documentation shows, with invented values and marked as written from it (step 4); the conformance
   and the tests (step 8); the pull request, reviewed. It ends when `runConformance` is green against
   the double and the review approves.
2. **With authorized access.** The credential and environment the founder releases, a test account
   or a sandbox. `pnpm run connector-live <id> --at <reviewed commit> --keys <file> --out <folder>` logs
   in, takes each read to its second page, uses filters, copies tables, renews, disconnects. Give it each count from the system's screen (`--screen`), never the API's total,
   which passes the same filter. Then record each marked body from the real answer, values invented,
   in its own pull request, raw body out; a person reads the diff. Report each read
   equal, different or not proved (an empty account, no second page). No write, no address off the card, no value printed; a real write asks its own
   approval.

## Steps

1. **Make the folder** with `pnpm run new-connector <id> "<Name>"`. The id matches
   `^[a-z][a-z0-9-]{1,31}$` (`ConnectorId`). It copies `meu-sistema/`, an invented system that passes
   the conformance. `catalog.test.ts` lists each line
   that still holds an invented value, marked with a `.invalid` address: replace the value and put the
   provider's page in place of the marker. The template logs in by OAuth; for pasted fields, swap the
   login and the double as `sankhya/` does. Do step 9 now; with a Hub
   you already run ([run](../../../../docs/how-to/run-conexus.md)), restart it and open Dados, Fontes.
   Without one, go on.
2. **Declare the login.** `clientCredentials` for pasted fields, with its token request, token
   answer and logout; or `oauth2Code` with `app: { from: 'installation' }`, PKCE `S256`, the token
   path, `revoke` when the provider has one, and the `grant` and `app` refusal lists. Both take
   `credentialClass`. Each pasted field has a one-line `help.text` and an `https` `help.url`; a
   `revoke.path` names `{account}`. Cite the provider's page for each fact in a comment.
3. **Write the operations** under `<id>/operations/`, one file per subject, with an `index.ts` that
   passes them to `readsOf` in probe order (each read after the ones its `from` names) and exports
   `<id>Operations`, `<id>Reads` and `<id>Subjects`, as `mercado-livre/operations/index.ts` does.
   Operation ids match `^[a-z][a-zA-Z0-9]{1,39}$`, subject ids `^[a-z]+$`.
   `defineRoute` in `mercado-livre/operations/route.ts` keeps each read short. Each operation has:
   - an id in Portuguese, permanent once shipped ([live](../../../../docs/explanation/connectors/live.md));
   - a `summary` and a `label` in `pt-BR` and `en` (from card #2049 on; Portuguese only before),
     read by the agent in Portuguese and by **Testar** in the screen's language;
   - a Zod `input` that refuses what the provider would refuse, and `output`;
   - `request` with the kit's `get` or `post`, never a full URL;
   - `answer` that returns `Rows`, maps the provider's token-expiry answer to `TOKEN_EXPIRED` (the
     only failure the session renews on; `failedBy` makes a 401 `AUTH_REFUSED`), then turns every
     other non-2xx into the kit's failure with `failedBy`, keeping the provider's code and message
     in `Native`; a 2xx body never rides on a failure;
   - `idempotent: true` for a read, which the conformance checks;
   - `probe` and `from`, so the conformance can call it against the double;
   - `list` when it pages, which makes `callLimit` required on the connector.
4. **Record the shapes.** Every body the double sends ends up recorded from the real service, with
   values invented ([testing T29](../../../../docs/rules/testing.md),
   [security S40](../../../../docs/rules/security.md)). `pnpm run record-connector` records
   Mercado Livre only today: widen the `connector` it takes in `scripts/record-connector.ts`
   and add the system's cases beside its own. An OAuth system needs its own
   recording session, added to `scripts/record-connector.ts`. Keep
   refusals as `RecordedRefusal` entries in the definition's `refusals`. A library shape no recording
   holds stops the work (T26). Before gate 2, a body may be written from the facts and the
   provider's pages (T29). Each file says `"writtenFrom": "documentation"` or `"service"`, or the
   conformance refuses it; the double's `recordings` names the folder.
5. **Declare each write**, if any, with `defineOperation` and `class: 'write'`: `idempotent: false`,
   `uncertain`, `idOf`, and `fixed` for fields only the configurer fills
   ([0062](../../../../docs/decisions/connectors/0062-a-write-declares-its-provider-facts.md)). List it in
   `writes`, never in `operations`.
6. **Declare the connector** in `<id>/definition.ts` with `defineConnector`: id, name, `version`,
   `origin`, `auth`, `account` (`none`, or `reported` with the `who` read, OAuth only), `category`
   (a `CONNECTOR_CATEGORIES` key),
   `summary` in `pt-BR` and `en` (from card #2049 on), `logo` (the provider's square symbol, an SVG beside it), `numbers`,
   `perProject` (`one` or `many`), `callLimit` (`APP` or `ACCOUNT`, as the provider counts),
   `subjects`, `operations`, `readDoor` (built with `defineReadDoor`) when each company has its own
   tables, `writes`, `refusals`, `check` (one of `operations`, with no `from` and a probe that needs
   no earlier read) and `skill: { written: readSkill(...) }`. A connector that should appear in Dados
   also declares `tables`. First answer
   [what each table needs proved](lake.md#before-a-table-goes-to-the-lake);
   [lake](lake.md#what-a-connector-author-does-for-the-lake) says what a declaration needs and which
   credential copies today.
7. **Write the skill** in `<id>/skill/`: `SKILL.md` with frontmatter (`name: conexus-<id>`, a
   description that says when to read it) and `references/` with one part per subject. Write what
   the definition cannot say: how each route pages, its caps and windows, what each refusal means,
   where an id comes from, and how a number arrives. Never name a tool, never list the operations by
   id, and never promise a tool or screen that does not exist. `readSkill` needs `references/`, and
   the conformance keeps the whole skill under 500 lines. The kit adds the generated part.
8. **Write the double and the tests**, before the login and the reads: the conformance needs the
   double. `<id>/fake.ts` serves the recorded bodies on loopback as a `CredentialFake` or an
   `OAuthFake`, with invented keys; every list has two pages, and a test asks for the second. `<id>/<id>.test.ts` calls
   `runConformance(<connector>, <fake>())` and tests each operation through the kit's public
   functions, including each refusal.
9. **Register it.** Add it to `CONNECTORS` in `packages/connectors/src/index.ts`, the one
   registration. Two other lines only when needed. When apps read it, add its reads to the type
   `ConnectorReads` and its `perProject` to the value `PER_PROJECT`, both in
   `packages/connectors/src/calls.ts`. When a Hub test uses its double, export the double from
   `packages/connectors/src/testing.ts`, never from the index, which `index.test.ts` refuses.
10. **Give the installation its OAuth app**, for `oauth2Code`: one entry per connector (whether two
    share a provider app is the founder's choice), the key `<id>` with `clientId` and
    `clientSecret` in the JSON of the environment secret `HUB_CONNECTOR_APPS`, which each publish
    writes to the file `HUB_CONNECTOR_APPS_FILE` names
    ([0057](../../../../docs/decisions/connectors/0057-connections-by-oauth.md)). The founder holds the keys.
    The app registers the return address `{publicOrigin}/integrations/return`.
11. **Write the docs.** The card's reference table rows for each piece, with a remendo row's
    `docs/reference/boundaries.md` entry in the same commit; the release note when values change type for apps (a
    fraction arriving as text under `EXACT`).

## What needs no step

- **Roles.** The server's start hands `CONNECTORS` to the identity through `roleKit()`, which makes
  the connector's resource and operations. No migration.
- **Screens, the Assistant and the Builder.** They read `CONNECTORS` and the generated skill.
- **The wall.** `.dependency-cruiser.cjs` keeps the kit apart; a connector that imports the Hub
  fails `pnpm run deps`.

## Check it

Format with `pnpm exec biome format --write packages/connectors/src`: a new name can make a line too
long. `pnpm run connector-check <id> --base origin/main` has no red and no open question
([factory](factory.md#what-connector-check-says-steps-7-to-10)). The pull request says which gate it closes, and for a connector in use, its row of
[changes](changes.md) and what a running copy sees. Commit, then run `pnpm run check:local <the connector's test files> packages/connectors/src/catalog.test.ts`.
When the skill's frontmatter changed, update the request snapshots. Then open the pull request
([delivery](../../../../docs/rules/delivery.md)).
