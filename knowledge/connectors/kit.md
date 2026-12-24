---
title: The connector kit
description: Each piece of packages/connector-sdk, the reference project it follows and where Conexus differs.
packages:
  - "@conexus/connector-sdk"
  - "@conexus/connectors"
code:
  - packages/connector-sdk/src/
  - packages/connectors/src/index.ts
  - packages/connectors/src/calls.ts
---

# The kit, piece by piece

## How it works

Each section's piece is in `packages/connector-sdk/src/`. Most pieces name their reference and say
whether the situation is the same or how Conexus differs. The [kit](../../docs/glossary.md#kit) imports only `zod` and Node. In the
server, only `apps/server/src/hub/connectors/` imports it; `.dependency-cruiser-connectors.cjs` also lets in
the extraction's adapter, tests, the [app](../../docs/glossary.md#app) SDK's types (`calls.ts`) and the recorders, and
`pnpm run deps` holds that wall
([0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md)).

The references are the local checkouts at these commits: Nango `c607ff39`, dlt `8fa90a97`, n8n
`7a384b35`, Airbyte `82db089b`, Mastra with `@mastra/core` 1.83.0. The singer-sdk 0.54.9 is read
through the [lake](../../docs/glossary.md#lake) studies, not at the source. NK is the Nekt documentation text saved on
2026-11-19, cited by line.

### The definition

`definition.ts`, `defineConnector`. One [connector](../../docs/glossary.md#connector) in one place:
id, name, version, the `https` origin of its API (and `origins`, its other API products), login, account kind, catalog fields, `perProject`,
`callLimit`, subjects, operations, `readDoor`, `writes`, `tables`, `refusals`, `check`, `numbers`
and written [skill](../../docs/glossary.md#skill). It throws at import on duplicate ids, subjects with no
operation or table, `from` dependencies that are not earlier, checks with dependencies, uncapped
list reads, reported accounts without OAuth and skills naming their own tools.

[`text.ts`](../../packages/connector-sdk/src/text.ts) owns `LocalizedText`: non-blank `pt-BR` and
`en` for declared catalog, operation, form and table texts. Refusals name the field and language,
including on copy-only reads. `portugueseOf` serves agents, lake writers and treatment mail.

Reference: Nango keeps one declarative entry per provider with a `verification` call
(packages/providers/providers.yaml:5-14); Airbyte's manifest carries a `check`. Here the
[Hub](../../docs/glossary.md#hub) runs the check live, and the kit checks the definition at load.

### The operation

`operation.ts`, `defineOperation`. One read or write: `class` (`read`, `write`, `destructive`, no
default), Zod `input` and `output`, `from` and `probe` for the conformance, `request` that builds a
`ProviderRequest`, and `answer` that turns a `ProviderAnswer` into `Answered`: `OK` or one closed
failure (`REFUSED`, `AUTH_REFUSED`, `TOKEN_EXPIRED`, `UNREADABLE`, `BUSY`), each with the provider's
`Native` answer as it came.

- Status map, `outcomeOf`, `failedBy` and `deniesAccess` (403): n8n treats 401 and 403 as a rejected credential (packages/cli/src/services/credentials-tester.service.ts:348-353).
  Different: the kit reads 401 as a refused key and 403 as a refused request. `failedBy` never returns `TOKEN_EXPIRED`, the only failure the session renews on: each
  connector maps its own expiry answer first (401 in `mercado-livre/answers.ts` and
  `hubspot/operations/shared.ts`; 401 and a 403 with `GTW3403` in `sankhya/answers.ts`).
- `BUSY` with the wait the provider named (`waitMs`); the Hub waits once on a read (`send.ts`), and the kit
  never retries. Nango marks 5xx, 429 and 401 as retryable
  (packages/shared/lib/services/proxy/retry.ts:56-64) but retries only when the caller sets
  `retries`, default 0 (packages/shared/lib/services/proxy/utils.ts:308). Different for a read: the Hub repeats it.
- `list` with `ListPaging` (`OFFSET`, `CURSOR`, `LINK`, `NONE`) and `changed`: dlt `OffsetPaginator`
  (dlt/sources/helpers/rest_client/paginators.py:489-499) is the same situation, with `max` as its
  `limit` and `ceiling` as its `maximum_offset`. For a cursor, dlt declares where the cursor sits
  (`JSONResponseCursorPaginator`, :844-851); the kit's `answer` returns it as `Rows.seguinte`. Same
  fact, different place. `LINK` is the next URL whole (`JSONLinkPaginator`, :717; `HeaderLinkPaginator`, :665). A `base` widens its path.
- `WriteDeclarations`: no reference declares `uncertain` or `idOf`; for `fixed`,
  [0062](../../docs/decisions/connectors/0062-a-write-declares-its-provider-facts.md) cites n8n,
  activepieces and Windmill.

### The request

`request.ts`, `toRequest`. The one place a URL is built: the connector's origin, the one of `origins` a request names
in `to` (or `token.origin` for the login), no redirect, and a
path with `..`, `@` or `\` refused. Nango builds the URL from the [connection](../../docs/glossary.md#connection)'s base
(packages/shared/lib/services/proxy/utils.ts:440-490) and follows redirects up to a policy's
`maxRedirects` (packages/shared/lib/utils/http.ts:18, :67;
packages/shared/lib/services/proxy/outbound-policy.ts:146). Different situation: the
credential travels on a [live call](../../docs/glossary.md#live-call), so the kit is stricter (S36). Only a double overrides the origin.
For a system whose API has one address per product, Nango declares one provider per product, each with its own `base_url`
(packages/providers/providers.yaml:16205, :16356). Here the connector stays one and declares the list; a name it lacks is
refused, on a double too.

### The answer shape

`rows.ts`, `Rows`. Every ready list read answers `{ linhas, temMais }`, plus `seguinte`, `total` and
`parcial` when the provider says them; Sankhya's `consultar` answers `{ linhas, completo }`. dlt reads a total by path (paginators.py:123-125), Airbyte reads the records by path (`DpathExtractor`). The Portuguese names are part of the contract in [live](live.md).

### The login by pasted fields

`auth.ts`, `clientCredentials`. The [company](../../docs/glossary.md#company) pastes its keys; the kit builds the token request,
reads the token and declares the logout. Nango's `TWO_STEP` with a `client_credentials` grant is the
same situation (packages/providers/providers.yaml:143-149). The logout, with `ended` for a 200 that
refuses inside, is in no reference: it comes from the Sankhya, whose session hangs when a token
ends without a logout.

Measured on the Sankhya: two logins of one user live together, a token lasts 300 s and the logout
works only with the live token (`conexus-v17-sonda`, `conexus-sankhya-sessions`).

### The login by authorization

`oauth.ts`, `oauth2Code`. PKCE `S256` page, code exchange, refresh, revoke, and two refusal lists:
`grant` (the person must sign in again) and `app` (our app is wrong). Same situation as Nango
(PKCE at packages/server/lib/controllers/oauth.controller.ts:735-745; the `authorization_code` and
`refresh_token` bodies in its Agiloft exchange, packages/shared/lib/clients/provider.client.ts:458
and :479) and n8n (packages/cli/src/oauth/oauth.service.ts:1282-1287). Differences: PKCE is
mandatory here; Nango has it on by default and off per template with `disable_pkce` (:735), and
n8n uses it when `shouldUsePkce` says so. Airbyte declares which refresh answers mean a bad grant
(`refresh_token_error_*`, source-strava/manifest.yaml:90-97); the split into `grant` and `app` is
ours (`token.origin`: Nango's `token_url`). The app's keys come
from one file the founder holds ([0057](../../docs/decisions/connectors/0057-connections-by-oauth.md)).

### The credential class

`credential-class.ts`, `SHAREABLE` or `EXCLUSIVE`, required on every login. It says whether a second
session kills the first, which is what decides who renews in the [copy](../../docs/glossary.md#copy) task
([0077](../../docs/decisions/lakehouse/0077-how-a-credential-reaches-the-copy-task.md));
today an exclusive connector is not copied. No reference declares it: Nango serializes refreshes with a lock per connection
(packages/shared/lib/services/connections/credentials/refresh.ts:445-457), and Airbyte stores the
rotated refresh. A remendo with its `docs/reference/boundaries.md` entry. Today the Hub picks the
process session or the database lease by the login's kind, not by the class. The lake copy reads the
class (`unavailableFor`, `apps/server/src/hub/connectors/copy-source.ts`).

### The session

`session.ts`, `sessionOf`, `openSession`, `credentialsSource`, `RENEW_BEFORE_MS`. Reuse the token
while it lives, renew 60 s before its end with the old one logged out first, renew and repeat once
on `TOKEN_EXPIRED`, never repeat a write (`once`), log out at `close`. The Hub's `read.ts`, `check.ts`
and `write.ts` call only `session.call` and `session.once`.

Reference: the singer-sdk renews before a request when the token is no longer valid
(authenticators.py:526-529, from the studies, not reread at the source) and has no margin; Nango keeps a 15-minute margin for OAuth refresh,
with no logout (packages/shared/lib/services/connections/utils.ts:12). The margin, the logout before renewal, the single repeat and `once`
come from the measured Sankhya (a 300 s token that ends in use). A remendo with its boundaries entry.

### The exact number

`exact-json.ts`, `parseExact`, `parseJson`, and `numbers: 'EXACT' | 'DOUBLE'` per connector. With
`EXACT`, a number a double cannot hold, a fraction or an integer past 2^53, comes back as its source
text; the Hub's `wire.ts` reads every answer through `parseJson`. The singer-sdk reads floats as
`Decimal` (singerlib/json.py:40-44, from the studies, not reread at the source). Same situation; the kit also
keeps the large integer. Consequence: an app receives `"12.5"`, not `12.5`, so a connector's written
skill must say it (Mercado Livre's does).

### The generated skill

`skill.ts`, `readSkill`, `connectorSkill`. The agent [doors](../../docs/glossary.md#door) give the written frontmatter, then a part generated from the definition and the connection's copied tables, then the written body; nothing on `main` calls those doors. Neither part names a tool. The generated part lists no operations; HubSpot's written body does. Nekt states the
rule: live tool names "can change, so an agent should resolve them at run time rather than
hardcoding them into a skill" (NK:12598-12600). Mastra's `ToolSearchProcessor` gives the agent
`search_tools` and `load_tool` (packages/core/src/processors/processors/tool-search.ts:171). Same
rule, different mechanism: Nekt resolves at run time; the kit generates the part that changes and
refuses the tool name at load.

### The conformance

`runConformance` checks ids, version, skill size, account, logo, help URLs and one-line
summaries and help in both languages. It tests operation classes, writes, recorded refusals,
ordered probes, every page of each list walked once, wrong keys and credential isolation. No reference proves the credential never leaks. Airbyte's live acceptance tests
check `spec`, `connection`, `discovery` and `basic_read`
(airbyte-integrations/connectors/source-getlago/acceptance-test-config.yml); the kit uses a double.
Each recording says its `writtenFrom` (T29).

### Tables for the copy

Each connector declares the tables a copy reads; `tables.ts` and the `tables-*` files give the declaration's shape, check it and read it ([lakehouse](../lakehouse/overview.md)).

**Tables an account has of its own** (`tables.account`, `tables-account.ts`). The connector names how to list the
account's places page by page, the tables of a place, each table's columns, and the declaration of one. `withAccountTables`
adds them to the declared ones; with the places of the marked tables it asks only those. Airbyte resolves a
`DynamicDeclarativeStream` the same way (`source-google-sheets/manifest.yaml`). A place, a table's columns or its rows
refused with 403 or 404 (`isGone`) is gone from the source and the rest goes on; any other failure stops the list. Airbyte
fails the whole resolution there, but its connection holds one spreadsheet. Nothing declares `tables.account` yet.

**A spreadsheet's header and cells** (`grid.ts`). `columnNamesOf` gives the column names of a header row, until its first
empty cell, a repeated name with its cell, as Airbyte's `parse_raw_schema_values` does; `textOfCell` writes a typed cell as
one standard text. Every spreadsheet source uses the two; a connector only reads.

### Small pieces

`logo.ts` (the provider's square symbol, no script or outside link), `loopback.ts` (the double on
127.0.0.1 for the real executor), `page.ts` (a public documentation page, 30 s and 2 MB
ceiling) and `oauth-double.ts`. Ours: S40 and real `fetch` need them.

## Where it lives

[`connector-sdk`](../../packages/connector-sdk/src/) holds the shared pieces (entries `.`, `./testing`);
[`index.ts`](../../packages/connectors/src/index.ts) holds `CONNECTORS` (entries `.`, `./calls`, `./testing`).

## What exists today

Four connectors: `sankhya` (pasted login, read door, writes, tables), `hubspot` (OAuth, write,
table), `mercado-livre` (OAuth, reads), `google-agenda` (OAuth, registry table).

## How to change it

Follow the skill [`conexus-connector`](../../.agents/skills/conexus-connector/SKILL.md).

## Decisions and rules

- One executor and a kit of definitions:
  [0056](../../docs/decisions/connectors/0056-connectors-kit-and-one-executor.md); one source:
  [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md).
- Live calls and copies: [0071](../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md).
- A provider's facts stay in the kit: [security S36](../../docs/guides/security.md).
