---
description: Each mechanism Conexus writes itself instead of using its library, with the reason.
---

# Boundaries: where Conexus keeps a hand-made piece over its library

[Code C75](../guides/code.md) says to use the library's own mechanism first. This file records each
mechanism that Conexus writes itself instead, with the library line it replaces and the reason. The
versions are the installed ones, except five candidates read from the npm registry and not
installed: remark-validate-links 13.1.0, the Cloudflare SDK 7.3.0, zod-openapi 6.0.2,
@asteasolutions/zod-to-openapi 9.1.0 and oauth4webapi 3.8.9. When the library
changes, reread the line it names.

## Biome 2.5.14 and wrangler 4.151.1

### The local check starts the program, not its launcher

- **Library line.** `@biomejs/biome/bin/biome:69` sets `process.exitCode = result.status`, null
  when a signal ends the binary, so it answers 0. `wrangler/bin/wrangler.js:37` answers 0 for a
  null code. `biome check --changed --since` takes its list of files from the commits since the
  ref and reads their content from disk, so an uncommitted fix hides a committed error.
- **Hand-made piece.** `scripts/check-local.ts` starts the platform's Biome binary and
  `wrangler/wrangler-dist/cli.js` itself, turns 128 plus a signal from `pnpm run` into a red step,
  and refuses uncommitted work before `--changed`.
