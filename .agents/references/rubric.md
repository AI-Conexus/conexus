# The code rubric

The standing test for clean code, architecture and system design, adopted by the founder on
2026-12-24 (`metodo.md`). It swaps each of those words for a question two readers answer the same
way: a number with a limit, a command, or a yes or no. The rules stay in the guides; an item here
adds the test and one example of each answer.

## How to use it

- A claim about code quality, in an analysis, a review or a criticism, **cites an item and its test
  letter** (`R6`, `R8.b`) or a guide's rule. With neither, and no shown defect, it is a `Nit:`.
- A broken item is labelled by [delivery L12](delivery.md), by the cost it has, like any finding.
- The author checks the diff against it before delivering; the reviewer cites it in the verdict.
- "Enforced by" names who asks. Where a tool asks, its configuration owns the ceiling and the
  exceptions; where it does not, the reviewer answers the test.
- The `R` numbers are this file's items, not the guides' rules.

## Sources

`C`, `T` and `W` rules are those of [code](../../docs/guides/code.md),
[testing](../../docs/guides/testing.md) and [web](../../docs/guides/web.md). The pstack principles
are named by their skill. **The books and articles are cited from memory, by name and chapter, and
were not reread or checked.** They show that an item is common engineering practice; no test depends
on them.

## R1. A function does one thing, and its signature says which

Rules C18, C19, C77; minimize-reader-load. From memory: Martin, *Clean Code*, ch. 3; Ousterhout,
*A Philosophy of Software Design*, ch. 9; Campbell, *Cognitive Complexity* (SonarSource, 2018).

- a. Cognitive complexity of 15 or less.
- b. 60 lines or fewer.
- c. No boolean or mode parameter picks between two behaviours: is there an `if` on the parameter
  whose branches do different work? Yes fails.
- d. Two positional parameters of the same primitive type become an object (C19): does swapping the
  two arguments compile? Yes fails.

Passes: `apps/server/src/platform/capped-text.ts`, `cappedBytes`: one job, two parameters of
different types, no flag. Fails: `apps/server/src/harness/model-accounts/subscription-store.ts`,
`subscriptionAccess` (a, above 15; c, `force` changes the path, and the body holds both the renewal
and the wait for another caller's); `apps/server/src/platform/aws-names.ts`, `templateUrl`, three
strings in a row (d).

Enforced by: Biome for a and b (`pnpm run quality` for the functions a change touches); c and d, the
reviewer, who decides whether a parameter is a mode or data.

## R2. A type has the domain's shape and admits no invalid state

Rules C21, C22, C23, C24; type-system-discipline, model-the-domain. From memory: Minsky, "Effective
ML" (2011); King, "Parse, don't validate" (2019); Evans, *Domain-Driven Design*, ch. 5.

- a. No `any`, no `!`, no `as` other than `as const`.
- b. An id that crosses a function is a branded type, never `string` (C23).
- c. In a type with a discriminant, no sibling field is null because of the discriminant's value: is
  there a value of it for which the field never has data? Yes fails: the field belongs to the variant.
- d. No sentinel (`''`, `0`, `'unknown'`) stands for absence (C22).

Passes: `apps/server/src/hub/runs/launch.ts`, `Launched`: each outcome is a variant;
`apps/web/src/hub/connectors/utils/link-flow.ts`, `Stage`. Fails:
`apps/web/src/hub/copies/components/table-page-view.ts`, `TableView`: `layer` sits beside `bronze`
and `treated`, each nullable, so a Bronze layer with a null `bronze` can be written (c);
`apps/server/src/platform/aws-names.ts`, `runResultKey`, two ids as `string` (b).

Enforced by: Biome for a; GritQL C23 for b in server code; c and d, the reviewer.

## R3. Data from outside is read once, at the boundary

Rules C14, C27, C31; boundary-discipline. From memory: King, "Parse, don't validate". Fastify's
"Validation and Serialization" and TanStack Router's `validateSearch`, not reread.

- a. Every read from outside (request, raw SQL row, environment variable, vendor reply, file, command
  line argument, `postMessage`, model output) goes through a schema's `parse` or `safeParse` in the
  function that receives it.
- b. Past the boundary there is no `typeof x ===`, `Object(x).field` or `?.` on a value its type says
  exists.
- c. A route handler holds no SQL, transaction or `catch` (C14).

Passes: `apps/server/src/first-person-arguments.ts`: `parseArgs`, then a Zod schema, then typed.
Fails: `apps/extraction/src/conexus_extraction/database_tap.py`: in the failure path, `json.loads`
then `config["result_path"]` with no parse (a).

Enforced by: GritQL C27 for `JSON.parse` and `.json()` in TypeScript; Python, b and c, the reviewer.

## R4. A module has one reason to change and hides more than it shows

Rule C13; minimize-reader-load, model-the-domain. From memory: Parnas, "On the Criteria To Be Used in
Decomposing Systems into Modules" (1972); Ousterhout, ch. 4, 5 and 7; Martin, *Clean Architecture*,
ch. 7.

- a. A file's name says its subject: no `-more`, `-parts`, `-rest`, `-2`, `utils`, `helpers`,
  `common`.
- b. No exported function whose body is one call that passes its own parameters on.
- c. A module's door (`public.ts` today, `index.ts` in decision 0095's layout) only re-exports and
  assembles: no SQL, no rule.
