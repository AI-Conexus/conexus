---
description: The rules on who may act, how identity is proved, where secrets live and what may leave.
---

# Security guide

Who may act, how a person proves identity, where secrets live and what may leave. This guide follows
[OWASP ASVS 5.0](https://github.com/OWASP/ASVS), targeting level 2. Rules read as the opening of
the [delivery guide](delivery.md) says. [Code C70](code.md) holds for promises here.

Owners next door: [architecture](../architecture.md) for execution zones, hosts and session owners,
[data](data.md) for grants/transactions, and [code](code.md) for routes and errors.

Where a vendor keeps data **must not** be raised as a requirement, risk or question (founder,
2026-11-14).

## 1. Trust zones (ASVS `V15`)

- **S2.** Agent output **should** be treated as adversarial input: read only an admitted exact
  revision, safe paths and regular files, moving `main` forward from the run's base without
  overwriting newer work. A reachable Git object is not disclosure authority. Failure: a candidate
  symlink opens a file outside the tree. Prove this boundary when it is built. [review]
- **S4.** The generated handler **must** receive only `db`, `caller` and `connectors`, with `caller`
  filled by the platform [0019]. A code tool **must** receive only `data`, which reads through the
  Hub only the reads its version declares. [app-contract types]
- **S5.** Generated code **must not** keep mutable state at module level. [an app: no check yet, issue 813]

## 2. Who may act (ASVS `V8`)

- **S6.** Roles and actions **should** have one owner, resolved relative to the company that owns
  the resource, including who can revoke another person's sessions. The operator acts on a client's
  company as a fact of the person, the installation role, never as a member of it. Failure: an
  administrator role in one company is used to alter another. [review]
- **S49.** A record of what people did (who read, who ran, who changed and when) **should** be
  answered only to the company's owner and administrators; information about the data, including
  its attributes, **should** be answered to whoever has access to that data. An attribute says who
  made an object what it is, like a document's author: "Ligada por", "Gerada por", who created or
  saved it. A record says what someone did with it: the Registro de leituras, "Quem leu" on a
  source's page, a run history by person. A new screen follows this rule without asking the founder;
  only a case that is neither is a founder question. Founder, 2026-12-24: "Sim confirma". Passes: a
  lake table shows "Gerada por" to whoever has access to the table
  (`table.generatedByLabel`, `apps/web/src/locales/pt-BR/copies.json`). Failure: the day's list of
  runs tells any member who asked for each one (`apps/server/src/modules/lakehouse/ingestion/lake-day-runs.ts`).
  [review]
- **S7.** Every read and write **must** go through admission, and a write **must** require the proof
  value it returns. [TypeScript]
- **S8.** Authority consumption **should** recheck the exact resource and current state and
  serialize with concurrent revocation through commit. Failure: permission is revoked after the
  check but the write still commits. A proof type alone cannot guarantee freshness. [review]
- **S9.** Identity and parent/child relationships **should** be resolved by the server, with the
  acting person from the session, not authority supplied by the browser. Failure: changing
  `personId` or spreading a submitted `role` into an insert grants unapproved access. [review]
- **S10.** Unknown subjects and subjects the caller cannot know about **should** return the same
  not-found, with the reason (`OUTSIDER`, `FORBIDDEN`, `INACTIVE`) only in diagnostic logs. Failure:
  403 for an existing id and 404 for an absent one allow company enumeration. [review]
- **S11.** Administration **should** retain at least one active company owner, by refusing the
  request that would remove the last one, and at least one installation administrator, even under
  concurrent removals; installation authority is not a company role, and the operator is never a
  member of a client's company. Two requests at once can still remove both owners of a company: the
  library's defect (better-auth/better-auth#13035), accepted by the founder on 2026-11-29 and not
  tested by the Hub. Failure: one request removes the last owner. [review]
- **S12.** Entry **should** be granted only to the invited e-mail verified by sign-in and with the
  role an authorized issuer stored, never a permission field from sign-up. Failure: forwarding a
  link to another e-mail transfers a role never granted to that person. [review]
- **S13.** Disabling a person **should** revoke every right without deleting history, refusing the
  next request. Session revocation belongs on the server, available to the holder and authorized
  administrator; deleting a cookie alone does not revoke it. Failure: a cached session lets a
  removed person keep operating. [review]
- **S14.** Technical identity **should** stay separate from Hub authority: vendor/model/Mastra/E2B
  identities, storage keys, paths, URLs and names grant nothing, and app sessions do not authorize
  Hub operations. Failure: a known storage key opens data without admission. [review]
- **S15.** An additional defense **should** address a named threat and have a test that fails
  without it. Failure: a second layer duplicates the first with divergent state and blocks no
  additional attack. [review]

## 3. Sessions (ASVS `V7`)

- **S17.** The Hub cookie **must** be `__Host-` prefixed, `Secure`, `HttpOnly`, `SameSite=Lax`, path
  `/`, with no domain. [`identity/session.test.ts`, through `pnpm --filter @conexus/server run test`]
- **S18.** Idle and total session deadlines **should** use the session owner's clock and its own
  `createdAt`, retaining the total cap after refresh. The Hub adds only the total deadline.
  Founder, 2026-10-15: "1. A". Failure: a cookie renewed by an older version outlives eight hours;
  current session tests are not proof of every future migration. [review]
- **S22.** An app handoff **should** be consumed atomically once, bound to expiry, host and browser;
  `DELETE ... RETURNING` is one native implementation. Failure: concurrent requests redeem the
  same authorization or take it to another host. [review]

Architecture and decisions [0013], [0014], [0023] and [0024] own the session topology and library
choice, including the guarantee that a database copy alone opens no Hub session.

## 4. Browser boundary (ASVS `V3`)

- **S24.** The Hub **should** enforce its same-origin boundary in `onRequest`, before reading the
  body or running a handler: no CORS or credentialed cross-origin API. The browser leaves the Hub's
  origin only for an app: at the top level through the `navigation` mark of S48, the single cross-site
  door, and inside the Prévia's frame, whose entry page posts `{type: 'conexus-entry', host,
  binding}` to the Hub's origin only; the Hub's page hears it only from that frame's window and the
  app's origin, and asks for the same pass with `createAppFrameHandoff`, a `session` write on its
  own origin. Writes carry the exact `Origin` of the Hub, and API requests accept
  `Sec-Fetch-Site` only as `same-origin` or absent, without a CSRF token. Writes refuse form-encoded
  and multipart bodies; routes have body limits. The Hub's responses keep CSP `script-src 'self'`
  without `unsafe-inline`, strict `Referrer-Policy`, `frame-src` only `'self'` and `https://*.<apps domain>` (`'self'`
  is the one drawing frame of the conversation, which carries its own policy and draws the
  diagrams a message holds) and `frame-ancestors 'none'`; an app's answers, the dispatcher's own pages included, allow only the
  Hub's origin in `frame-ancestors`, and the dispatcher's cookies are `__Host-`, `Secure`,
  `HttpOnly`. From the step A Prévia em endereço próprio, each address has one form:
  `SameSite=Lax` on the published app's address and `SameSite=None; Partitioned` on its Prévia's
  own `--previa` address, never chosen by a request header, as vibesdk@9da158d8 fixes each
  cookie's form (`worker/utils/ownerPreviewToken.ts:81-97`, `worker/utils/spacePreviewToken.ts:63-87`).
  Until then the app has one address [0024], and the dispatcher picks the form by `Sec-Fetch-Dest`:
  `Lax` in the tab, `SameSite=None; Partitioned` in the frame. Failure: a cross-site authenticated GET
  discloses the person, or a form post bypasses admission. Existing configuration and header tests
  stay; Fastify does not supply this policy automatically. [review]