- **Why.** [Delivery L29](../../.agents/references/delivery.md): a step the machine's memory guard ended must be
  red, and the check reads the commit to be pushed. `quality --fast` also starts Biome through the launcher
  (`scripts/quality-complexity.ts:101`) and reads no status, which would be 0: a killed Biome leaves
  no report, so reading it at line 105 fails the step, as an ordinary exit that does not run again.
  The planted cases in `scripts/check-local-steps.test.ts` cover the killed step. CI's `lint` and
  `typecheck` still start the launchers
  ([issue 1453](https://github.com/AI-Conexus/conexus/issues/1453)).

## Better Auth 1.7.28

### The session's total lifetime

- **Library line.** `better-auth/dist/api/routes/session.mjs:180-202`. `getSession` renews a
  session once `updateAge` (60 s) has passed since the last renewal, to `expiresIn` (1800 s) from
  now. The library has no total deadline. It tests the stored expiry (`session.mjs:156`) before it
  renews, so a renewal it shortens into the past still returns the session it read.
- **Hand-made piece.** `capAtTotalLifetime` in `apps/server/src/platform/identity/auth.ts`, the
  library's own `databaseHooks.session.update.before`. It caps a renewal's `expiresAt` at
  `createdAt` plus 8 h; the library then ends the session on its idle deadline (`session.mjs:156`).
  `createSessionReader` in `session.ts` also answers "signed out" to a session read at `createdAt`
  plus 8 h or later. Both read the total from `endOfLifetime`.
- **Why.** The founder's 8 hours in total ("4. A"). The test "prazo total" in
  `session.test.ts`, a session read every 25 min through the library, fails without the hook: the
  row stays. The cost: once `expiresAt` is capped, the library's
  renewal test (`session.mjs:182`) holds on every read, so each read writes the row from
  `createdAt` plus 7 h 31 min, the last 29 minutes (`expiresIn` minus `updateAge`, 1740 s). Before
  that, a read writes at most once a minute. The idle deadline and the renewal stay the library's,
  by the founder's answer of 2026-10-15 ("1. A").
- **Why the read too.** A release without the hook (v0.3.1 and earlier) renews to 30 min from now
  at any age under 8 h, so its rows end up to 8 h 30 min after their creation. The hook sees such a
  row only after the library has accepted it. A data migration that clamps `expires_at` does not
  close this: `infra/deploy.sh` runs `migrate` while the earlier Hub still serves, and it brings the
  earlier image back when the new one is not healthy, after the migration ran once. The test
  "versão anterior" in `session.test.ts`, a row renewed at 7 h 59 min and read at 8 h 1 min, fails
  without the check. Remove it once no
  release without the hook can start on this database: 30 min after such a release last served, no
  row of its own can be open.

### A failure inside the library reads as the database's

- **Library line.** `better-auth/dist/api/routes/session.mjs:233-235`. `getSession` turns a failed
  query into a 500 `APIError` that keeps the error as its `cause`, which `databaseFailure` reads for
  a SQLSTATE; a refused connection carries none. `auth.handler` throws a raw query error, because
  `onAPIError: { throw: true }` keeps the router from printing it, row values and all, to stderr
  (`better-call/dist/router.mjs:94`).
- **Hand-made piece.** `inLibrary` in `apps/server/src/platform/identity/auth.ts`. It wraps the session
  read (`session.ts`) and the route calls (`routes.ts`), mapping a failure through
  `databaseFailure` and a 5xx it cannot name, a refused connection among them, to
  `DATABASE_UNAVAILABLE`. A library command goes through `database.command`, which
  `databaseFailure` maps in the database module.
- **Why.** [Code C50 and C52](../guides/code.md): the database is the library's one outside system;
  unavailable SQLSTATEs map to 503 (`DATABASE_UNAVAILABLE`), while a refused write or unexpected
  database error is 500 (`INTERNAL_UNEXPECTED`). [Security S41](../guides/security.md): only a code
  leaves. The test "banco fora" in `database-down.test.ts` fails without the piece, and the test
  "senha que não grava" in `password-write.test.ts` fails without the option.

### Every library write joins one Hub transaction

- **Library line.** `@better-auth/core/dist/context/transaction.mjs:69`. `runWithTransaction` opens
  the library's own unit of work. The organization plugin's accept opens one more on
  `ctx.context.adapter`, the library's own connection
  (`better-auth/dist/plugins/organization/routes/crud-invites.mjs:295`), and on a failure resets the
  invitation in a second write (`:332-339`).
- **Hand-made piece.** `libraryCommandOn` in `apps/server/src/platform/identity/auth.ts`, kept for the
  Operations Central's writes through `getOrgAdapter`. It opens one `database.command` in the
  caller's scope and runs the work in `runWithTransaction` on `adapterOver`, the library's adapter
  over that transaction, so every call the library makes inside, nested ones included, writes
  there. `createFirstPerson` in `first-person.ts` runs the same way on `database.installation`,
  before any person exists to scope it, and takes
  `transactionLock` (`database.ts`, a `pg_advisory_xact_lock`) on the key `conexus.first-person`,
  which ends with the transaction.
- **Why.** [Code C37 and C65](../guides/code.md), [data D22](../guides/data.md). A refusal anywhere
  in an accept leaves nothing, and `forgetLinks` deletes through the same transaction. The test
  "aceitar: uma escrita recusada no meio do aceite" in `invitation-acceptance.test.ts` guards it.
  The plugin's own transaction joins ours through `runWithTransaction`. The tests "ao mesmo tempo, com dois e-mails" and
  "ao mesmo tempo, a mesma pessoa duas vezes" in `first-person.test.ts` fail without the lock.

### A command holds the person's session until its commit

- **Library line.** `better-auth/dist/api/routes/session.mjs:12,155`. `getSession` reads the session
  through `findSession` on the library's own connection, outside the caller's transaction, and
  nothing native holds the row until the caller's commit.
- **Hand-made piece.** `holdSession` in `apps/server/src/platform/identity/session.ts`. Inside the
  command, it reads the `auth.session` row `for share` and refuses a session that is gone or expired
  with `SESSION_REQUIRED`. Its callers are the acceptance of an app invitation
  (`projects/app-invitations.ts`) and the operator's cancel and renewal of an owner's invitation
  (`identity/invitation-management.ts`).
- **Why.** [Security S8](../guides/security.md): a command serializes with the revocation of its
  session until it commits. "o operador cuja sessão sai no meio não cancela nem renova" in
  `operations/owner-invitation.test.ts` covers the cancel and the renewal. The acceptance of an app
  invitation has no test of its own for a session that ends while it waits.

### The operator's invitation of an owner, through the plugin's adapter

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-org.mjs:74-100`.
  `createOrganization` always writes the caller as a member with `creatorRole`. The invitation
  endpoints admit only a member of the company (`routes/crud-invites.mjs:93-100` to create and
  resend, `:435-439` to cancel). `getOrgAdapter`, exported by the plugin (`index.mjs:1-5`), writes
  the same rows without those checks (`adapter.mjs:142`, `:358`, `:736`, `:802`), on
  `getCurrentAdapter`, so inside `runWithTransaction` on the Hub's transaction.
- **Hand-made piece.** `organizationAdapter` in `apps/server/src/platform/identity/auth.ts`, on the
  operator's path: `registerCompanyOn` and `renameCompanyOn` in `operated-companies.ts`, and an owner's
  invitation, its cancel and its renewal when the admission is the operator's
  (`CompanyOperatorProof`) in `invitations.ts` and `invitation-management.ts`. The Hub's admission
  decides who writes (`admitOperator`, `admitCompany`), the role is only owner
  (`OPERATOR_INVITES_AS` in `@conexus/contracts`, read by the Hub and by the Central's form), and a renewal writes
  its expiry from the plugin's option (`invitationExpiry` in `auth.ts`). A member's invitation,
  cancel and renewal go through the endpoints, `auth.api.createInvitation`, `cancelInvitation` and
  `createInvitation` with `resend: true`, which own the roles, the member check and the expiry.
  On the operator's path the adapter runs none of the endpoints' hooks: an
  `organizationHooks` invitation hook, `sendInvitationEmail` or `cancelPendingInvitationsOnReInvite`
  turned on later would be bypassed there, and none is on. The call carries one `@ts-expect-error`:
  the parameter is typed `AuthContext<BetterAuthOptions>`, which no configured auth's context
  matches.
- **Why.** The company is born at the Operations Central with no member, and Conexus never
  becomes one, so the operator invites an owner without a membership, which no endpoint admits. A
  later card declared the departure: the Central also invites an owner into an active company, since its card
  has it act on the people as an owner, so the rule "only a company with no member" is gone and the
  mail says "primeiro dono" only for a company with no member ("empresa ativa" in
  `owner-invitation.test.ts` also checks the subject). Members keep the native endpoints: the
  founder's answer A on the 4.2 code audit, 2026-10-17 ([delivery L12](../../.agents/references/delivery.md)).
  "convidar: o administrador pedindo dono…" in `invitations.test.ts` fails when a member's
  invitation is written by the adapter instead: the Hub no longer checks the creator role or an
  existing member itself. "renovar: o administrador renovando o convite de um dono…" fails when a
  member's renewal skips the endpoint. A member's cancel has no such test: the admission already
  requires `invitation: ["create"]`, every default role that holds it also holds `cancel`, and the
  endpoint writes the same status, so no test can tell the endpoint from the adapter there. The test
  "sem membro" in `platform/operations/company-records.test.ts` fails when the company is created by the
  endpoint; "recusas" guards that the adapter writes inside the Hub's transaction, which it joins
  through `runWithTransaction`. When
  the library changes, reread `getOrgAdapter`'s signature and these four methods.

### An invitation to use one app: the Hub's own table, since the library's invitation makes a member

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-invites.mjs:131-135`:
  `createInvitation` refuses an address with any open invitation in the company
  (`findPendingInvitation`, `adapter.mjs:762-777`). `:329`: the acceptance always writes the
  member. The library knows no invitation that does not make a member.
- **Hand-made piece.** `projects.app_invitation` (`projects/schema.ts`), written, read, accepted and
  canceled by `projects/app-invitations.ts`; the library's `auth.invitation` row keeps only the
  company's invitation. A company invitation leaves the address's open app invitations open; putting
  a member on an app's list closes the one open to their address on that Projeto
  (`cancelOpenAppInvitations`), and a person leaving the company closes the ones they sent
  (`cancelSentBy`). The link is `/invitations/{id}`, served by identity's routes, which pass an app invitation to Projects; the first password goes through
  `createPersonWithPassword` in `identity/person-with-password.ts`.
- **Why.** The founder's `I1` (2026-10-28): a person given an app is not a member (`C`)
  and may hold one invitation per app at once. The row moved out of the library's table so that no
  field of Projects lives in the identity table. "aceitar dá o app e não a empresa" in
  `projects/app-invitations.test.ts` fails if the acceptance writes a member; "o convite da empresa
  deixa os de app abertos" in `projects/app-invitations-company.test.ts` fails if a company
  invitation closes them; "o convite de app vencido não dá o app" fails without the deadline check.

### A person given one app: the Hub's own table, since the library's teams need a member

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-team.mjs:639-642`: adding a
  person to a team refuses one who is not a member of the company. `crud-invites.mjs:329`: an
  accepted invitation always writes the member. The library keeps no (person, app, role) pair for
  someone outside the company.
- **Hand-made piece.** `projects.app_access`, one row per Projeto and person (primary key
  `project_id, person_id`), with row-level security like `projects.project` and a cascade from the
  Projeto (migration `e18_app_access`). `projectAppsOf` in `projects/app-access.ts` is its one owner;
  `admitToApp` in `projects/hosts.ts` reads it on every call.
- **Why.** The founder's `C` (2026-10-28): a person from outside the company is not a
  member, and a role per person per app has no library home. A member's row is in the same table
  (part 2 of access). The tests of `projects/tables.test.ts`
  ("o acesso a um app: uma linha por pessoa, some com o Projeto, cada empresa as suas") and
  `app-access-journey.test.ts` fail without the table's key, cascade and policies. When the
  library changes, reread the team add and the invitation acceptance above.

### Deleting a company: the adapter, with the native route closed

- **Library line.** `organization/routes/crud-org.mjs:255`: with `disableOrganizationDeletion`
  the endpoint answers `ORGANIZATION_DELETION_DISABLED` before it reads the session. The adapter's
  `deleteOrganization` (`adapter.mjs:377`) deletes the members, the invitations and the company
  and returns the id whether or not a row was there.
- **Hand-made piece.** `deleteCompanyOn` in `identity/operated-companies.ts`, called by `remove` in
  `operations/company-records.ts` after the client's row is deleted. No check follows: the adapter returns
  no row count, and a read afterwards passes the same row policy as the DELETE. A correction and a
  deletion lock the company, then the operator's row, then the client, the order the invitations and
  the accept keep (`lockCompany` first).
- **Why.** Only the operator deletes, by the client's revision and name (code C38). The test
  "apagar só pela Central" in `sign-up.test.ts` fails when the endpoint opens; "apagar:
  concorrência" in `company-record-deletion.test.ts` deadlocks when the operator's row is locked before the
  company's.

### Taking a person out: native for members; changing a role: the Hub's, through the plugin's adapter

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-members.mjs:139` (remove),
  `:234` (update the role) and `:404` (leave). Each admits only a caller who is a member of the
  company (`:178`), which the operator is not. Each counts the owners and then writes, with no lock:
  the proof left 0 owners in 20 of 20 races (`:197-198`, `:291-298`, `:417-425`). Leaving
  runs no organization hook (`:404-434`).
- **Hand-made piece.** A member removes and leaves through those endpoints.
  `memberHooks` in `apps/server/src/platform/identity/member-hooks.ts` adds what the Hub owes a person
  who leaves: `beforeRemoveMember`, and `beforeLeave` through the Hub's `hooks.before`, release the
  conversations, then cancel the invitations the person sent and take their app access;
  `afterRemoveMember` and the after hook end their app sessions. `oneRoleHooks` in `one-role.ts`
  refuses a list of roles. The update-role endpoint is closed (`auth-closed-paths.ts`), so that hook
  is a second barrier that only a server-side `auth.api.updateMemberRole` call reaches: a role
  changes through `changeMemberRoleCommand` in `memberships.ts`, which admits a member who may
  change roles or the operator, holds the member's row and compares the role its author saw (code
  C38). The Central's removal uses `removeMemberCommand`, which admits the operator alone
  (`admitOperatorOnCompany`). Both take the company's lock, count the owners (`keepOwner`) and write
  through the adapter's `updateMember` and `deleteMember` (`organization/adapter.mjs:301`, `:311`).
  Three places refuse the only owner: the library, in its remove, role and leave endpoints
  (`crud-members.mjs:194-198`, `:284-298`, `:417-425`); `beforeLeave`, which refuses the only owner
  before it releases any access, because leaving runs no organization hook (`:404-434`) and the
  Hub's `hooks.before` runs before the endpoint; and `keepOwner`, on the Hub's commands.
  `beforeLeave` and `keepOwner` read `ORGANIZATION.creatorRole`, as the library does.
- **Why.** The Central acts on a company's people without being a member, and a role is not
  overwritten from a stale screen, which the library's endpoint cannot tell. The native last-owner
  count stays unlocked for members who remove or leave, a library defect (better-auth#13035) the founder accepted on
  2026-11-29 ([security S11](../guides/security.md)). Tests: "quem tira quem", "papel: cada célula",
  "último dono", "sair: o membro sai pelo leave nativo", "tirar: quem é tirado" and "tirar: se o
  gancho que solta o acesso falha" in `memberships.test.ts`; "Central: sem virar membro", "as rotas
  de pessoas do Hub são da Central" and "a porta da Central recusa um membro antes do operador" in
  `memberships-central.test.ts`. They stay three: joining `beforeLeave` and `keepOwner` asks to turn
  a `Failure` into an `APIError` and to open a Hub transaction before the leave endpoint, more to
  read for no gain. "último dono" in `memberships.test.ts` covers the library and `beforeLeave`;
  "Central: o único dono não sai nem perde o papel" in `memberships-central.test.ts` covers
  `keepOwner`. When the library changes, reread `deleteMember`, `updateMember`
  and the leave endpoint.

### Sign-in and sign-out are the library's endpoints, served by one catch-all route

- **Library line.** `better-auth/dist/api/index.mjs:168-176`. The attempt limit runs in the
  router's `onRequest`; `customRules` sets sign-in to 10 per minute per address.
- **Hand-made piece.** `registerAuthRoute` in `apps/server/src/platform/identity/auth-route.ts` hands the
  `/api/auth/*` request to `auth.handler`; `hooks.before` for `/sign-out` deletes the session row
  first and fails loud when the database is down, and `hooks.after` logs the session's life without
  the token.
- **Why.** The Hub has no session routes of its own, and the limit of
  [security S30](../guides/security.md) applies in the library's router. The test "limite: a 11ª
  tentativa" in `sign-in.test.ts` fails when the rule goes.

### An earlier link stops working when a new one is given

- **Library line.** `better-auth/dist/db/internal-adapter.mjs:853`. The library deletes a link only
  by its identifier, which it stores as a hash of the token, so a link whose token is gone cannot be
  addressed.
- **Hand-made piece.** `forgetLinks` in `apps/server/src/platform/identity/auth-hooks.ts`. It deletes the
  person's links by their stored value, the person's id, with Drizzle's `delete`, in the caller's
  transaction: the reset hook's own, which commits before the library writes the new link, or the
  invitation command's.
- **Why.** [Code C37](../guides/code.md). The test "com a pessoa ainda sem senha" in
  `first-person.test.ts` fails without it. The
  invitation password command consumes its reset token in the same transaction; it sends no link.

### Sign-out: the row first, then the cookies

- **Library line.** `better-auth/dist/api/routes/sign-out.mjs:49-54`. `signOut` logs and swallows a
  failed delete of the session row, then expires the cookies anyway.
- **Hand-made piece.** `apps/server/src/platform/identity/auth-hooks.ts`, `beforeHook`. It deletes
  the session row first, which fails the request when the database refuses. Only after that does the
  library's `signOut` run, which expires the cookies.
- **Why.** [Security S13](../guides/security.md). With the library's order, a database failure
  answers "signed out" to a session that is still alive. The test "sair com o banco
  fora" in `session.test.ts` fails without the piece.

### Who may act on a company: admission over the plugin's roles

- **Library line.** `better-auth/dist/plugins/organization/has-permission.mjs:27`, which with no
  dynamic roles answers from the static table through `hasPermissionFn` (`permission.mjs:3`). The
  plugin checks a role inside each of its own endpoints, and its reads
  (`/organization/list-members`, `/organization/list-invitations`) answer an outsider 403 and read
  the company's whole roster.
- **Hand-made piece.** `admit`, `admitCompany`, `admitOperatorOnCompany` and `admitOperator` in
  `apps/server/src/platform/identity/admission.ts`, through one table of actions. `admit` reads the
  person's member row, shared-locked when the action writes, and asks the access plugin's own
  `authorize` (`roleAllows` in `roles.ts`) over the table the plugin's routes read, so the two
  answer alike. The proof keeps the answers (`MemberProof.may`). The operator is
  the person whose admin plugin role is `admin`, read in the command's transaction (S11): never a
  member, admitted on the installation by `admitOperator`, and by `admitCompany` on any company, with
  or without members, under the company's lock when the action writes: it reads and changes the
  people as an owner and invites only an owner. Each answers a nominal proof, `MemberProof`,
  `CompanyOperatorProof` or `OperatorProof`, which the Hub's reads and writes require.
- **Why.** [Security S6, S7, S8, S10 and S11](../guides/security.md). An outsider, an unknown
  company and a role without the action get the same 404, with the reason only in the log. The tests
  "fora: o membro lê a empresa" and "fora: o operador não lê a empresa como membro" in
  `companies.test.ts` cover the doors, "um resolvedor" in `admission.test.ts` holds the Hub's
  answer to the library's, and `admission.check.ts` fails to compile when any of the three proofs
  can be forged.

### The lists the Hub reads itself, 50 rows a page

- **Library line.** `@better-auth/core/dist/db/adapter/factory.mjs:608`. A `findMany` without a
  limit reads `defaultFindManyLimit`, 100 rows. The plugin's `listInvitations` reads a company's
  invitations that way, in no order (`better-auth/dist/plugins/organization/adapter.mjs:793`), and
  `listMembers` pages by offset (`:188`).
- **Hand-made piece.** `readMemberships` and `readMembers` in
  `apps/server/src/platform/identity/companies.ts`, `readInvitations` and `readReceived` in
  `invitation-reads.ts`, with `pageOf` and `pageKey` of `infra/http/pages.ts`. Each reads in a fixed order, 51 rows for a page of 50, and the next page
  starts after the last row's id.
- **Why.** A list past 100 rows would lose rows silently, and a page by offset shifts when a row
  arrives. The plugin's `getInvitation` also refuses an invitation that is no longer pending
  (`crud-invites.mjs:508`), and the screen must say it expired or was accepted. The test "fora: a
  segunda página" in `companies.test.ts` reads past the first 50 rows.

### An app's rows, 50 a page by offset (Capacidade 1)

- **Library line.** `@neondatabase/serverless` 1.2.0 `sql.transaction` takes `{ text, values }` and
  `readOnly` (`index.d.ts:489-504`; `transaction()` at `:521-522` and `:892-893`); PostgreSQL 18 gives `limit` and `offset` as bound values and
  `left(("c")::text, n)` for the cut. Neither pages by a key's value: a table of an app may have no
  key, or a composite one of any type, and the page token is 64 characters.
- **Hand-made piece.** `apps/server/src/modules/apps/app-rows.ts` with `pageOf` and `pageKey` of
  `infra/http/pages.ts`: the offset travels inside the token (`Offset`, a positive whole number of at
  most nine digits), 51 rows are read for a page of 50, ordered by the primary key in key order or,
  with none, by `ctid`. The table's name comes from the catalog (`app-tables.ts`), quoted, and the
  count is a `union all` of `count(*)` over a `limit` of the cap plus one.
- **Why.** An exception to "The lists the Hub reads itself" above: those lists are the Hub's own
  rows, paged after the last row's id; the app's tables are the app's, and the page shows them as
  they are. Supabase's table editor pages by offset too, ordered by the key with `ctid` as the
  tiebreak.
- **Proof.** "dados: páginas pela chave" and "dados: tabela sem chave" in `app-data.test.ts`. It
  is a read, with no protection of ours to remove.
- **Not proved.** A page by offset shifts when a row arrives between two pages. A partitioned table
  repeats `ctid` across partitions
  (https://github.com/AI-Conexus/conexus/issues/937). The time of the count and of an
  offset past 10,000 rows on Neon was not measured.
- **Revisit when** the founder's use shows a page slow on a real company's table, or the Builder
  generates `PARTITION BY`.

### App invitations: the room and the pace are counted under the company's lock

- **Library line.** None: an app invitation is the Hub's own row. A member invitation uses the
  plugin's `invitationLimit` (`identity/organization.ts`), which counts
  `findPendingInvitations` with no lock (`organization/routes/crud-invites.mjs:171-176`), and the
  router's pace (below).
- **Hand-made piece.** `checkRoom` in `apps/server/src/platform/projects/app-invitation-invite.ts`.
  With the company's lock (`MANAGER_ORDER`), it counts the company's other live pending app
  invitations against `CAPACITY.openInvitations` (`INVITATIONS_FULL`), then the inviter's app
  invitations in the company inside `INVITATION_PACE`, 10 a minute (`INVITATIONS_EXCEEDED`).
- **Why.** The founder's numbers, [security S28](../guides/security.md) and
  [code C65](../guides/code.md). The test "o convite de app: o ritmo e as tentativas do link" in
  `app-invitations-company.test.ts` reaches the 429 on the 11th. No test reaches
  `INVITATIONS_FULL`.

### Renewing a live invitation and reissuing an expired one

- **Library line.** `better-auth/dist/plugins/organization/adapter.mjs:762-779` drops expired rows
  from `findPendingInvitation`. Native `resend: true` extends only a live invitation
  (`routes/crud-invites.mjs:131-165`); cancel writes even a terminal status (`:433-455`).
- **Hand-made piece.** `openOf` in `invitations.ts` finds the pending row without a clock. An
  explicit expired replacement compares its id/revision/email/role under the company lock, cancels
  through the plugin (a member's by the endpoint, the operator's by the adapter), stamps
  `superseded_at` and creates the same way, in one transaction. The old link reads EXPIRED. The new
  row's `replaces` retains the original request for complete attempt-key payload comparison.
  `invitation-management.ts` admits only the operator (`admitInvitingOperator`), on any company, and
  recognizes explicit canceled replay before comparing revision; accepted, declined and superseded
  rows cannot cancel. A member cancels with the library's `cancelInvitation` and renews with
  `inviteMember` and `resend: true`; the operator's renewal writes the new `expires_at` itself, as native resend computes it (`invitationExpiry` in
  `auth.ts`). Both advance revision and clear `mailed_at`.
- **Why.** The founder's 4.1 decision B. An expired row still holds the unique pending-address
  index, and the native cancel alone cannot distinguish replacement from explicit cancellation.
  The tests "o operador reenvia, cancela e convida de novo pelo convite de 4.1" and "empresa ativa"
  in `operations/owner-invitation.test.ts` cover the operator's path, and "reenviar" and "convidar de
  novo depois do prazo" in `identity/invitations.test.ts` cover the member's.

### Three reads through the library's internal adapter

- **Library line.** `better-auth/dist/db/internal-adapter.mjs:652`, `:732` and `:275`.
  `findUserByEmail`, `findCredentialAccount` and `listUsers` belong to the adapter the library
  gives its plugins, and the Hub reaches them through `auth.$context`, which the library documents
  for no application. Creating a person has the public `auth.api.createUser` of the admin plugin
  (`better-auth/dist/plugins/admin/routes.mjs:196-214`, which runs inside `runWithTransaction` and so
  joins the command's open transaction), and the Hub uses it.
- **Hand-made piece.** `createFirstPerson` in `apps/server/src/platform/identity/first-person.ts` and `hasPassword` in
  `auth.ts`. They read the person by
  e-mail, whether she has a password, and whether the installation has anyone, inside the command's
  transaction, and parse each row as [code C27](../guides/code.md) says: a person against the
  contract's `Person`, an account against its password.
- **Why.** The public reads need a session (`/admin/list-users`) or return no password state, and
  these run before anyone is signed in. The reads join the command's transaction through
  `runWithTransaction`. When the library changes, reread `$context` and these three methods. The
  tests "com a pessoa ainda sem senha" in `first-person.test.ts` and "password" in
  `invitation-link.test.ts` cover them. The tests "id vazio" in `first-person-rows.test.ts` and
  "empty name" in `invitation-link.test.ts` fail without the person-row parse.

### A password link's token goes back to the command that asked for it

- **Library line.** `better-auth/dist/api/routes/password.mjs:82`. `requestPasswordReset` answers
  only a status and hands the token to `emailAndPassword.sendResetPassword` alone.
- **Hand-made piece.** `linkTokenOf` in `apps/server/src/platform/identity/auth.ts`. The configured
  `sendResetPassword` gives the token to the `AsyncLocalStorage` slot of the call that asked, and
  the first-person command builds its link; the invitation command spends the token immediately.
- **Why.** [Security S36](../guides/security.md): the token reaches only the command, never an
  e-mail sent inside the library's call or a log. Building the token ourselves would copy the
  library's private identifier format. The test "com a pessoa ainda sem senha" in
  `first-person.test.ts` reads its link; `password-write.test.ts` proves the invitation writes a
  password and session without a second e-mail.

### The invitation's e-mail leaves after the commit and is marked when answered

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-invites.mjs:230`. The plugin
  sends through `sendInvitationEmail` inside its own call, so inside the Hub's transaction, and it
  keeps no record that an e-mail left.
- **Hand-made piece.** A member's invitation to the company is the library's: the Hub's
  `sendInvitationEmail` (`identity/invitation-hooks.ts`) writes the words and the link, logs a send
  that fails and marks nothing. For the operator's invitation of an owner and for an app invitation,
  which the Hub writes itself, `mailInvitation` in
  `apps/server/src/platform/identity/invitation-mail.ts` sends
  after the commit and sets `mailed_at` once the provider answers delivered, queued or a permanent
  bounce, and answers which (`MailOutcome`). The Hub's route answers `MAIL_BOUNCED` to an
  invitation to a refused address; a client's registration still answers 201 with `mailBounced`, and the Central
  shows "Esse endereço não recebe e-mails." only while that invitation is the client's live one,
  after which the address shows as an ordinary "Aguardando o administrador" invitation. A
  replay with the same attempt key of a pending, unexpired, unmarked invitation answers the mail
  data again, so the route sends again: delivery is at least once. The mark compares the sent
  revision, so a late reply for an earlier send cannot mark a renewed invitation. `mailed_at` is an
  additional field with `input: false`, which leaves it out of the plugin's request body
  (`better-auth/dist/db/to-zod.mjs:17`).
- **Why.** [Code C37](../guides/code.md). Sent inside the transaction, a slow provider holds the
  company's lock, and a rollback after the send mails an invitation that does not exist; sent after
  the commit with no record, a Hub stopped before the send leaves a replay that mails nothing
  (founder, 2026-10-15, "A"). The test "o endereço do administrador recusado pelo provedor" in
  `operations/owner-invitation.test.ts` reads the mark on a bounced address. No test covers the
  replay that sends again, a send whose mark fails, or the revision comparison.

### The library writes its timestamps with the application's clock

- **Library line.** `better-auth/dist/plugins/organization/adapter.mjs:738-743` writes an
  invitation's `expires_at` from `getDate` (`utils/date.mjs`, `Date.now()`) and its `created_at`
  from `new Date()`; `better-auth/dist/db/internal-adapter.mjs:785` writes a password link's
  `created_at` the same way. The plugin tests its own deadline with `new Date()`
  (`crud-invites.mjs:272`, `:508`).
- **Hand-made piece.** None. The Hub's own comparisons of those columns run in SQL against
  `statement_timestamp()`, the database's clock, and `mailed_at` is written with it
  (`invitations.ts`, `invitation-mail.ts`).
- **Why.** The Hub could not compare in the application's clock without reading each row back, and
  it could not make the library write the database's clock without replacing its adapter calls
  (C75). So one query judges every row with one clock, and a skew between the server and the
  database moves a deadline or a pace by that skew. No test plants a skew; the question is open for
  a deployment whose clocks differ by more than the pace's seconds.

### Accepting: the recipient first, then the company's lock

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-invites.mjs:272-283`. The
  accept checks the invitation's state before its recipient, so another person learns whether it
  is open, and it counts the members with no lock, so two accepts at once both pass the limit.
- **Hand-made piece.** None. A company's invitation is accepted by the library's own
  `/organization/accept-invitation`, with no Hub route, recipient check or company lock in front of
  it, as the founder decided on 2026-11-29. The library's two limits stay open: another person
  learns whether the invitation is open, and two accepts at once can both pass the member limit.
  The Operations Central keeps its own locks.
- **Why.** Native before custom ([code C75](../guides/code.md)). `invitations.test.ts` covers the
  library's accept through the Hub's door.

### Public invitation responses and terminal replay

- **Library line.** `better-auth/dist/plugins/organization/routes/crud-invites.mjs:272,357-401,508`.
  Reads require a signed-in recipient and refuse terminal invitations; rejection requires a session;
  acceptance refuses an already accepted invitation. The default opaque id proves delivery to the
  invited address (`:29-36`).
- **Hand-made piece.** `readReceived` returns the card's `InvitationView`, without company details
  for terminal anonymous links or another session. `invitation-plugin.ts` declares the two endpoints
  the library lacks for an invitee with no session: `/invitation/password` creates the person with
  their password (`person-with-password.ts`) and `/invitation/decline` writes `rejected`; a
  declined invitation answers the same again, and a closed one answers `INVITATION_CLOSED`.
- **Why.** An invitee with no account has no session, so the library's accept and reject cannot
  serve them. `invitation-password.test.ts` and `invitation-link.test.ts` cover the endpoints.

### Invitation attempts counted by the native router outside the business transaction

- **Library line.** `better-auth/dist/api/index.mjs:168-176` invokes rate limiting from the router;
  `auth.api` skips it. `api/rate-limiter/index.mjs:262-278` applies custom path rules.
- **Hand-made piece.** None. `auth.ts` gives `/invite-member`, `/invitation/password` and
  `/invitation/decline` a `customRules` entry each, so the library's router counts them by address,
  before the business work and apart from whether the request is refused.
- **Why.** [Security S28](../guides/security.md). The tests for the paced endpoints in
  `invitation-password.test.ts` and `invitations.test.ts` reach 429 after the allowed attempts.

### Password recovery: the library's reset link, with a hook for the pace

- **Library line.** `better-auth/dist/api/routes/password.mjs:21-85` (`requestPasswordReset`
  creates the link and hands the token to `sendResetPassword`; for an unknown address it only
  simulates a lookup) and `utils/password.mjs:34` (`revokeSessionsOnPasswordReset` deletes the
  person's sessions in the transaction that spends the link and writes the password). The Hub
  serves the endpoints themselves, `/api/auth/request-password-reset` and `/api/auth/reset-password`,
  and the library's router counts them (`customRules`: 3 requests per 60 s per address).
- **Hand-made piece.** `beforeHook` for `/request-password-reset` in `identity/auth-hooks.ts`: for a
  person with no password, or with a link younger than a minute, or already being asked, the hook
  answers the library's own reply and creates nothing; otherwise it forgets the earlier link in its own
  transaction (`database.installation`), committed before the library writes the new one. `sendResetPassword` hands the link to the command that waits for it
  (`linkTokenOf`, the first person) or sends the recovery e-mail, which the library's background
  task runs after the answer; an unavailable provider is logged as `MAIL_UNAVAILABLE`, never
  answered. The library has no per-person pace.
- **Why.** Founder: 3A (the answer is the same whether or not a mail leaves), P2 (every
  link 1 hour), P3 (one mail per person per minute), 4A (a recovery ends the other sessions). The
  tests in `password-recovery.test.ts` fail without each piece. A mail still in flight when the Hub
  stops is lost; the person asks again.

### The leaked-password check is the library's plugin

- **Library line.** The `haveIBeenPwned` plugin checks inside the reset endpoint (and the
  administrator's create-user) and sends the first five characters of the password's SHA-1 hash to
  `api.pwnedpasswords.com`. Its `isPasswordCompromised` (`plugins/haveibeenpwned/index.mjs`) takes
  no `signal`, and any failure of the service comes back as one 500 with no code.
- **Hand-made piece.** None: `haveIBeenPwned()` is installed as is. The Hub maps the library's
  `PASSWORD_COMPROMISED` to its own failure for the invitation's password, which it writes itself.
- **Why.** [Security S36, S41](../guides/security.md). No test reaches the real service. In-process
  tests use the `fetch` that `createTestDatabase` plants (`testing/test-password-service.ts`).
  Hubs that tests spawn load `testing/test-password-preload.ts`. The Docker image test
  (`tests/e2e/invitation-image.test.ts`) blocks the host with `--add-host` and sets the password in
  the database. The password-check tests cover the protections.

### The Mastra login receives the Hub's own Better Auth instance, typed once

- **Library line.** `@mastra/auth-better-auth/dist/index.d.ts:31` (`auth?: Auth`) and
  `dist/index.js:520`, `:552`, `:855-880`. Given an `auth`, `init` returns at once and the provider
  migrates nothing, so it builds no libsql dialect and writes no table. `authenticateToken` reads
  only the request's `Cookie` header, asks `auth.api.getSession`, and answers `null` for every
  failure, a database that is down included. It reads neither the 8 h total nor the renewed
  `set-cookie`. The option's type is the bare `Auth`, to which no configured instance is assignable,
  its `$context.adapter` being invariant there (`tsc` at `@mastra/core` 1.83 and
  `better-auth` 1.7.28).
- **Hand-made piece.** `auth` in the object `createIdentity` returns, read only by the Mastra host,
  never by a subject. `modules/agents/mastra/mastra-login.test.ts` builds the provider over it with one
  `@ts-expect-error` at that boundary, as `auth.ts` does for `getOrgAdapter`; it breaks the day the
  library's type fits, and then goes.
- **Why.** [Code C75](../guides/code.md): the native provider reads the session the Hub already
  keeps, so no second login is written. The cases of that test read what the provider
  returns: "prazo total" fails without `capAtTotalLifetime`, since the provider does not read the
  total, and every case fails to compile without `auth` in the object. The 401 for a database that
  is down is the provider's, not the Hub's 503.

### The seal of a stored credential

- **Library line.** `better-auth/crypto` 1.7.28 has `symmetricEncrypt` and `symmetricDecrypt`, with
  versioned keys (`SecretConfig`, an envelope of the form `$ba$<version>$`). A prototype showed that
  a version 1 blob opens under a current version 2 configuration, so rotation exists. Its cipher is
  `managedNonce(xchacha20poly1305)` with no associated data: a blob sealed for company A's row
  opened with no context and returned the plaintext.
- **Hand-made piece.** `seal.ts` (AES-256-GCM from `node:crypto`, the seal bound to its row),
  `secret.ts` (the value that never prints) and `reseal.ts` (moves one sealed value to the current
  key), all in `apps/server/src/infra/`. `apps/server/src/reseal.ts` runs it after each deploy's
  migrations.
- **Why.** [Security S32](../guides/security.md): copying the ciphertext to another row must change
  its identity, and the library does not bind a blob to a row. Carrying the context inside the
  plaintext would be hand-written code again and would change the format of every sealed row. The
  rotation the library has is not the gap. Revalidate when `symmetricEncrypt` takes associated data.

### Who is in a Projeto

- **Library line.** `better-auth/dist/plugins/access/access.mjs:48-73`: a role's `authorize`
  answers a resource and its actions, with no id of the instance. A team
  (`plugins/organization/organization.mjs:624-660`) keeps only its id, its person, `membershipKey`
  and `createdAt` for each member, with no extra field, and adding someone to it asks
  `member: update` (`organization/routes/crud-team.mjs:633-639`).
- **Hand-made piece.** The table `projects.project_member` in
  `apps/server/src/platform/projects/schema.ts`: one row per person in a Projeto, with `creator`.
- **Why.** Run on 1.7.28: a role with `project: ['read']` answers success to a request that carries
  another Projeto's id, the same answer as without one, and refuses a resource named
  `project:<id>` as unknown. The library has no permission per Projeto. A team could keep who
  created the Projeto in a field of its own (`team.additionalFields`; its member rows take none),
  but the Developer does not hold `member: update`, and the teams are already the groups of the data
  grants. The shape is Lowcoder's (`81f1134`, `ResourceRole.java:20-22`): a permission row per
  resource, the creator's being the owner's.
- **Proof.** `projects/project-member-tables.test.ts`.
- **Revisit when** Better Auth authorizes one instance of a resource.

### Data grants: the Hub's own table, since a library team holds no role and a member holds one

- **Library line.** `better-auth/dist/plugins/organization/organization.mjs:584-662`: `team` has
  only `name`, `memberCount`, `organizationId`, `createdAt` and `updatedAt`, and `teamMember` only
  `teamId`, `userId`, `membershipKey` and `createdAt`. `:663-675`: a dynamic role
  (`organizationRole`) belongs to the company, and a member holds one role.
  `plugins/access/access.mjs:47-58`: `authorize` takes only a resource and its actions, never the id
  of a connection or a table.
- **Hand-made piece.** The table `access.data_grant` (`apps/server/src/modules/access/schema.ts`), a
  grant to a person, a group or the whole company over a connection, a tool, a lake layer, a lake
  table or a treatment's model, and `reachOfOn` in `access/granted-reach.ts`, which adds up what one
  person's grants reach, read in the caller's transaction.
- **Why.** The library keeps no grant on one instance of a resource. "vence o maior: dois grupos
  somam, e nada nega" and "cascatas" in `access/data-grants.test.ts` fail without the sum and the
  table's cascades. When the library changes, reread the team schema and `authorize`.

### The agents' data contract has no reader

- **Library line.** None: the contract (`CompanyData`) is the Hub's own.
- **Hand-made piece.** No reader since the old harness left (#1523): `main.ts` leaves out `data` and
  `access`, until the Hub's read of the lake ([#1647](https://github.com/AI-Conexus/conexus/issues/1647), M2) and
  the agent's ([#1691](https://github.com/AI-Conexus/conexus/issues/1691), M4) wire both. The two app-data doors without a
  reader, `apps/builder-data.ts:46` and `apps/index.ts:125`, turn `SILENT` into `NOT_FOUND`; those
  cards pass them through `reachFailureOf` when they wire them.
- **Why.** The contract is the one the other track reads ([delivery L1](../../.agents/references/delivery.md)), so
  it stays until #1691, the first reader of company data by an agent.

## TanStack Router 1.170.44: stable public-page data

- **Native.** Route `loader` supplies a snapshot through `useLoaderData`; `beforeLoad` supplies
  derived route context, read through `getRouteApi().useRouteContext` as the app guard already does.
- **Choice.** `/set-password` captures the fragment token in its loader, not the live location
  during departure. The root supplies only the initial destination derived from the session query;
  screens do not infer or copy a session. NOT_FOUND consumes INITIAL through one shared reader.
- **Proof.** The held-navigation regression in `set-password-form.test.tsx` catches the original
  live-location implementation when restored. `states.test.tsx`/`__root.test.tsx` exercise both
  initial destinations. Invitation success stays visible while refresh is held, hides obsolete
  actions, and does not follow navigation to another invitation (`invitation.test.tsx`). The
  founder-approved [code C48](../guides/code.md) wording exception remains on closing.

## shadcn: nonurgent Notice

- **Native comparison.** The Base UI registry's `alert.tsx`, obtained with the maintainer CLI,
  defines `role="alert"` and callout variants. Its docs describe a callout for user attention.
- **Choice.** The card's Notice is instead one native `role="status"` paragraph with `{children}`,
  no title, variant or dismiss state. Login, invitation send and password success consume it.
  `states.test.tsx` checks polite status without an urgent alert. This remains a status owner,
  not another alert implementation or a toast.

## React Email 6.11.0 and renderer 2.1.0

- **Native reference.** Documenso `cd0cc5febcbb76ec7e5ecb75c0b8c65ab8432198`,
  `packages/email/render.tsx:6,65,92` renders React Email at send time. Installing that runtime
  directly is the measured alternative of 117 packages/68,136,787 bytes, including CLI tools.
- **Packaging.** Native esbuild 0.28.2 bundles, for us, `invitation-email.tsx` (which also exports the
  recovery template of `password-recovery-email.tsx`; both sit in the page of `mail-frame.tsx`) and
  `treatment-email.tsx` of the notifications (in the same page through
  `identity/public-mail.tsx`) as two ignored ESM artifacts, one command each, with
  React/DOM 19.2.4 pinned independently from the web. Native aliases resolve those
  versions; the build replaces the dependencies' development-mode constant. No runtime environment
  branch or template substitution is added. `invitation-render.d.mts` and `notification-render.d.mts`
  own the ports used by source and consumer. Local prestart/pretest, pree2e and the image
  build generate the same artifacts.
- **Why.** The approved 4.1 packaging decision keeps send-time escaping and native HTML-to-text
  conversion without the CLI runtime installation. The generated module measures 745,905 bytes.
  `invitation-email.test.ts` sends through the Hub and HTTP provider fake;
  `tests/e2e/invitation-image.test.ts` exercises the final image's first-person CLI, login, company
  and invitation HTTP doors and receives the bundle's HTML/text at that fake. Runtime installation
  uses pnpm `--prod --no-optional` (card #1797; before it, npm `--omit=dev --omit=optional`):
  devOptional packages require both omissions. This
  removes the mail/build tools and pre-existing drizzle-kit peer chain, not required direct
  server dependencies. React/DOM remain Better Auth peers resolved from the web's production
  dependencies, as in the U2 baseline; carry that remainder to closing. Same-base full-image
  `.Size`, from the npm era: U2 baseline 146,474,446 bytes, integrated image 93,399,171 bytes
  (53,075,275 fewer). These are whole-Hub sizes, not the study's isolated mail-layer delta.
  Full-image `.Size` measured on 2026-12-03: npm 173,815,486 bytes, pnpm 170,323,433 bytes. Inline colors/tables/system
  fonts are mail-client exceptions to [design V3 and V17](../guides/design.md), not patterns for Hub screens; carry them to
  closing.

## Fastify 5.12.5

### `serve` parses the body and checks the reply

- **Library line.** `fastify/types/type-provider.d.ts:9-13` and `:69-77`. A type provider types a
  request's parts from the route's schema, and `setValidatorCompiler` and `setSerializerCompiler`
  (`fastify/fastify.js:727`, `:740`) let a Zod schema validate the body and serialize the reply.
- **Hand-made piece.** `serve` in `apps/server/src/infra/http/http.ts` and `routeOf` in
  `apps/server/src/infra/http/operation-route.ts`. `routeOf` builds the route's Fastify `schema` from
  the operation (path parameters, query, body, the `Idempotency-Key` header and a reply per status)
  and `fastify-type-provider-zod` 7.0.0 validates it: `baseServer` sets its `validatorCompiler` and
  `serializerCompiler`. Fastify reads the path parameters first and the route's `errorHandler`
  answers them with `NOT_FOUND`; the header, query and body fail as `REQUEST_MALFORMED` through
  `failureOf`, and a reply the schema refuses is a `ResponseSerializationError`, answered as
  `INTERNAL_UNEXPECTED`. `serve` sets the reply's cookies from the handler's `Answer`.
- **Why.** [Code C31 and C14](../guides/code.md). Through the generic `serve`, the provider types
  the body as `unknown`, and it has nothing for the `person` of a route that requires a session, the
  `Headers` or the cookies of an `Answer`; the types of the handler's input stay `serve`'s. The
  tests "corpo fora do esquema" and "o corpo lido pelo esquema da operação volta" in `http.test.ts`
  cover it, and "fora: o membro" in `companies.test.ts` covers a malformed path parameter
  answering `NOT_FOUND`.

### A write's signal follows the reply, not the request

- **Library line.** `fastify/lib/request.js:218-229`. `request.signal` aborts on the request's
  `close`, which Node emits once the body is read, not when the client leaves.
- **Hand-made piece.** `untilClientLeaves` in `apps/server/src/infra/http/reply-lifetime.ts`. It aborts when the
  reply closes before it finished; `whenReplyEnds` runs `Answer.afterReply` on `close`, since `finish`
  never comes for a client that left (the test "desconexão" covers it).
- **Why.** With `request.signal`, every e-mail a write sends after reading its body is aborted
  (U4: the request's signal reaches the mail adapter). The test "registro" in
  `invitation-journey.test.ts`, against a Hub on a real socket, covers it.

## Platform: pg 8.23.1, Drizzle 1.0.0-rc.4, Fastify 5.12.5 and Node 24

### A page starts after a row: the row value is SQL

- **Library line.** `drizzle-orm/sql/expressions/conditions.js:101`. `gt(left, right)` renders
  `left > right` for any `SQLWrapper`, and a select builder as `right` renders as a parenthesized
  subquery. The builder has no row value, so the pair `(name, id)` cannot be built from columns.
- **Hand-made piece.** `after` in `apps/server/src/infra/http/pages.ts` and its four callers,
  `readMemberships` and `readMembers` in `platform/identity/companies.ts`, `readInvitations` in
  `invitation-reads.ts` and the client list in `platform/operations/company-records.ts`. The pair
  is a `sql` template over the tables' own columns; the anchor row is a Drizzle select, scoped as
  its list is. Only the pair is hand-written.
- **Why.** [Code C44](../guides/code.md): a page that does not shift when a row arrives is a keyset
  on a unique tie-break, and names repeat, so a single-column `gt` cannot express it. The test
  "lista: só as empresas de quem pede" in `companies.test.ts` covers the anchor's scope. The
  library's tables hold no row policy since the auth card's U2, so the anchor's own filter is the
  only guard there.

### Every transaction opens in a scope

- **Library line.** `drizzle-orm/node-postgres/session.js` (1.0.0-rc.4): `transaction` begins with
  the isolation and access mode it is given and nothing else; neither Drizzle nor pg sets a role or
  a setting for one transaction. Better Auth's adapter runs on the transaction it is handed
  (`@better-auth/core/dist/context/transaction.mjs`). PostgreSQL offers `SET LOCAL ROLE` and
  `set_config(name, value, true)`, both undone at the transaction's end.
- **Hand-made piece.** `enter` in `apps/server/src/infra/database/database.ts`. `read` and `command`
  take a `Scope`; the transaction first switches to the scope's role, a constant of
  the program, and sets `conexus.company_id`, `conexus.person_id` and `conexus.invitation_id` as
  bound values, which the row policies of decision 0039 read through `scoped`. A failure there
  ends the transaction before the work runs, mapped by `databaseFailure` as a failure of any of its
  queries. `installation` stays in the Hub's login, for the installation's own rows, the boot's checks
  and the first administrator. `installation` and `installationRead` also read the
  apps' handoffs and sessions, found by hash before the company is known, and call
  `projects.project_of_host` for a Projeto's host: `hub_runtime` holds USAGE on `projects` and no
  table right there (`isolation-apps.test.ts`). No `AsyncLocalStorage` carries a company: the scope
  is an argument.
  `installationRead` reads the status page's starts in a read-only, repeatable-read transaction.
  `FOR SHARE` and `FOR NO KEY UPDATE` need the UPDATE grant and policy, so a scope that locks a row
  holds UPDATE on it, on one column no command writes where it only locks.
- **Why.** Decision 0039 and [data D20, D25](../guides/data.md). In `isolation.test.ts`, "filtro
  esquecido" fails without the role switch and with the member policy
  opened; "o tipo" fails when a read stops naming its scope.

### The operator's administrator, answered by one function (provisional)

- **Library line.** PostgreSQL 18 expands a policy's subqueries with the policies of the tables they
  read, and refuses a cycle: auth.member's operator policy reading auth.user, whose operator policy
  reads auth.member for the owners, fails with "infinite recursion detected in policy".
- **Hand-made piece.** `auth.is_installation_administrator(person)`, migration
  `installation_administrator_check`: `SECURITY DEFINER`, `search_path` fixed, owned by
  `hub_administrators`, which cannot log in and reads only the administrators' `id` and `role`
  through its own policy; only `hub_operator` executes it. `ADMINISTRATOR` in `identity/schema.ts`
  puts it in every operator policy. Firstmate chose it provisionally on 2026-10-17; it waits for the
  founder's word, beside the U2 list.
- **Why.** The card's rule that every operator policy needs an installation administrator
  (security S11) with the Central's owners in auth.user. "operador sem papel" in
  `isolation.test.ts` fails without the check on operations.client.

### A deadline on every checkout of a database connection

- **Library line.** `pg/lib/client.js:702`. `query_timeout` times one query and leaves the
  connection open with the query still running, and `pg-pool/index.js:392` returns such a client to
  the pool. `statement_timeout` and `idle_in_transaction_session_timeout`, set on `hub_runtime`, are
  the server's and cannot fire across a dead network.
- **Hand-made piece.** `openDatabase` in `apps/server/src/infra/database/database.ts`. On the pool's
  `acquire`, a 15 s timer destroys the client's socket, and `release` clears it. The release itself
  is the library's: `pg-pool/index.js:392` removes a client whose socket is gone
  (`!client._queryable`), and Drizzle's `transaction` commits or rolls back before it returns
  (`drizzle-orm/node-postgres/session.js:54-61`), so a refused command keeps its connection. The
  test "password: an unknown link leaves the transaction pool connection reusable" in
  `invitation-link.test.ts` covers it.
- **Why.** [Code C57](../guides/code.md): nothing native bounds a whole checkout on the client. The
  tests "uma consulta da biblioteca sem resposta cai no prazo de 15 s" and "uma leitura parada além
  do prazo" in `database.test.ts` cover the deadline and that it is the database's failure.

### The Hub refuses to serve a database behind its migrations

- **Library line.** `drizzle-orm/pg-core/async/session.js:136`. `migrate()` compares the shipped
  migrations with `drizzle.__drizzle_migrations` inside itself and exports no check; only
  `readMigrationFiles` is public.
- **Hand-made piece.** `assertMigrated` in `apps/server/src/infra/database/database.ts`. It reads the name
  and hash of each applied migration from that table and compares them with the shipped files.
- **Why.** The Hub runs as `hub_runtime`, which may not migrate, and a Hub on an older schema must
  stop with `DATABASE_BEHIND` or `DATABASE_MIGRATION_CHANGED`. The piece depends on the table's
  shape, which is not a documented contract (`upgradeIfNeeded` changes it), so a Drizzle upgrade
  rereads it. The tests "atrasado" and "mudada" in `boot.test.ts` cover it.

### A malformed request is answered in problem+json with the security headers

- **Library line.** `fastify/fastify.js:963`. The default `clientErrorHandler` answers plain JSON
  with no security headers and no trace id, and `@fastify/helmet` sets its headers only in
  `onRequest` hooks (`@fastify/helmet/index.js:36`, `:52`), which a request that matches no route
  never runs.
- **Hand-made piece.** `answerClientError` and the `frameworkErrors` option in
  `apps/server/src/infra/http/http.ts`. Both answer `REQUEST_MALFORMED` in problem+json, apply the
  helmet middleware by hand and log the line of C54.
- **Why.** [Code C51](../guides/code.md) and [security S24](../guides/security.md). The tests
  "Content-Length errado", "linha malformada" and "caminho com porcentagem malformada responde 400
  em problem+json, com cabeçalhos e log" in `main.test.ts` cover it.

### One log line per request, by code

- **Library line.** `fastify/lib/log-controller.js:50` and `:68`. Fastify's request logging
  writes two prose lines per request, "incoming request" and "request completed".
- **Hand-made piece.** `logServed` in `apps/server/src/infra/http/http.ts`, with
  `disableRequestLogging`. It writes `REQUEST_SERVED` with the route, the status and the duration;
  `genReqId` and `requestIdLogLabel` stay native.
- **Why.** [Code C54 and C50](../guides/code.md): one line per request, and a message is a code. The
  test "log por pedido" in `main.test.ts` covers it.

### The mail provider's reply is read up to a cap

- **Library line.** Node 24's global `fetch` has no size cap on a reply. undici's
  `Agent({ maxResponseSize })` has one, but the `undici` bundled with Node refuses that dispatcher
  through the global `fetch` (`UND_ERR_INVALID_ARG`), so the cap would need a separate `undici`
  dependency. The Cloudflare SDK 7.3.0 reads the whole body and retries twice.
- **Hand-made piece.** `cappedText` in `apps/server/src/infra/http/capped-text.ts`, which `mail.ts`
  calls with 16 KiB. It reads the reply stream and stops at the cap.
- **Why.** [Code C59](../guides/code.md), and no dependency for about 12 lines. The test "correio:
  resposta acima de 16 KiB é MAIL_UNAVAILABLE, num só pedido" in `mail.test.ts` covers the cap.

### The apps' Workers through Cloudflare's API

- **Library line.** The Cloudflare SDK 7.3.0 has the namespace's script upload and the asset upload
  session, and takes `maxRetries: 0`, a `timeout`, a caller's `signal` and per-call `headers`. It
  also takes a `fetch` option (`client.d.ts:183`), so a cap on the reply would pass through it, as
  `capReplies` does for Neon ([the Neon entry](#the-size-of-a-reply)). A prototype against a local
  server confirmed it: a reply with no `Content-Length` that grew to 50 MiB ended with an error at
  about 1 MiB. The upload does not fit. `scripts.update`
  (`resources/workers-for-platforms/dispatch/namespaces/scripts/scripts.mjs:38-45`) forces
  `Content-Type: application/javascript` on a multipart body with no `boundary`, and spreads the
  metadata into fields (`metadata[main_module]`, `metadata[tags][]`). The code sends one `metadata`
  part with JSON, the shape decision 0043 measured. `wrangler` 4.151.1 uploads from a command line,
  not from the Hub's process.
- **Hand-made piece.** `createCloudflareApps` in `apps/server/src/infra/cloudflare/cloudflare.ts`: the asset
  upload session, its buckets and the script's multipart `PUT`, the `GET` and the `DELETE`, over
  `fetch` with one `AbortSignal` per call and `cappedText` at 1 MiB. A `10021` is a version that
  does not start (decision 0046); a `10007` is a script already gone.
- **Why.** [Code C57, C59](../guides/code.md). The repository does not depend on the SDK, and
  changing only the other three calls would leave two transports in one adapter, for about 40
  lines. The upload is the reason to stay: the SDK's `PUT` of the script does not send the form
  that the code sends today. The prototype did not call Cloudflare, so that Cloudflare would refuse
  the SDK's form is inferred, not run. The tests in `cloudflare.test.ts` cover the cap and check each
  request's shape and the asset hash, the SHA-256 of the base64 and the extension as Cloudflare's
  direct-upload guide writes it. Revalidate when the SDK's `update` sends the metadata as one JSON
  part.

## TanStack Query 5.104.0, Better Auth 1.7.28 and the browser's `fetch`

### The Hub client: one address, one reply schema, one closed failure table

- **Library line.** `@tanstack/react-query/src/queryOptions.ts:257-258` and
  `mutationOptions.ts:87-95` return their input unchanged. They derive no address and check no
  reply. Better Auth's `createAuthClient` (`client/config.mjs:38-55`) builds the library's own
  endpoint client, not the Hub's operations. The browser's `fetch`, `URL` and `Response.json` carry
  no contract.
- **Hand-made piece.** `packages/client/src`: `createHubClient`, `HubFailure`, the reply and
  `Problem` readers and the address, on `fetch`, `URL`, `AbortSignal.timeout` and `any`, and Zod
  `safeParse`; and, in `apps/web/src/lib/hub.ts`, `sentenceOf`, `readOrNotFound`,
  `idOrNotFound` and `hubQuery`'s keys.
- **Why.** [Web W9](../guides/web.md) and [code C28](../guides/code.md): the screens call the
  operations of `packages/contracts` and no second contract; a client generated from the OpenAPI
  document would be that second copy and would drop the reply's Zod parse. A native HTTP status
  cannot say whether a write committed, so each row of the failure table says whether a whole answer
  with its code settles the outcome (`settles` in `packages/contracts/src/core/failures.ts`). The tests in
  `packages/client/src/client.test.ts` (cut body, deadline, edge HTML, definite and uncertain
  failure) cover it, with "resposta que não decide" for a failure that does not settle the outcome.

### A write that must survive a lost reply

- **Library line.** `@tanstack/query-core/src/mutation.ts:295-313` defaults to zero retries.
  `mutationCache.ts:195-210` (`canRun`) serializes a `scope.id` and does not deduplicate or keep a
  key across an uncertain reply. React Hook Form 7.90.0 `isSubmitting` tracks a submission, not
  whether the Hub committed.
- **Hand-made piece.** `useAttemptKey` in `apps/web/src/lib/attempt-key.ts`. It keeps the
  attempt key until the Hub's answer settles the outcome.
- **Why.** [Code C37](../guides/code.md) and [web W24](../guides/web.md). The two-click and
  uncertain-reply tests in `register-company-form.test.tsx` and `invite-form.test.tsx` cover it.

## Node 24.21.0

### Test output that refuses a skipped test without a reason

- **Library line.** `node:test/reporters` `spec` and the `TestEvent` stream. Node formats the events
  and imposes no `opt-in:` reason or Conexus log-line format.
- **Hand-made piece.** `scripts/test-reporter.ts`. It composes `spec()` and adds the policy checks
  on the events, and the ten slowest tests of the run to `$GITHUB_STEP_SUMMARY`. `spec()` prints each
  test's duration in the log but ranks nothing and writes no summary, and `node:test` has no
  reporter that does; the `junit` and `tap` reporters carry the durations but need a second script
  to read them. The test "a lista dos mais lentos" in `test-reporter.test.ts` covers the table.
- **Why.** [Testing T4](../guides/testing.md). It cannot see the pipes of a Hub spawned by a test,
  so `startHub` in `apps/server/src/testing/test-database.ts` is a second entry point. Both decide
  what a log line is through one `parseLogLine` (`scripts/log-line.ts`, the row below). The test
  "linha crua: recusa" in `scripts/test-reporter.test.ts` covers the raw-line refusal, "linha crua:
  um Hub iniciado que imprime" in `test-database.test.ts` the spawned Hub's, and the other tests in
  `test-reporter.test.ts` the rest of the policy.

### A log line: one top-level `level`, read from the text

- **Library line.** `JSON.parse` (ECMAScript) returns the object with one value per key: of a
  repeated key only the last survives, and a nested object's keys are indistinguishable from the
  top level's once parsed. It gives no key order, no count and no duplicate report.
- **Hand-made piece.** `topLevelKeys` in `scripts/log-line.ts`. It walks a text that `JSON.parse`
  already accepted, counts brace and bracket depth, and lists the keys at depth 1, with any
  whitespace between the closing quote and `:`. Each key literal is decoded by `JSON.parse`, so
  `le\u0076el` is `level`.
- **Why.** [Code C50 and C54](../guides/code.md): a line with two top-level `level` keys must be
  refused and a nested `level` must not be; only the text shows the duplicate. The scan runs only on
  valid JSON, where every string closes, so it ends. The tests in `scripts/log-line.test.ts` (a
  repeated `level` or `msg` refused, also when one is written with an escape; a nested `level`, with
  and without spaces around `:`, and a single escaped key accepted) and the nested case in
  `apps/server/src/testing/test-database.test.ts` cover it. Revalidate by 2027-04-13,
  or when `JSON.parse` reports duplicate keys.

## remark-validate-links 13.1.0

### Documents: links, fragments and the Conexus policy

- **Library line.** `remark-validate-links/lib/index.js:189-203`. The plugin checks local files and
  headings. Headings of other files are checked only through the unified-engine file-set workflow
  (about 143 dependencies in the registry's metadata, none installed), and the single-file API does
  not check them. Undefined reference labels belong to another plugin.
- **Hand-made piece.** `scripts/check-docs.ts`. Inline links, reference definitions and fragments
  are checked by a small reader. The rest is Conexus policy: word ceilings, the description of each document, rule ids,
  retired names, the one card, skill names, and a backticked path that some file of the
  repository ends with (`scripts/check-docs-paths.ts`, which lists what is not the repository's: libraries,
  reference checkouts, dated records and cards).
- **Why.** [Delivery L24](../guides/delivery.md) and [code C75](../guides/code.md). The plugin would
  remove only the link reader, while the description check and code stripping still need ours.
  The planted cases (broken inline link, definition, same-file and cross-file fragment) in
  `check-docs-links.test.ts` and the missing path in `check-docs-paths.test.ts` cover them. Revalidate by 2027-04-13 or when the plugin can run in one
  file without the engine.

## Zod 4.6.5

### The OpenAPI document, emitted from the operations

- **Library line.** `@fastify/swagger` 9.9.5 reads the `schema` of every route (`app.swagger()`)
  and `fastify-type-provider-zod` 7.0.0 converts the Zod schemas (`jsonSchemaTransform`,
  `jsonSchemaTransformObject`; peers `fastify ^5.5.0`, `zod >=4.1.5`).
- **Hand-made piece.** `defineOperation` in `packages/contracts/src/core/operation.ts` and
  `scripts/emit-openapi.ts`. `defineOperation` marks an operation with the `DECLARED` symbol; the
  emitter registers only the exports `isDeclaredOperation` accepts, each through `routeOf` (the
  same route `serve` registers) on a Fastify with no handlers, and prints `app.swagger()`. The mark
  opts an operation in; it does not register it: a declared operation passed to `serve` but not
  exported by `@conexus/contracts` answers and is not in the document. The route's `schema` carries the
  `operationId`, the `security` from the operation's access (the `cookieSession` apiKey scheme for
  `session`, `security: []` for every other access), the parameters, the request body, the success
  and the failures grouped by their status in the failure table, with one `Problem` component. A
  reply with no body is added by the emitter, since Fastify has no schema to check for it. The failures are the operation's
  own and the platform's (`failuresOf` in `packages/contracts/src/core/operation.ts`: origin, malformed
  request, media type, size and unexpected error, for every operation). The plugin turns a schema
  with no JSON form into `{}`; the emitter passes `unrepresentable: 'throw'` and stops with the
  operation's id and exit code 1 (a planted `z.date()` in `emit-openapi.test.ts`); a transform
  under `io: 'input'` converts without error and is not refused. It does not emit `bodyLimit`:
  OpenAPI 3.1 has no field for it. The document names the header `idempotency-key`: Fastify lowers
  header names, and HTTP header names are case-insensitive.
- **Why.** [Code C28 and C29](../guides/code.md): the document is read from the one declaration of
  each operation, through the route that validates it, so the document and the validation cannot
  drift. The tests in `scripts/emit-openapi.test.ts` (one `operationId` per declared operation, an
  export of the same shape that did not pass through `defineOperation`, the `security` of each
  access, the refused schema) and `apps/server/src/openapi-contract.test.ts` (a real Hub's success,
  401, 403, 413, 415 and 400 matched to the document's status and media type) cover it, and
  `pnpm run typecheck` fails on `apps/server/src/infra/http/http.check.ts` when `serve` takes an
  operation `defineOperation` did not declare. Revalidate by 2027-04-16, the only date, or when the
  Operation type gains a field.

## @neon/sdk 7.3.0

### The size of a reply

- **Library line.** `node_modules/@neon/sdk/dist/client/client/client.gen.js:84,102` reads each
  reply whole with the `fetch` it is given; it has no byte cap. A body that fails to read comes back
  as a `NeonApiError` with a 2xx status.
- **Hand-made piece.** `capReplies` in `apps/server/src/infra/neon/neon.ts`, the SDK's own `fetch`
  option. It ends a body past 1 MiB with an error, and `mapped` reads that error as `NO_ANSWER`: the
  call may have taken effect, so a creation keeps its claim.
- **Why.** [Code C59](../guides/code.md). The test "resposta maior que o teto" in `neon.test.ts` fails
  without it. Revalidate when the SDK gains a reply cap.


## The company's database claim

- **Library line.** `@neon/sdk` 7.3.0 `projects.create` takes no idempotency key
  (`node_modules/@neon/sdk/dist/neon/resources/projects.js`): two calls with one name make two
  projects. PostgreSQL's native waits are a row lock or an advisory lock held across the call, which
  [data D22 and D25](../guides/data.md) forbid.
- **Hand-made piece.** `claimDatabase` and `releaseClaim` in `apps/server/src/platform/projects/company-database.ts`.
  The first transaction writes `creating` with `claimed_until`, the Neon call runs with no
  transaction open, and the second records `ready`. A claim past its time is taken over; the project
  a cut reply left is found by the exact `-<companyId>` ending of its name (`find`, decision 0048)
  and adopted, never created twice. A refusal from Neon releases the claim, silence keeps it until
  it ends; `projects-database.test.ts` and `neon.test.ts` cover it, and the exact ending fails without
  it.
- **Why.** [Code C37, C57, C65](../guides/code.md). The time is `NEON_PREPARE_BUDGET_MS` (the `find`,
  then the `create`) plus 5 s, so a claim outlives the calls that hold it. Revalidate when
  `projects.create` gains an idempotency key.

## aws-cdk-lib 2.278.0: the table buckets' catalog in Lake Formation mode (O lago da empresa nasce e some)

- **Library line.** `CfnResourceProps` of `AWS::LakeFormation::Resource`
  (`aws-cdk-lib/aws-lakeformation/lib/lakeformation.generated.d.ts:1533`) has five properties and
  no `WithPrivilegedAccess`. Without it, whoever registers the table buckets' location gets no Lake
  Formation permission on it, and `AWS::Glue::Catalog` failed in the lab's platform deploy with
  "Insufficient Lake Formation permission(s)" on `bucket/*`: the CDK execution role that calls
  `CreateCatalog` is no lake administrator.
- **Hand-made piece.** Three `AwsCustomResource` of `aws-cdk-lib` in `infra/aws/lib/tables.ts`, on
  one function role, `conexus-s3tables-catalogo`: `TableBucketsRegistration` calls
  `RegisterResource` with `WithFederation` and `WithPrivilegedAccess` and, on delete,
  `DeregisterResource`; `TableBucketsLocationGrant`, made after it, revokes on delete the
  `DATA_LOCATION_ACCESS` the registration gave; `TablesCatalog` calls `CreateCatalog` and
  `DeleteCatalog`, with both default permissions empty. It is the card's fallback for the native
  types (row 15), chosen in https://github.com/AI-Conexus/conexus/pull/1247; the
  function's policy grows by the reads the resource schema's handlers do on the Lake Formation role
  (https://github.com/AI-Conexus/conexus/pull/1249).
- **Why.** The documented prerequisite of the `S3 Tables` integration: a principal with
  `RegisterResource`, `RegisterResourceWithPrivilegedAccess` and `CreateCatalog` that registers the
  location receives only `DATA_LOCATION_ACCESS` there, so no new role becomes a lake administrator
  (the card's L.9 stays). Revalidate when `AWS::LakeFormation::Resource` gains
  `WithPrivilegedAccess`.

## @aws-sdk/client-cloudformation and @aws-sdk/client-s3tables 3.1175.0: what a failed lake creation leaves (O lago da empresa nasce e some)

- **Library line.** `CreateStack` with `OnFailure: DELETE` (`createStack` in
  `apps/server/src/infra/aws/aws.ts`) undoes a failed stack, but CloudFormation deletes only what it
  finished creating: one table bucket was left behind in eight creations at once in the lab proof
  of 2026-11-20, and a removed bucket's name stays held for minutes (lab run 45081093044).
  No reference checks for a leftover: SaaS Builder Toolkit 0.9.5 has no rollback or cleanup,
  ParallelCluster 3.16.3 removes only its own files (`pcluster/models/cluster.py:408-410`), and SAM
  CLI 1.174.0 passes `--on-failure DELETE` (`samcli/lib/deploy/deployer.py:906-913`).
- **Hand-made piece.** `leftover` of `LakeStacks` (`bucketMayBeLeft` and `clearLeftover` in
  `apps/server/src/infra/aws/aws.ts`), which `failure` in `apps/server/src/modules/lakehouse/provisioning/lake.ts` calls
  after it reads the first failed event. It reads the stack's `DescribeStackEvents` by its id: no
  bucket event, or a `CREATE_COMPLETE` with `DELETE_COMPLETE` the newest, means nothing is left;
  anything else, a `CREATE_FAILED` included, searches. The search is `GetTableBucket`,
  `ListNamespaces`, `DeleteNamespace` for each (a `NotFoundException` counts as done) and
  `DeleteTableBucket`, under the Hub's session and the company's tag
  (`ClearTheSessionCompanyLeftover` in `infra/aws/lib/hub.ts`), so a bucket that is not there
  answers 403. A refusal logs `LAKE_LEFTOVER_REFUSED` at error level, and the lake still becomes
  `FAILED`. `aws-leftover.test.ts` covers the three recorded diaries and the namespace another read
  already removed.
- **Why.** The founder's decision E ("10a", 2026-11-21): after a creation that fails, the Hub
  removes what is left. Only the bucket is checked: the Hub has no `iam:` or `athena:`, and an
  orphan reader role or Athena workgroup was never seen. Revalidate on the first orphan of another
  kind, on a table-bucket quota refusal no live lake explains, or when CloudFormation deletes what a
  failed creation began.

## Mastra 1.91.0: a step's answer without the body of its request

- **Library line.** `@mastra/core` 1.91.0 keeps every step's output, `request.body` included, until
  the session's next run (`MastraModelOutput` `#bufferedSteps[].request`, `dist/trip-wire-fe247716.js:8266`;
  it joins equal requests only when it serializes, `:7204`), so a conversation's last
  turn holds every prompt it sent. Nothing of ours or Mastra's reads the body back. The AI SDK's
  own `experimental_include.requestBody: false` (`ai@6.0.309` `generateText` and `streamText`) is
  not reachable here: Mastra's loop reads the provider's `stream.request` itself and takes no
  such option.
- **Hand-made piece.** `bodylessMiddleware` in
  `apps/server/src/modules/agents/model-accounts/claude/models.ts`, a `wrapStream` that drops `request`
  from `doStream()`'s answer.
- **Why.** The Hub's heap grew with the prompts of the last turn of every open conversation.
- **Proof.** `prompt-cache.test.ts` "cada passo do modelo da conta volta sem o corpo do pedido…".
- **Revisit when** Mastra passes an include option to its loop, or stops keeping the request.

## Mastra 1.91.0: a model's output is read from its name

- **Library line.** The provider registry says of a model only `attachment`, `temperature`,
  `structuredOutput` and `reasoning` (`@mastra/core` 1.91.0 `dist/llm/model/capability-file.d.ts:1-8`),
  nothing of what the model outputs.
- **Hand-made piece.** `NOT_CHAT` in `apps/server/src/modules/agents/model-accounts/providers.ts` leaves out
  a model whose name says it draws, films, speaks, hears, embeds, ranks, guards, reads scans or talks
  live.
- **Why.** The model picker would list models that cannot hold a conversation.
- **Proof.** `providers.test.ts` "em todo fornecedor por chave, um nome que sugere mídia…" fails when
  a new such name enters the registry unread.
- **Revisit when** the registry says what a model outputs.

## Connectors: the kit's definition and the one executor

Zod 4.6.5 and Node 24.21.0's `fetch`, the installed versions. No connector library is installed:
the references read for this step (Activepieces `piece-metadata.ts:61-66`, Nango
`providers.yaml:9368-9400`) run their own runtime and none runs a provider call inside the Hub with a
sealed credential, so both rows of the card's reference table that read "remendo" are written here.

### The definition of a connector (the kit's core)

- **Library line.** Activepieces' `ActionClassification` and `piece-metadata.ts` and Nango's
  provider entry declare a connector as data, but each leaves open the sealed credential's fields,
  the fixed origin, the class of every operation, the subject each read belongs to and the one-call-
  at-a-time rule. Zod 4.6.5 `z.object(...).strict()` parses the credential; it does not know which
  values are secrets.
- **Hand-made piece.** `defineConnector`, `defineOperation` and `toRequest` in
  `packages/connector-sdk/src/`. The class is required and has no default; `toRequest` is the
  one place a URL is built, from the connector's fixed origin (or a local double's, named only in
  the Hub's configuration) and a checked path, with `redirect: 'error'` (`request.ts:48`).
- **Why.** A caller's text must never choose the host the Hub sends a credential to (S36), and a
  write must never pass as a read for lack of a class.
- **Proof.** Tests on the request origin, the refused redirect, the local-only origin and the read
  door's statement words. Also `definition.test.ts` "a classe é obrigatória" and "a porta de leitura só
  aceita operações read", which fail at compile time or at definition rather than by a line a test
  could fail on.
- **Revisit when** a connector library runs a provider call inside the Hub with the credential
  sealed.

### The executor (the only code that opens a credential and calls a provider)

- **Library line.** Node 24.21.0 `fetch` returns the response before its body is read, throws a
  `TypeError` for a network failure or a refused redirect and `TimeoutError` or `AbortError` for the
  deadline (`AbortSignal.timeout`), and has no cap on the body. Nango's `buildValuesToFilter`
  removes a credential's values from what it logs; Mastra Connect's proxy keeps the credential
  outside the caller. Neither runs inside the Hub.
- **Hand-made piece.** `createExecutor` in `apps/server/src/modules/connectors/executor.ts`. `bodyOf`
  reads the answer in pieces up to 2 MiB (`RESPONSE_CAP_BYTES`, `wire.ts`) and cancels past it; `redacted` replaces every secret of
  the request, as it is and as JSON writes it, in every body before the answer is read;
  `unreachableCause` turns only what `fetch` documents for an unreachable provider into
  `UNREACHABLE` and logs the error's name and the system code of its cause, and any other error
  goes up (decision 0056, S36, S41).
- **Why.** A provider's body is its own and can be large or carry the credential back; and a bug in
  the executor must not read as "the provider is down" (the founder, 2026-10-29: "a gente estava
  suprimindo alguns erros. Para mim isso não é bom").
- **Proof.** `executor.test.ts` "a origem, o redirecionamento e o teto" covers the refused redirect
  and the response cap. Also, each on the public door: "o corpo de erro perde os valores da
  credencial antes de ser lido", "o token sai de todo corpo de uma operação, no envelope do gateway
  e no erro REST", "um erro de programação dentro do envio sobe como falha, não vira UNREACHABLE"
  and "um corpo de erro que não é JSON chega como texto e o status decide".
- **Revisit when** Node's `fetch` takes a body cap, or a connector library runs the call inside the
  Hub with the credential outside the caller.

## Connectors (O conector no padrão novo): the kit's session and the credential class

Node 24.21.0 and Zod 4.6.5, the installed versions. The reference for both rows is singer-sdk 0.54.9,
read and not installed: the copy task's Python runs it, and no Node library holds a provider session.

### The session: a token reused, renewed before its end, logged out at the close

- **Library line.** singer-sdk 0.54.9 `singer_sdk/authenticators.py:526-527` renews an OAuth token
  when it is no longer valid, and `:609-619` takes its expiry from the answer's `expires_in`. It has
  no logout, renews only on its own clock, and repeats nothing when the provider ends a token early.
- **Hand-made piece.** `sessionOf`, `credentialsSource` and `openSession` in
  `packages/connector-sdk/src/session.ts`. The session reuses a token while it lives, renews it
  `RENEW_BEFORE_MS` (60 s) before its end with the old one logged out first, opens a new token and
  repeats once when the provider ends one (a second end is `NEEDS_REAUTH`), and logs out at `close`.
  A token source says where tokens come from: the kit's login of pasted fields, or the Hub's leased
  refresh of an exclusive grant (`oauthSource` in `apps/server/src/modules/connectors/tokens.ts`), whose
  renewal serves once. The Hub keeps one session per pasted-key connection and ends each token before
  it expires (`createSessions` in `limits.ts`).
- **Why.** An expired Sankhya token's logout is refused and its session hangs (measured 2026-10-30),
  so the renewal and the logout belong together; the copy task (U4) and the Hub read through the
  same rule (decision 0077; the A of the connector).
- **Proof.** The P2 probe (87 lines, 4 renewals in 100 s, no session left hanging).
  `packages/connector-sdk/src/session.test.ts` against the invented connector's double with a test clock: a
  read longer than the token renews before its end, logs the old one out first and leaves no session
  open after the close; an ended token is renewed without a logout and the read repeated once; a
  second end is `NEEDS_REAUTH`. The Hub's `connections-refresh.test.ts`, `connections-sessions.test.ts`,
  `write-lost.test.ts` and `limits.test.ts` pass through it unchanged in what they expect.
- **Revisit when** a Node library holds a provider session with a logout, or singer-sdk adds one.

### The credential class, as the login's data

- **Library line.** No reference declares it as data: singer-sdk 0.54.9 and Nango assume one holder
  per credential.
- **Hand-made piece.** `CredentialClass` in `packages/connector-sdk/src/credential-class.ts`,
  required on every login (`credentialClass` on `ClientCredentialsAuth` and `OAuth2CodeAuth`), and
  `defineConnector` refuses a login without it. SHAREABLE on the Sankhya; EXCLUSIVE on Mercado Livre,
  whose refresh key serves once, and on HubSpot until measured.
- **Why.** The copy task holds its own session beside the Hub's only with a shareable credential
  (decision 0077, section Decision).
- **Proof.** The Sankhya: two logins of the same keys keep their sessions (`conexus-v17-sonda`; the
  token ends at 300 s in use). `packages/connectors/src/catalog.test.ts` "a classe da credencial".
- **Revisit when** HubSpot's renewal is measured.

## Connectors: the Mercado Livre documentation check

playwright-core 1.63.0, the installed version. Mercado Livre publishes no OpenAPI and no `llms.txt`
(`/llms.txt` answers 404; none of the 221 pages read on 2026-10-29 names an OpenAPI file), so no
reference tool checks a read against its documentation.

- **Library line.** Sankhya's `spec-source.ts` downloads a published OpenAPI document and checks the
  route and the response schema. Mercado Livre has none, and its site answers 403 to a plain HTTP
  client and to headless Chromium, and 200 to a normal browser window.
- **Hand-made piece.** `packages/connectors/src/mercado-livre/docs-source.ts` reads the page each
  read cites through a headed Chromium (`inBrowser`), at run time, and `docs.test.ts` checks that the
  read's route is in the page's text (`MERCADO_LIVRE_DOCS_ONLINE=1`, `pnpm --filter
  @conexus/connectors run test:docs`, by hand on a desktop, never in CI).
- **Why.** The founder, 2026-10-29: "não guardar e baixar na hora". The check is weaker than
  Sankhya's: it does not check the shape of the answer.
- **Proof.** Card criterion 21: a read whose route is not in the page fails. The test
  needs the live site.
- **Revisit when** Mercado Livre publishes an OpenAPI document, or a read fails on a real account
  (then its answer, without company data, becomes the double's data).

## Connectors (As buscas do Sankhya): the searches' SQL, with one literal we quote

- **Library line.** Zod 4.6.5 validates the integers and the text of a search; it builds no SQL.
  The kit sends Sankhya's `DbExplorerSP.executeQuery` only `{ sql }` (`queryRequest` in
  `packages/connectors/src/sankhya/door.ts`); whether it takes bound values is not verified, because
  the step made no call to the real Sankhya. The step's study measured `TRANSLATE`,
  `LIKE ... ESCAPE` and `OFFSET/FETCH` on Oracle 19.0.0.0.0, without the `ROW_NUMBER()` window.
- **Hand-made piece.** `packages/connectors/src/sankhya/search.ts`. The text of each search is
  a constant of its read (`operations/buscas.ts`, `operations/buscas-estoque.ts`); a number enters
  only as a Zod integer; a name enters only through `SearchText` (2 to 60 characters, no control
  character, line or paragraph separator, `--`, `/*`, `*/` or `;`) and `contains`, which folds case
  and accent as `TRANSLATE(UPPER(column), ...)` does, doubles the single quote and tests the text
  as a substring with `REPLACE(value, 'TEXT', 'TEXT~') <> value`, not `LIKE`: no character is a
  wildcard on Oracle or on SQL Server, whose `LIKE` reads `[` as a class (#929), and Oracle refuses
  an `ESCAPE` before `[` (ORA-01424). `queryRequest` judges the whole statement again with
  `isOneReadStatement`. The double (`fake-sales.ts`) runs the same SQL in SQLite with Oracle's
  `TRANSLATE`, a Unicode `UPPER` and SQL Server's `LIKE`, classes and all, so a search back on
  `LIKE` finds too much.
- **Why.** The founder's choice B, 2026-11-09: one search in the connector that the Project's
  agent, the apps and the Assistant share, and one call that returns many rows. What the model
  writes is hostile input (S2, S15).
- **Proof.** `search.test.ts` covers the text marks, `%`, `_`, `\`, `[` and `]` as themselves ("o
  colchete na busca") and the doubled quote; both fail with the search back on `LIKE`. The check in
  `queryRequest` fails the same file's hostile-input test without it.
- **Not proved.** `REPLACE` on the real Oracle and SQL Server: the study measured `TRANSLATE`,
  `LIKE ... ESCAPE` and `OFFSET/FETCH`, not `REPLACE`.
- **Revisit when** a read-only rehearsal on the real Sankhya shows the DbExplorer takes bound
  values (then the literal goes), or the first company runs Sankhya on SQL Server.

## Connectors (A primeira cópia chega ao lago): the month window of a table

- **Library line.** `singer-sdk` 0.54.9 has no window mode: a stream without a replication key is
  read whole on every pass, and a stream with one keeps a single point. `meltano` 4.4.1 keeps that
  point per stream. Neither reads a table again by month. The card's row 66 holds the comparison.
- **Hand-made piece.** The `WINDOW` mode of a table (`packages/connector-sdk/src/tables.ts`):
  a date column, `step: 'MONTH'` and `reread`. `tableMonths` (`packages/connector-sdk/src/tables-read.ts`) asks the
  connector's `months` hook for the months the column has rows in, and `readTablePage` takes the
  filter `{ kind: 'MONTH', column, month }`. On the Sankhya, `contarMeses` and the page SQL
  (`sankhya/copy-reads.ts`) count by `TO_CHAR(column, 'YYYY-MM')` and read between the month's
  first day and the next month's. A year out of the calendar (0208, 2109) is a month like the
  others. A pass after the first rereads from the saved month, or from `reread` months back when
  that is earlier, up to the current one, so a copy stopped for months misses none: Airbyte's
  `DatetimeBasedCursor` starts its `lookback_window` from the saved point
  (the `source-shipstation` connector's `manifest.yaml:116`, at `82db089b`), as dlt's `lag` does
  (`dlt/extract/incremental/__init__.py:142`, at `8fa90a97`). An incremental pass that ends saves
  in its bookmark the first and last month it reread, with its version, and the target writes that
  on the raw table (`conexus.janela_relida`). After the `MERGE` statements,
  `Updater._delete_older_in_reread`
  (`apps/extraction/src/conexus_extraction/copy/update.py`) deletes, in those months, the current rows
  of an older version, even when the pass brought no row: a row or a whole month the source dropped
  from the re-read leaves the lake. A month after the current one is not reread and stays. A whole
  pass deletes the current rows of an older version, in a window table only in the months since the
  start date. The form is dlt's `delete-insert` with `destination_scope`, a condition that selects
  the reread partition and deletes in it whatever was loaded (dlt's `merge-loading.md:1089-1091`
  and `dlt/destinations/sql_jobs.py:886`, at `ebf67992`).
- **Why.** The fiscal tables have no change column, and the A0D measurement read 3,140 rows per
  second by month against 442 without the window (`EST/a0d-sankhya-kit-mes:93-106`). The month
  window is our extension of decision 0080.
- **Proof.** `sankhya/copy-tables.test.ts`, "os meses da contagem": the double's months come back
  with the two out of the calendar, and each month's page holds that month's rows only.
  `apps/extraction/tap/src/tap-pass.test.ts`, "a janela parada": a point five months back rereads
  every month since. `apps/extraction/tests/test_update.py`, "a janela troca o que leu": the month
  that lost a row in the source loses it in the lake, and the months outside the re-read stay, the
  later ones too; "o mês que a fonte esvaziou sai da janela": one month and the whole window.
  `packages/connector-sdk/src/tables-declared.test.ts`, "a declaração por tabela", refuses a window on a column that is not
  a date.
- **Proved in the lab (2026-11-26, v0.24.132).** Rounds of a window table ran the month count on the
  real Oracle and the delete by month on Athena.
- **Not proved.** On a real lake, a row or a month the source took out of the re-read leaving it:
  the source took none out, and that lab ran the delete this one replaced. A month after the current
  one that the source empties stays until a whole pass.
- **Revisit when** `singer-sdk` or `meltano` gains a partition or window mode.

## Connectors (A primeira cópia chega ao lago): the current layer, one case a statement

- **Library line.** No library updates the current table of a lake from Singer rows.
  Airbyte's destination writes one `MERGE` with the update, the delete and the insert as cases
  (`AB JdbcSqlGenerator.kt:219-238`), and dlt's merge job is the other form read
  (`DLT dlt/destinations/sql_jobs.py:1120-1139`). Athena on `S3 Tables` fails a `MERGE` of two or more
  cases from about 230 to 337 columns and runs one case with 450 (`EST/achados-auditoria:49`,
  `:321`). Here `boto3` 1.44.6 sends each statement to Athena and `pyiceberg` 0.12.0 adds a new
  column to the current table.
- **Hand-made piece.** `Updater._merges` in `apps/extraction/src/conexus_extraction/copy/update.py`:
  two `MERGE` statements over the rows the pass added to the raw table, one case each. The first
  updates the rows that match, the second inserts what does not match. No connector marks a row
  deleted (`_sdc_deleted_at`): Airbyte and dlt have a delete case only when the source brings the
  mark, so the case comes with the first connector that does. Our writer has no row hash, so the
  update rewrites every matched row of the slice. The slice is the newest row of each key between the point of the
  last update (`conexus.atualizado_ate`) and the highest `_sdc_sequence`, so a repeated update
  finds nothing new. A new column in the raw table reaches the current one before the first
  statement (`union_by_name`). After a whole pass, one `DELETE` drops the current rows of a
  version older than the pass (`_sdc_table_version`), the form of singer-sdk 0.54.9
  `delete_old_versions` (`singer_sdk/sql/connector.py:1883`). In a round where a table fails, only
  the tables whose pass ended, with their batch written, are updated: Airbyte runs the upsert of
  every stream and skips only what destroys (`DestinationLifecycle.kt:82-88`,
  `DirectLoadTableStreamLoader.kt:122-140`, `:263-275`, at `82db089b`).
- **Why.** Decision 0080: the raw table appends, the current one follows the mode. One case a
  statement is the form that passed on 450 columns.
- **Proof.** `apps/extraction/tests/test_update.py`, "a atual segue a fonte" (the source's note,
  changed and created, and no statement with two cases) and "a coluna nova na atual"; the
  hand mutation that cleans before the `MERGE` turns "a limpeza" and "a atual segue a fonte" red.
- **Proved in the lab (2026-11-26, v0.24.132 and v0.24.133).** On Athena, with the notes table's
  full width, the two statements ran with matching rows, a changed row took the source's value, and
  the current table kept one row for each key (L.7). The tests run the statements in DuckDB, whose
  dialect is not Trino's, over the recorded Athena envelopes.
- **Revisit when** Athena runs a multi-case `MERGE` on a wide table, or `S3 Tables` maintains
  the history itself.

## Connectors (A primeira cópia chega ao lago): the raw history is cleaned once it is in the current layer

- **Library line.** No reference cleans a raw layer: Nekt keeps the history as an optional module of
  each table (`NK:8635`), Databricks keeps a type 2 history per table, Airbyte kept everything, and
  `S3 Tables` keeps 120 hours of snapshots. `pyiceberg` 0.12.0 writes the raw table; the delete is an
  Athena statement sent through `boto3` 1.44.6.
- **Hand-made piece.** The last step of `Updater._update`: `DELETE FROM raw` of every row up to the
  update's highest `_sdc_sequence`, after the current table and its properties are written, in every
  table, the NF-e's XML included. A table declared `history: true` skips it. A crash between the
  properties and the cleaning repeats the cleaning, and the next update finds no new row.
- **Why.** The founder, 2026-11-24: the XML has no history either, and the raw layer is a passage,
  not an archive. Decision 0080.
- **Proof.** `apps/extraction/tests/test_update.py`, "a limpeza", "o xml sem historico" and "a
  limpeza pula o historico".
- **Proved in the lab (2026-11-26, v0.24.132).** Athena's own `DELETE` left the raw tables empty
  after each round, the rows left by an interrupted round included (L.7).
- **Revisit when** the founder asks for history of a table, or the raw tables hold more than the
  rounds in flight.

## Connectors (A primeira cópia chega ao lago): the adapter speaks Singer in TypeScript

- **Library line.** `singer-sdk` 0.54.9 builds a tap in Python, and the kit is TypeScript, so a
  tap built with it would declare each system a second time (0071, 0074). `meltano` 4.4.1 runs any
  executable that reads `--config`, `--catalog` and `--state` and writes Singer lines. The card's
  row 11 holds the comparison.
- **Hand-made piece.** One tap for every connector, in `apps/extraction/tap/src/`: `tap.ts` reads
  the command line and the files Meltano hands it, `messages.ts` writes the catalog and the Singer
  messages, `pass.ts` reads each chosen table page by page, and `source.ts` sends the kit's
  requests. The parts copy singer-sdk's own conventions: `x-singer.decimal` for a number, and a
  page that fails out of reach repeated five times on `backoff.expo(factor=2)` with up to one
  second of jitter (`streams/rest.py:856-894`), with a 429's own wait. Bytes go as base64 with
  `contentEncoding`, the way Airbyte types a binary column
  (`airbyte-cdk/bulk/core/base/.../data/AirbyteSchemaType.kt:37`, at `82db089b`) and JSON Schema
  names the encoding; singer-sdk itself writes bytes as hex
  (`singer_sdk/helpers/_typing.py:539`). A pass of a table that follows a change column saves
  the column's greatest value asked before its first page, not the greatest it read, so a row
  changed behind the key walk comes again in the next pass: Airbyte's `cursorUpperBoundQuery`
  (`airbyte-cdk/bulk/toolkits/extract-jdbc/.../read/DefaultJdbcPartition.kt:228-231`).
- **Why.** The live calls and the lake copy must read one definition (0071), and only the kit
  holds it.
- **Proof.** `apps/extraction/tap/src/tap.test.ts` and `tap-pass.test.ts` run the command line
  against the Sankhya and HubSpot doubles; `tap-ceiling.test.ts` changes a low key and then writes a
  high one between two pages, and the next pass reads both. singer-sdk 0.54.9's standard tap
  battery, run outside the repository against the tap's own output, passed 284 tests over the
  Sankhya double's seven tables and 13 over the HubSpot double's one. The battery is not in the
  repository: the card's `test_tap_battery.py` was not written.
- **Proved in the lab (2026-11-26).** Rounds under Meltano against the real Sankhya (v0.24.132 and
  v0.24.133), with one table of each mode.
- **Not proved.** A HubSpot token that expires during a run: the tap never renews it. A table read
  through an operation has no ceiling to ask, so its pass still saves the latest change it read; no
  declared table does so today.
- **Revisit when** the kit can be read from Python, or Meltano changes how it calls a tap.

## Mastra 1.91.0: the sign-in kinds an operator opens to a company (Assinatura ChatGPT)

- **Library line.** None. At `@mastra/core` 1.91.0 the model router reaches every provider of
  `dist/provider-registry.json`, and Mastra Code's `auth/storage.ts` (`@mastra/code-sdk` 1.18.0)
  keeps one person's credentials. Neither has a switch per company for a kind of sign-in, and the
  Codex CLI has no company at all.
- **Hand-made piece.** `builder.company_account_kind` (`apps/server/src/modules/agents/model-accounts/schema.ts`)
  and `openKindsOf` in `kinds.ts`, read by `checkOpen` in `sign-ins.ts` when a sign-in starts, when a
  pasted code completes it and on every device-code poll (`sign-in-poll.ts`). The API key is open to
  every company; `claude_subscription` and `openai_codex` start off.
- **Why.** Decision 0049: each subscription signs in as the vendor's own client and carries the
  vendor's terms, so an operator opens it company by company. Decision 0060 adds `openai_codex`,
  off by default; the founder's "3. Da empresa também sem gambiarra aptch, seguindo nosso padrão e
  lógica" keeps one path for every kind.
- **Proof.** `model-account-kinds.test.ts` "Assinatura ChatGPT vem desligada; o operador a liga e a
  desliga como os outros tipos"; `sign-ins.test.ts` "tipo desligado: start e complete dão 422
  MODEL_ACCOUNT_KIND_OFF"; `openai/sign-in-refusals.test.ts` "tipo desligado: recusa sem chamar a
  OpenAI"; `openai/sign-in.test.ts` "tipo desligado no meio".
- **Revisit when** Mastra or an auth library ships a per-tenant switch of providers or sign-in kinds.

## @aws-sdk/client-ecs, client-ssm and client-sqs 3.1175.0, Mastra 1.91.0: the lake copy's start and its end (A primeira cópia chega ao lago)

### The start: one door, `iniciarRodada`, with a start line of its own

- **Library line.** `@aws-sdk/client-ecs` 3.1175.0 `dist-types/models/models_1.d.ts:3243-3343`
  (`RunTask`, its `clientToken` and `overrides`) and `:2858`. The library runs a task; it keeps no schedule, no run record and no pace.
  `@mastra/core` 1.91.0 `mastra.schedules` keeps a cron and its next fire in Mastra's own database,
  apart from the copy's row, and claims a fire before the workflow's step runs, so a Hub killed after
  the claim, or a database that refuses at the fire, loses that hour.
  The eight systems the study of the clock read keep the schedule in their own control plane, not in
  a cloud scheduler. SSM `PutParameter` answers at most 3 writes a second by default (the study of
  the start).
- **Hand-made piece.** `iniciarRodada` in `apps/server/src/modules/lakehouse/ingestion/lake-run.ts` is the one door the
  clock, "Rodar agora" and "Ler de novo desde a data" all call. It sweeps the connection's open
  rounds (`lake-sweep.ts`, over `modules/lakehouse/orchestration/sweep.ts`), opens the round (the open-round index refuses a second one), then
  queues the start: one start at a time, at most 3 `PutParameter` a second, then `RunTask` with
  `clientToken` `<round>-<attempt>` and the machine size by `overrides`. `modules/lakehouse/ingestion/lake-clock.ts` says only
  when: `copies.lake_copy.next_due_at`, whole intervals from the copy's birth minute in São Paulo
  time, written in the save's transaction; one timer until the earliest; and the due time moved in the
  transaction that opens the round. `MANUAL` holds no time. At a normal stop the Hub waits for the
  starts in hand. The start line and the machine sizes have one owner each in `lake-run.ts`; the `RunTask` token
  (`modules/lakehouse/orchestration/launch.ts`) and a round's 48 hours (`modules/lakehouse/orchestration/sweep.ts`) are the copy's and the
  treatment's alike.
- **Why.** The libraries have no start order and no rate keeper, and Mastra's schedule cannot be
  claimed in the transaction that opens the round: its row is in another database. Ten starts in a
  second would meet the quota.
- **Proof.** `lake-run.test.ts` "o disparo", "o tamanho da máquina", "uma partida por vez" (the
  parameter double never receives more than 3 in a second), "dois disparos juntos", "a AWS recusa",
  "a AWS não responde"; `lake-sweep.test.ts`; `lake-clock.test.ts` "dois Hubs", "o banco fora" and
  "a partida do Hub"; `lake-clock-kill.test.ts`; `lake-clock-save.test.ts`; `lake-clock-stop.test.ts`.
  On AWS, L.9: ten
  parameter writes through the start line, none refused
  (https://github.com/AI-Conexus/conexus/pull/1369).
- **Revisit when** `@aws-sdk/client-ecs` changes, SSM's default rate does, the Hub runs as more than
  one process (decision 0058), or reading the copies company by company passes 1 s or 100 companies.

### The end: the result in the state bucket, read when ECS reports the stop

- **Library line.** `S3` gives "strong read-after-write consistency for PUT and DELETE requests of
  objects" in every Region (the `S3` User Guide, Welcome), and ECS emits `STOPPED` only after the container
  exited. The EventBridge rule sends that event to the queue, where a standard queue keeps no order and
  delivers at least once (`@aws-sdk/client-sqs` 3.1175.0 `dist-types/models/models_0.d.ts:1373`). The
  same shape is Airbyte's: the job writes its output to object storage before it marks the status
  (`airbyte-platform@63d665f ReplicationJobOrchestrator.kt:97-98`) and the platform reads it when the
  status is terminal (`CommandService.kt:1105-1133`).
- **Hand-made piece.** The task writes `<company>/runs/<run>.json` in the state bucket and only then
  exits (`apps/extraction/src/conexus_extraction/entry.py`, `_put`); its address comes in the spec
  (`resultObject`). `lake-queue.ts` reads the queue only while a round is open and, for each `STOPPED`,
  reads that object and closes the round through `closeLakeRun` in `lake-close.ts` (`stoppedEnd`,
  by `resultLeft` of `modules/lakehouse/orchestration/sweep.ts`, which the treatment's `closedIn` closes by too): the
  result when there is one, unless it says complete and the container did not exit 0; lost when there
  is none, or interrupted when the Hub stopped the task. The message leaves the queue after the close is
  written. `UPDATE ... WHERE ended_at IS NULL` keeps the first close the only one, so a repeated `STOPPED`
  changes nothing. The two sweeps read the same object in place of waiting. There is no clock: the object
  waits in `S3` and the stop waits in the queue for 14 days, so a Hub that was down for hours closes with
  the real counts.
- **Why.** The result lives where it can be asked for by the round's id. A message that vanishes when
  read, on a path apart from the stop, needed a guessed wait to meet it, and a wait that ends marks lost
  a copy that ended.
- **Proof.** `lake-queue.test.ts` "o resultado e a parada", "o código de saída", "o objeto que a AWS não
  respondeu", "as 100 mais novas", "a tarefa que morreu", "o parâmetro sai no fim", "o parâmetro que a
  AWS não apagou", "o banco fora", "o banco que dorme"; `lake-sweep.test.ts` "a varredura lê o objeto da
  tarefa parada"; `treatment-sweep.test.ts` and `treatment-close.test.ts` for the treatment; the object's
  answers are the recorded `get-object` and `get-object-ausente` (T29). Laboratory, 2026-11-29: with the
  Hub's role and the company's tag, a `GetObject` of a key that does not exist answers `NoSuchKey` (404),
  not `AccessDenied`, so the role's `ListBucket` under the `s3:prefix` condition covers that check and
  an absent result reads as none. Four rounds with the Hub's real code, real calls to ECS, EventBridge,
  the queue and `S3`, and a stand-in task that writes the object and exits: the Hub down mid-copy and
  back, a task stopped from outside before writing (interrupted), a task that exits 3 without writing
  (lost), and the Hub down 8 minutes past the old 5-minute grace (closed 3 s after it came back, with
  the counts). Not run there: the real copy image's `put_object` and the treater's new `PutObject`.
- **Revisit when** the queue or the rule changes, or the task writes its result after it could exit.

## `S3`: a running copy's progress is an object beside its result (A rodada que se vê)

- **Library line.** `PutObject` replaces a key whole and a read right after it sees the new body; the
  writer role already writes its company's folder, and the Hub already reads it. Airbyte sends its
  counts every 10 s and saves them without closing the attempt
  (`airbyte-platform@63d665f SyncPersistence.kt:90-104`, `AttemptHandler.kt:260`).
- **Hand-made piece.** The copy task's `progress.py` rewrites `<company>/runs/<run>-progress.json`,
  the result's address with `-progress`, every 10 s when it changed: each table's name, state, rows
  read, start and end, never a row. `progressOf` (`lake-run-view.ts`) reads it when a screen asks about an
  open round, outside the database transaction, and keeps nothing. With no object the round reads as
  queued for 5 minutes, then unknown, as it does when AWS does not answer or the object does not
  match `CopyTaskProgress`. A failed or hanging write never holds the round.
- **Why.** The task may not send to the queue, and a message saved in the database every 10 s would
  keep it awake in a round nobody watches (data D27). Another key than the result's cannot close a
  round.
- **Proof.** `test_progress.py` against a real round on the Sankhya double; `lake-progress.test.ts`
  against the recorded `get-object` and `get-object-ausente` (T29). Not run on real AWS.
- **Revisit when** the Hub needs the progress with no screen asking, or the writer loses the folder.

## dbt-athena 1.11.2: a treated table is built beside, tested, then swapped by the task (A qualidade que trava)

- **Library line.** On an `S3 Tables` database, `materialized='table'` drops the table that exists
  and creates it again (`dbt-athena@1.11.2 macros/materializations/models/table/table.sql:102-112`),
  because `S3 Tables` has no `ALTER TABLE RENAME` (`:103-105`). On Glue Iceberg the same macro
  builds beside and swaps (`:124-169`). dbt's tests run after the node they check, so a test that
  fails finds the table already replaced (`dbt-core@1.12.7 task/build.py:36-43`). It also creates a
  schema that is missing, which the treatment role may not do.
- **Hand-made piece.** `swap.py`, in dbt's own order (`dbt-adapters@1.24.6
  include/global_project/macros/materializations/models/table.sql:28-59`): each model builds as
  `0n_<t>` (`alias`), its tests read it, and after the one `dbt build` the task renames `<t>` to
  `0v_<t>` and `0n_<t>` to `<t>` by `s3tables:RenameTable`, then drops `0v_<t>` by Athena, only
  when no blocking test failed and each model it reads in the run swapped. A read of a model
  rebuilt in the run is spliced to its candidate by the spans the Hub sends. Before the build it
  renames back a `0v_<t>` with no `<t>` and drops one beside `<t>`. Also an empty
  `athena__create_schema` macro, since the areas are the lake recipe's, and `LINES_BEFORE_THE_SQL`,
  the lines this version sends to Athena before a model's SQL, so that a failure names the line of
  the person's SQL.
- **What it costs.** Two renames instead of a build: a reader misses the table for one or two polls,
  at most about 0.3 s, over ten swaps of 450 columns and 100,000 rows (U1 of #1673, the AWS test
  account). A task that dies between the renames leaves `<t>` missing until the next run, which
  restores it first. Each table swaps alone: `S3 Tables` has no transaction over two tables.
- **Accepted debt.** `s3tables:RenameTable` also moves a table across namespaces, and IAM has no
  condition key for the destination (Service Authorization Reference, `S3 Tables`: `s3tables:namespace`
  and `s3tables:tableName` are the source's). So the treater role and the boundary could move a table
  from `silver` or `gold` into `raw` or `bronze`. No code path sends a new namespace, and no
  narrower list exists. Founder, 2026-12-09 ("A"): accepted, recorded on card #1673.
- **Native way out.** Built: the `RenameTable` swap with wildcard grants on the treated areas, so a
  grant follows the new name.
- **Proof.** `apps/extraction/tests/test_treat.py`: a real `dbt build` against the Athena and Glue
  double sends the statements U1 recorded (`treat-tests-held.jsonl`), and the test server answers
  `GetTable` and `RenameTable` as U1 measured them (`treat-swap.jsonl`): the swap, the hold, the
  half swap and its recovery.
- **Revisit when** a version of dbt-athena builds beside and swaps on `S3 Tables`, or changes the
  statement it sends.

## GitHub Actions and the self-hosted runner hook: publish on the merge of a note (Publicar pelo merge da nota)

- **Library line.** `actions/runner` `release.yml:3-43` starts on a push that
  changes a version file and checks the tag after the push; no configuration of GitHub Actions
  expresses "the first line is a version and its tag does not exist yet". The runner's own hook is
  `ACTIONS_RUNNER_HOOK_JOB_STARTED`; the policy it runs is ours.
- **Hand-made piece.** `scripts/release-note.ts`, the one owner of the note's format, run by CI on the
  pull request and by Publish's `version` job; and `infra/runner-job-started.sh`, which accepts a
  push to `refs/heads/main` and a manual run of `main`, and refuses a Release, a tag and any other
  event ([0081](../decisions/platform/0081-publish-on-the-merge-of-a-release-note.md), amending
  [0035](../decisions/platform/0035-publish-through-a-runner-on-the-server.md)).
- **Proof.** `scripts/release-note.test.ts`, one case per refusal code; `scripts/runner-hook.test.ts`,
  the accepted and refused events.
- **Revisit when** GitHub Actions can refuse a workflow run by the content of a file, or the
  runner's hook gains a native allowlist of events.

## oauth4webapi 3.8.9: the kit's OAuth client

- **Library line.** The study `conexus-credenciais-framework` read `oauth4webapi/build/index.js:1339`
  (the exchange of the code), `:1188` (the renewal) and `:1222-1281` (the reading of the answer).
  The version is the one it read from the npm registry on 2026-11-20; the library is not installed.
- **Hand-made piece.** `packages/connector-sdk/src/oauth.ts`: `authorizeUrl`, `codeRequest`,
  `refreshRequest` and `readGrant`, about 100 lines that match the library's field by field.
- **Why.** Five of six references built their own OAuth, Nekt among them. Swapping to the library
  would leave 0 to 20 lines of ours. `oauth4webapi` serves as a check in a test, not in production
  (`conexus-credenciais-framework`, 2026-11-20).
- **Revisit when** `oauth4webapi` is installed or its version changes: reread the three lines at the
  installed version.

## Docusaurus 3.10.2: the files an agent reads

- **Library line.** Docusaurus has no output for agents. The candidate `docusaurus-plugin-llms`
  0.6.2 was run by this change's independent review, with `generateLLMsTxt: false`,
  `generateLLMsFullTxt: true`, `generateMarkdownFiles: true` and `docsDir` as the sections
  `../knowledge` and `../docs/decisions`: the build passed, served `knowledge/AGENTS.md`, and wrote
  each page's Markdown at its route, without the file name's number,
  so each link of the index by repository path would be a 404.
- **Hand-made piece.** `site/llms-plugin.mjs`, the plugin API's `postBuild`: it copies each file
  of `site/published.json` to its path in the build, puts `knowledge/llms.txt` at `/llms.txt` and
  concatenates the files into `llms-full.txt`, as Mastra's own plugin does.
- **Why.** One index serves the clone and the site, so each link must be the repository's path.
- **Proof.** `site/llms.test.mjs`.
- **Revisit when** Docusaurus or the plugin gains an output at the source's path.

## @mastra/code-sdk 1.14.0 and 1.18.0: the subscription sign-ins, copied

- **Library line.** `dist/auth/providers/anthropic.js` and `dist/providers/claude-max.js` (1.14.0),
  `@mastra/code-sdk/src/auth/providers/openai-codex.ts` and
  `@mastra/code-sdk/src/providers/openai-codex.ts` (1.18.0), and the token
  budgets of `@mastra/code-sdk/src/providers/anthropic-thinking.ts` (1.14.0). Each file's header names its source.
- **Hand-made piece.** 781 lines in five files of `apps/server/src/modules/agents/model-accounts/`:
  `claude/sign-in.ts`, `claude/models.ts`, `openai/sign-in.ts`, `openai/models.ts` and
  `thinking.ts`. The package is not a dependency.
- **Why.** Measured on 2026-12-07: `@mastra/code-sdk` 1.21.0 with `@mastra/core` 1.86.0 installs
  541 packages and 854 MB, 288 MB of it `onnxruntime-node`, for the sign-in alone.
- **Revisit when** Mastra publishes the sign-in on its own.

## oxlint 1.94.0 and dependency-cruiser 18.4.0: the web's deviation counter

- **Library line.** `apps/web/package.json` runs `oxlint --max-warnings`, one ceiling over every
  warning of every rule, and no rule of it or of `@shadcn/lint` 0.2.5 counts page titles, headers
  drawn by hand, table pages or layer lists. dependency-cruiser reads imports, not file contents.
  Supabase keeps a ceiling per rule (its `ratchet-rules.json`, at `cf556ebd`).
- **Hand-made piece.** `scripts/web-deviations.test.ts`: one ceiling per item of
  [issue 2044](https://github.com/AI-Conexus/conexus/issues/2044) and
  [issue 2047](https://github.com/AI-Conexus/conexus/issues/2047), set to what `main` held and
  lowered by hand by the change that lowers the count. Items 17 and 18 read the TypeScript parser
  (`scripts/web-source-text.ts`): `react/jsx-no-literals` sees text in JSX and the attributes it
  lists, not a string in a ternary, an object or a `.ts` file, nor a read of a failure's sentence.
- **Why.** [Delivery L20](../../.agents/references/delivery.md) allows a script when no native check
  serves. The walls between the web's subjects are native, in
  `.dependency-cruiser-web-subjects.cjs`.
- **Revisit when** every item reaches its target and a lint rule or a folder rule can hold it.

## Mastra 1.91.0 datasets: the answer key comes from our generator (A régua)

- **Library line.** A Mastra dataset item holds a `groundTruth` someone supplies (the datasets
  page of Mastra's documentation); nothing in Mastra derives one from data. BIRD and Spider
  judge an answer by running SQL, with keys written by people.
- **Hand-made piece.** `apps/extraction/lab/g1/`, outside the copy task's image. A seeded model
  of a synthetic company (`model.py`) computes every gold value in code. Two projections write it
  as Parquet: one table per object, or one coded movement table. The templates pair each question
  with a reference SQL and with traps, the values a known mistake gives. `check.py` runs the SQL in
  DuckDB over the Parquet, and a version is written only when both paths agree.
- **Why.** The régua needs hundreds of questions whose key is exact, with the wrong answers named.
  Our own model owns the value (code C26); SQL is only the second path. The November 2026 lab
  computed 440 of 440 answers the same both ways, from the model and by SQL.
- **Proof.** `apps/extraction/tests/test_g1.py`: `test_two_paths_agree`, `test_traps_discriminate`
  and `test_same_seed_same_bytes`. U3's check on the lake proves the same SQL on Athena.
- **Revisit when** Mastra or a public benchmark ships keyed questions over a company's own tables.

## Mastra 1.91.0 experiments: the paired statistics are ours (A régua)

- **Library line.** `compareExperiments(mastra, { experimentIdA, experimentIdB })` from
  `@mastra/core/datasets` gives each side its own `avgScore`, a `passRate` at a fixed 0.5, an
  `errorRate` and a `delta` (Mastra's experiment analytics, `compare` line 55 and `aggregate` line 37). The manager's
  `compareExperiments` returns only the per-item scores. Neither has an interval, a standard
  error, a paired test or pass^k. A score of `notScorable()` is never stored (Mastra's scorer module, line 254), so
  an item lost to a provider error leaves one side's average and no `errorRate` counts it.
- **Hand-made piece.** `packages/evals/src/stats.ts`: Wilson per arm, the difference over the
  questions both arms answered with its standard error and a clustered one by template, the exact
  McNemar test and pass^k. `driver.ts` counts provider errors apart, with their code, and asks the
  question again. The verdict is `distinguished` only when the exact McNemar test is below 5%, the
  mean difference and the McNemar counts lean the same way and, from 50 pairs up, the interval also
  leaves zero; below 50 pairs the exact test decides with the sign check (skill `rounds.md`).
- **Why.** An unpaired average read beside a lost item compares two arms on different questions;
  the study's prototype gave a delta of 0.3 for arms measured on 6 and 5 questions. Questions
  filled from one template fail together, so counting them as independent narrows the interval
  (Miller 2024, arXiv 2411.00640; pass^k from tau-bench, arXiv 2406.12045).
- **Proof.** `packages/evals/src/stats.test.ts` reproduces the prototype (`ci95` 0.033 to 0.825 in
  7 pairs) and the skill's McNemar and Wilson tables; `driver.test.ts` compares our mean with
  `compareExperiments` on the questions without error.
- **Revisit when** Mastra adds paired or interval statistics to its experiment comparison.