- d. A file split to fit the line limit gives each part a subject name. Does a comment or the history
  say "moved out of X unchanged" or "to stay under 300 lines"? Yes fails. The 300-line limit stays;
  a cut passes only when the new file has a subject name.

Passes: `apps/server/src/hub/runs/launch.ts`, `launch`: a small door that hides the attempt, the
idempotency token, the stored ARN and the undo, for both kinds of round. Fails:
`apps/server/src/hub/connectors/public.ts`: `companiesWithConnections` runs its own SQL in the door
(c) and `resealConnections` only passes on (b); `scripts/record-models.ts`, whose header says it was
moved out of `record-provider.ts` unchanged (d).

Enforced by: the reviewer.

## R5. Code depends in one direction, and reaches another subject as its guide says

Rules C3 to C8, W4 to W6. From memory: Martin, *Clean Architecture*, ch. 14 and 22; Evans, ch. 4.

- a. `pnpm run deps` has no violation.
- b. Applies once the folders move to decision 0095's layout (pull request 2387): nothing in `infra`
  imports `platform` or `modules`, and nothing in `platform` imports `modules`. A foreign key is an
  import like any other.
- c. No cycle.
- d. On the server, another subject or module only through its door (C4). The web keeps no door: it
  follows W4.

Passes: `apps/server/src/platform/`: no production file imports `hub/`, `harness/` or `mastra/`
(`platform-does-not-import-subject` in `.dependency-cruiser.cjs`). Fails:
`apps/server/src/hub/notifications/treatment-notices.ts`, once b applies: `notifications`, which
decision 0095 puts in the platform, imports `portugueseOf` from `connectors/public.ts`, a product
module (b).

Enforced by: dependency-cruiser for a, c and d; b, its rule lands with the folder moves.

## R6. Each fact is written in one place

Rules C26, C28; type-system-discipline. From memory: Hunt and Thomas, *The Pragmatic Programmer*,
topic 9; Parnas; Evans, ch. 14.

The test: `git grep` the literal fact (the list, the expression, the number). One definition passes;
two or more fail. To tell a copy from a coincidence: if one changes, must the other change too? Yes
means one fact. The reviewer asks it of each constant, list, expression, type and rule a diff adds:
"if this value changes, how many files do I edit?"

Passes: `packages/hub-api/src/lake-layers.ts`, `LAKE_LAYERS`: written once, and the catalog, folder
and company-data operations derive `z.enum(LAKE_LAYERS)` from it. Fails: the connector id.
`ConnectorId` is declared in `packages/connector-sdk/src/definition.ts` and again in
`packages/hub-api/src/connectors.ts`, and its regular expression is also written in
`packages/app-contract/src/manifest.ts`, `apps/server/src/platform/config.ts`,
`apps/server/src/platform/config-connectors.ts` and twice in
`apps/server/src/hub/connectors/tables.ts`.

Enforced by: a conformance test per known fact, and the compiler for a derived type. A new copy, the
reviewer: a textual clone detector does not see a repeated expression.

## R7. One concept has one name, and each file is where the layout says

Rules C69, W1. From memory: Evans, ch. 2; Ousterhout, ch. 14 and 17; Martin, *Clean Architecture*,
ch. 21.

- a. One subject has the same folder name in the server, the web and the contract: compare
  `apps/server/src/hub` with `apps/web/src/hub`.
- b. A file sits where its guide puts it: is a web file outside the tree of W1, or a file loose in
  `apps/server/src/hub` (C6)? Yes fails. Once the folders move to decision 0095's layout (pull request
  2387), also: is a file of `apps/server/src` outside `testing`, `infra`, `platform` and `modules`,
  other than `main.ts` and the files that wire it? Yes fails.
- c. No file carries another module's prefix in its name.

Passes: `apps/web/src/hub/treatment/` and `apps/server/src/hub/treatment/`. Fails:
`apps/web/src/hub/queries/` against `apps/server/src/hub/saved-queries/` (a);
the `lake-` files in `apps/server/src/hub/copies/`, beside a `hub/lake/` subject (c).

Enforced by: dependency-cruiser for loose files under `hub/`; the rest, the reviewer, with
[the glossary](../../docs/glossary.md) owning the words.

## R8. A catch handles the error its call documents and rethrows the rest

Rules C48 to C53; boundary-discipline. From memory: Ousterhout, ch. 10. Fastify's `setErrorHandler`,
not reread.

For each `catch`:

- a. Does the block test the error's type or code and rethrow the rest?
- b. No `catch` without a binding answers a success value or an empty list.
- c. No branch decides by the message's text (C52): search for
  `message.includes`, `message.startsWith`, `message.match` and `.message ===`.