- **S48.** The Hub's API scope (code C33) denies by default: a route with no mark reads the session
  first and answers `SESSION_REQUIRED` without one. A route says otherwise with `session: 'optional'`
  (the session is read and may be absent) or `session: 'none'` (no session is read: the public `GET`s
  and the entries). `clientAddress`, on a write with no session, also needs `cf-connecting-ip`
  (S29). `navigation` marks the `handoff`, a top-level `GET` of `/apps/open`, the only route that
  accepts a navigation from another site: `Sec-Fetch-Site` may be any value when `Sec-Fetch-Mode`
  is `navigate` and `Sec-Fetch-Dest` is `document`, each or absent; it answers a 303 or the screens'
  page with 404, never a body that names the person. `edge` marks a route that exists only on the
  `HUB_EDGE_PORT` listener, which only the dispatcher reaches, and that reads no session or cookie
  and does not check `Origin` or `Sec-Fetch-Site`; the public listener refuses one at boot and the
  edge listener refuses a route without it. The screens' pages sit outside the scope: a read of any
  address outside `/api/` but `/apps/open`. One with no route gets the screens' page with 200, and
  the page itself says in Portuguese that it found nothing (founder, 2026-10-15: "1 A 2. A"; the 200,
  2026-12-07: "Aprova essas duas que você trouxe."). Under `/api/` and `/assets/` it answers 404. A
  write to a path with no route is refused before its body is read. Writes follow S24. Founder,
  2026-11-29: deny by default replaces the six access kinds and the boot refusal of access kinds, as
  Fastify, Infisical and the Better Auth Fastify guide do. [`access.test.ts`, `http.test.ts`]

