---
description: The rules for what counts as proof.
---

# Testing guide

What counts as proof. This guide adapts the automated testing section of the
[Microsoft Code With Engineering Playbook](https://github.com/microsoft/code-with-engineering-playbook/tree/main/docs/automated-testing)
(CC BY 4.0). Rules read as the opening of the [delivery guide](delivery.md) says. [0034] owns the
choice of test tools.

## 1. The tools and where tests live

- **T3.** Every run **must** have a global timeout. [CI]
- **T4.** A skipped test **must** state why, starting with `opt-in:`; a suite that ran zero tests
  **must** fail; and a test **must not** pass silently when the service it needs is missing. A
  flake on a leak, refusal or isolation assertion **must** be investigated as a defect, never
  skipped or rerun until green. On CI only, a failed test of any other class gets one second run
  (`scripts/test-run.ts`, Node's `--test-rerun-failures`); a test that passes it is flaky, never
  green unmarked: the job summary shows it and a `flaky` issue takes each occurrence. The second
  run is never given to a test on `scripts/rerun-never.json`, the one list of the classes above:
  the files of isolation, refusal, secrets and access, and the tests listed by name, among them
  those whose name, or its suite's, says another company, another Project, isolation or leak. A new
  such file or name fails its check until it is listed. A file or a suite that failed whole gets no
  second run either ([#1660](https://github.com/AI-Conexus/conexus/issues/1660),
  [PR #2111](https://github.com/AI-Conexus/conexus/pull/2111)). [CI, review]

## 2. What a test asserts

- **T5.** A test **must** enter through the server's public door and **must not** import the inside
  of the server, except the helpers a test shares, which are the files named `test-*.ts` (the test database,
  `platform/test-neon.ts` and `hub/identity/test-hub.ts` among them).
  [lint]
- **T6.** Tests **should** exercise observable consumer behavior beside its owner, comparing a
  result that distinguishes the failure rather than only existence. For a route, assert literal
  HTTP status and body; fake replies follow the contract. Generated artifacts are parsed or run,
  with expected output refreshed by their generator, not hand-edited. Browser checks of the built
  app live at its root; end-to-end scripts in `tests/e2e` exercise a real Hub. Failure:
  `assert.ok(result)` passes for `{ ok: false }`, or a text match approves an unusable artifact.
  [review]
- **T7.** A test **should** observe behavior, using roles and visible text on screens rather than
  implementation classes or production-source spelling. Failure: searching for `timeout` passes
  even when the command ignores it. A lint tool may plant source because source is its real input.
  [review]
- **T9.** A type rule **must** have a file that fails to compile.
  [TypeScript]
- **T31.** Every tree and clickable row **must** be clicked by pointer in a `*.layout.test.ts`,
  the selected row and 390 px included: `elementFromPoint` at each control's centre is inside it,
  and a toggle toggles without navigating. `locator.click()` without `force` tests this. Failure:
  `fireEvent.click` passed while a tree arrow sat under its row link. [review]

## 3. Refusals

- **T10.** Refusals **should** exercise unauthorized as well as authorized consumers: another
  company/Project, expired or revoked session, missing or foreign Origin, and foreign ids. Keep
  each negative case linked to its protection when replacing tests; remove it only with that
  protection or equivalent proof. Failure: a return-address guard has no case attempting a foreign
  origin, so its removal goes unnoticed. [review]
- **T13.** Isolation boundaries **should** be proved by a direct attack on the real Worker, build
  machine or data path with other layers disabled, when authorized. Failure: an outer layer
  refuses first and the test never reaches the wall it claims to prove. [review]

## 4. Doubles and real services

- **T14.** A proof **should** claim only the boundary actually exercised. Real provider, model,
  E2B, Neon, Cloudflare and AWS claims need authorized evidence from that service; serving, bundling
  and integration claims run on the Hub. Read files, modes and users the setup/deploy script
  actually creates, not values planted by the test. A Builder claim needs a real authorized turn,
  model and E2B machine; a generated-app gate needs a Portuguese request, generated source, check,
  Preview, browser use and negative case. Failure: a test plants a file's mode and then claims
  setup produced it, or a scripted model is presented as a Builder proof. A simulation does not
  close the real use required by [delivery L17](delivery.md). This guide grants no service access.
  No test reaches a third-party service: a double stands in, or the host is blocked (the leaked-password
  service). One exception: the CI job `sankhya-docs` downloads Sankhya's public
  documentation pages at run time and checks the kit's operations against them, with no login and
  no company data. It runs on the pull requests that change
  a connector package or the workflow, and the page is never stored in the repository. Founder,
  2026-10-29: "Pode seguir, não guardar e baixar na hora". [review]
- **T24.** A double of a model provider **must** send what the installed provider adapter
  receives from the real service: recorded wire bodies (server-sent events, JSON) entering
  through a fake `fetch`, so that the installed SDK and Mastra build the parts. Each recording
  names the provider, the API, the SDK version and the date beside it, and carries invented
  content only (security S40). A part typed in the shape a screen wants is not a provider
  double. Any turn the screen draws from a stream is also read back after it ends, and the
  test asserts the two are equal. A double plays every tool the model is offered, not only
  those a card names, and the tests and QA read each tool's row on the screen. [review]
- **T29.** A double of a connector **must** answer with bodies recorded from the real service,
  refusals included, carrying invented values only (security S40), kept beside the connector and
  imported by its double and its conformance. A page of the vendor's documentation is not a
  recording. Until a route's real body is recorded, the card names the proof that records it, and
  the nearest envelope measured on the real service stands in. Founder, 2026-11-08, to the
  study's `D3`: "okay". Failure: the Sankhya double refused orders in the documentation's shape,
  the reader read that shape, and the real gateway's `error.details` was lost. An AWS adapter
  follows it too: its test feeds AWS responses that firstmate's proof recorded in the laboratory
  account through the client's `requestHandler` (`@aws-sdk/client-s3@3.1146.0`
  `S3Client.d.ts:144`), so the SDK's own retries and error classes run; Hub tests and QA use the
  port's in-memory double with state, as Neon's (`platform/test-neon.ts`). `aws-sdk-client-mock`
  replaces only `send` (`@4.1.0` `dist/cjs/mockClient.js:9`) and `moto` skips unknown resources
  (`==5.2.5` `cloudformation/parsing.py:277-279`): neither stands in. [review]
- **T28.** In a model double, the arguments of a tool call **must** use only what the model call
  showed the model (names, texts), never an id or a value only the test knows. A double that knows
  more than the model hid the Assistant's `propose_automation` asking for ids it never saw. [review]
- **T26.** A test that feeds our code a shape a library emits (Mastra's controller events, stored
  messages, tool results; vibesdk's preview events) **must** load it with `nativeRecording(scenario)`
  (`test-recordings.ts`) from a recording made from the
  installed library in `apps/server/src/platform/recordings/mastra/<scenario>.jsonl`, its first line
  naming library, version, source and date, and carrying invented content only (security S40). A
  literal of such a shape in a test is refused. Singer and Meltano shapes follow it:
  `apps/extraction/` tests load what installed tools wrote, first line included; review checks
  Python. Failure: every 14.2 screen Bloqueia passed on hand-made `suspended`, `result.action` and
  event orders Mastra never produces. [GritQL `scripts/library-shapes.grit`; review]
- **T30.** A test world **must** send each value in the format the server sends it, read from the
  contract's schema or the server's own output, never a narrower form the screen happens to
  accept: a timestamp carries the offset the server writes. Failure: the server sent the live
  read's hour with the reader's offset, the screen parsed only `Z`, and the live source left the
  Fontes block while every test, fed `Z`, passed. [review]
- **T17.** Tests **should not** change authority to pass. Failure: a test-only header still accepted
  in production bypasses the session. [code C67](code.md) restricts `NODE_ENV`, not every possible
  bypass spelling. [review]

## 5. Services, time and files

- **T19.** Each suite **should** create its own uniquely named disposable database from migrations,
  without superuser, and drop it. The approved exception remains: `migrate.test.ts` reads
  `pg_authid` as its test container's superuser to prove [data D32](data.md), skipping with an
  `opt-in:` reason without `CONEXUS_TEST_DATABASE_CONTAINER`. Founder, 2026-10-14: "2. A".
  Failure: one suite changes a shared role's password and breaks another suite. [review]
- **T20.** Tests **should** wait for an observable event, bind port 0 and isolate and clean up
  resources even after assertion failure. The approved acceptance-race observation through
  `pg_locks` remains (founder, 2026-10-16: "2. a"). Failure: without `finally`, a test leaves a
  role without its password. A test **must not**
  wait on a production clock or deadline that the code lets it inject (a schedule's next run, a
  lease, a pool's idle time, a read deadline); a fixed wait of one second or more says why in a
  comment. Founder, 2026-11-04: "D A". Failure: a test waits the production 15 s that a 1 s value proves as well. [GritQL
  `scripts/test-waits.grit`, which refuses `waitForTimeout(` and a `setTimeout` of a literal 1000 ms or more; the comment
  is `// biome-ignore lint/plugin: <why>`; the waits of today sit in the `!` list of its override in `biome.json`, which
  only shrinks; review]
- **T21.** Test files **must** obey the same size limits as code. [Biome]
- **T23.** Screen changes and their transitions **should** be looked at in a real browser, including
  narrow widths, both themes and a keyboard pass through focus stops. Captures are taken at 1366 and
  390 px; 320 px is the automated overflow check's. Look at captures and observe submit, redirect
  and refresh transitions; record a trace when a still image misses the state. Stable measurements
  become tests in the existing browser check. Failure: text and console inspection approve a login
  column only 8 px wide. The full matrix of captures belongs to T25's QA report; a builder looks at
  the states its unit changes, the review as [delivery L9](../../.agents/references/delivery.md)
  says. An expected refusal shown by the screen is not an uncaught error. [review]
- **T25.** A full-risk step that changes a screen **must** have a QA report at its candidate commit
  by an agent that did not build the step, following
  [`conexus-qa`](../../.agents/skills/conexus-qa/SKILL.md). The browser checks own horizontal
  overflow and phone fields under 16px (`layout.test.ts`, `fields.layout.test.ts`); a new screen
  state joins their sweep. A full-risk fix pull request that changes a screen gets a short QA pass
  on the changed states. [review]
- **T27.** The lines a change adds **must** be proved by hand mutations of their key lines: change
  one line, run the test that owns it, see it fail, restore it. The build or the review lists each
  mutation (line, change, owning test, result) in the pull request or the report, and a mutation
  that survives gets a test that kills it, or a line naming it equivalent. Stryker
  (`pnpm run quality --mutate`, on the changed lines) is optional: no build, review or closing
  requires it, and CI's quality job runs only complexity and duplication. No score threshold: a
  score pushes tests to assert classes of output against T7. Failure: a guard tested with one file
  passes when the code checks "all files" instead of "any file". Founder, 2026-11-13: "Aprovo
  recomendação". [review]

## 6. From change to proof

| Change | Proof |
| --- | --- |
| A function or module | Observable behavior beside its owner (T6) |
| A store or migration | Disposable PostgreSQL and an authorized real-service rehearsal when the card requires it (T14, T19) |
| A route | HTTP status/body and negative cases (T6, T10) |
| A screen | Screen test beside it, real browser and transitions (T23), end-to-end path when it crosses the Hub |
| A Builder change | Real turn when authorized (T14) |
| A security rule | Negative cases, isolation attack (T10, T13) |