Passes: `apps/server/src/hub/data/catalog.ts`: handles `DATABASE_UNAVAILABLE` alone, rethrows the
rest and answers a named state. Fails: `apps/server/src/hub/treatment/sql.ts`, `tablesNamedIn`,
`catch { return [] }`: any error, our own defect included, becomes "the query names no table" (b);
`apps/edge/src/hub.ts`, where every error that is not a timeout becomes `NETWORK` (a).

Enforced by: GritQL C53 (`scripts/conexus-code.grit`) for what it matches; whether the swallowed
error is the documented one, the reviewer.

## R9. A test asserts the promised behaviour through the public door

Rules T5, T6, T7, T27; test-behavior-not-implementation. From memory: *Software Engineering at
Google*, ch. 12.

- a. The test enters through the door.
- b. It does not read a production source file to assert its text; a tool whose input is source, such
  as a lint rule, may (T7).
- c. It asserts no CSS class and no icon name.
- d. It does not assert that a function of ours was called. A call to an outside service is
  behaviour; a call to an inside helper is not.
- e. Changing the production key line makes it fail (T27).

Passes: `apps/server/src/hub/connectors/connection-slug.test.ts`: literal `404` and
`CONNECTION_NOT_FOUND` through the HTTP door. Fails:
`apps/server/src/platform/company-postgres-port.test.ts`, which reads the server's sources and asserts
names are absent from them, observing no behaviour (b);
`apps/web/src/hub/identity/components/invitations.test.tsx`, which asserts `text-danger-text` and
`h-control-sm` in a `className` (c).

Enforced by: dependency-cruiser for a; b, c and d, the reviewer, and GritQL where the configuration
has a rule; e, the hand mutations of T27 and Stryker.

## R10. No block of logic exists twice in production code

Rule C26. From memory: Fowler, *Refactoring*, 2nd ed., ch. 3; Hunt and Thomas, topic 9; the
SonarQube default gate (3% of duplicated lines on new code). The thermo quality rubric asks the same.

- a. `jscpd --min-tokens 70 --min-lines 8` over production code: no clone between modules, and under
  1% in all.
- b. `git grep` of a helper's name finds one definition.
- c. What the tool does not see, a copy with other names: do two functions take the same steps, in the
  same order, over different tables? Yes fails.

Passes: `apps/server/src/platform/retry-after.ts`: one reader of `Retry-After` for both callers.
Fails: the hook `useMay`, identical in `connectors/utils/may.ts`, `copies/utils/member.ts`,
`queries/utils/may.ts` and `treatment/utils/may.ts` under `apps/web/src/hub/` (b); the token renewal
under a database lease, written twice with the same constants and the same steps, in
`apps/server/src/hub/connectors/tokens.ts` and
`apps/server/src/harness/model-accounts/subscription-store.ts` (c).

Enforced by: jscpd where it runs; c, the reviewer.

## R11. Nothing production does not use stays in the repository

Rule C74; subtract-before-you-add, migrate-callers-then-delete-legacy-apis. From memory: *Software
Engineering at Google*, ch. 15; Fowler, ch. 3.

- a. `pnpm run knip` has no finding.
- b. No export whose only importer is a test. Where T5 makes a test need an export, because it must
  enter through the subject's door, the export lives in a test-door file of that subject, one per
  subject, which is test code and not the production door.
- c. Each entry and each `ignore` of `knip.jsonc` has its reason written beside it.
- d. Each script has a caller (a `package.json` script, a workflow or another script) and points at
  paths that exist.

Passes: `apps/server/src/platform/retry-after.ts`: its one export has two production importers.
Fails: `apps/web/src/hub/apps/components/preview/queries.ts`, `previewChanged`, called only by
`preview.test.tsx` (b); `knip.jsonc`, the `scripts/*.ts` entry of
`packages/connectors`, with no reason (c). No failing example of d on
`main` today.

Enforced by: knip for a; b, c and d, the reviewer.

## R12. What a schema, library or framework declares is not written again by hand

Rules C28, C75; type-system-discipline, build-the-lever, encode-lessons-in-structure. From memory:
Hunt and Thomas, topic 9.

- a. For each handwritten type: does a Zod schema, a Drizzle table or a generated JSON Schema have
  the same shape? Then the type derives (`z.infer`, `$inferSelect`, a generator).
- b. For each mechanism of our own (pending state, retry, argument reading, cache): is there a C75
  reference row, with the native API checked at the installed version?
- c. The OpenAPI document and the JSON Schemas are emitted, never written.

Passes: `scripts/emit-openapi.ts`: the OpenAPI document comes out of the Zod operations through
`@fastify/swagger`. Fails: `apps/extraction/src/conexus_extraction/contract.py`, `TableState`,
rewrites in Python the enum of `packages/hub-api/src/lake-run-parts.ts` (a);
`apps/web/src/hub/connectors/components/link-dialog.tsx`, `ReconnectButton`, keeps `busy` and
`failure` in two `useState` around one call, where
`apps/web/src/hub/copies/components/source-reconnect.tsx` uses `useMutation` (b).

Enforced by: a generator checked in CI, for c; a and b, the reviewer, with the reference table.