## 5. Abuse

- **S28.** Abuse limits **should** use the identity observable at each boundary: Cloudflare by
  address, Hub by account/company, sign-in attempts by address per route. Failure: limiting by
  the Tunnel's remote address locks out everyone together. S29 and S30 own the origin/429 tests.
  [review]
- **S29.** The header that carries the real client address behind the Tunnel **must** be proved
  before any limit trusts it. [test]
- **S30.** Sign-in **must** have an attempt limit from the day it exists, with a 429 test. [test]

## 6. Secrets and cryptography (ASVS `V11`, `V13`)

- **S31.** The configuration owner **should** read secrets from restricted, nonempty files, with
  only paths in the environment, preserving native exceptions already decided in [0036]. Failure:
  a registration token appears in a process argument or environment. An exception needs an
  explicit decision, not a silent fallback. So the Hub's AWS key, and the official account's
  certificate through `credential_process` [0075], **should** be in the SDK's shared credentials file,
  its path in `AWS_SHARED_CREDENTIALS_FILE`, never in `AWS_ACCESS_KEY_ID`, which the default chain
  reads first (`@smithy/core@3.36.1` `getCredentialsFilepath.js:3-4`;
  `@aws-sdk/credential-provider-node@3.972.87` `defaultProvider.d.ts:14-27`). [review]
- **S32.** Stored credentials **should** be sealed with the installation key and bound to their
  owning row, with retired keys decrypt-only and rotation rehearsed. Failure: copying ciphertext
  to another row changes the connection's identity. [review]
- **S33.** The program **must** refuse to start without the installation key, and the founder keeps
  a copy outside the server. [boot check]
- **S34.** A shared model token refresh **must** be reserved in the database, and a refused token
  **must** be stored and shown as "connect again" [0049]. [test]
- **S36.** A privileged adapter **should** have one owner, its own credential and a configured
  authorized destination, never a generic `fetch(url, secret)`; the Builder's credential-free web
  fetch is Mastra's own guard [0050]. Durable privileged credentials stay out of sandboxes, generated apps,
  browsers and logs; model calls stay in the server as architecture and [0049] decide. Failure:
  a requester-controlled URL receives another system's token. A syntax ban cannot prove this
  secret flow. [review]
- **S37.** Environment files **must** stay out of Git and out of the image. [gitignore, review]

## 7. Data and egress (ASVS `V14`)

- **S39.** Mastra's routes **must** be exposed only from a fixed list, behind the server's guard, by
  `mountMastra` [0102]. The request context a run sees comes from the guard, never from the
  client. The Studio, in development, is the exception [0084]. [boot check, `mount.test.ts`]
- **S40.** Shared code, tests, fixtures, docs, commits, pull requests and web searches **should** use
  invented examples, with company data, secrets, machine paths and evidence kept outside them.
  Failure: a pull-request correction inserts a machine path. Regex cannot recognize every
  customer's information; AGENTS.md's operational prohibition remains binding. [review]

## 8. Logs and traces (ASVS `V16`)

- **S41.** Logs and spans **should** admit only deliberate scalar diagnostic fields and code
  messages, never secrets, tokens, person-written text, row contents or raw error objects. Secret
  wrappers prevent accidental serialization without a mandatory private-field spelling. Incoming
  external `traceparent`, `tracestate` and `baggage` are ignored rather than trusted as diagnostic
  context. Failure: a library's stderr prints a password hash. JSON format and the outbound
  allowlist alone do not prove safe contents or inbound context selection. Mastra's trace in
  Mastra's own database, its spans and the logs attached to them, is the one exception: it keeps
  input, output, error and log text, for 14 days [0068]. An OpenTelemetry span carries only the
  attributes and names on the server program's allow-list [0097]. [review]
- **S42.** No trace or telemetry exporter **may** send data out of the server. The exporters are
  Mastra's storage exporter [0068] and the OpenTelemetry exporter to the store on our own server
  [0097]. A new exporter **must** come with its own decision record. [review]

## 9. Recovery and accepted risk

- **S46.** Restored memberships, sessions and credentials **should** be treated as historical until
  identity is revalidated: invalidate sessions, issue new login passwords and keep sign-in closed
  while authority is uncertain. Failure: restore resurrects an already revoked session.
  Architecture section 7 owns recovery; section 11 and decision records own accepted risks and
  reopening triggers. [review]
