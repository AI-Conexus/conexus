---
title: The Hub side of an app
description: How the Hub stores a version, sends it to the Prévia, publishes it, admits who uses it and keeps the app's database.
sidebar_position: 4
packages:
  - "@conexus/server"
code:
  - apps/server/src/modules/apps/
  - apps/server/src/platform/projects/
  - apps/server/src/infra/cloudflare/cloudflare.ts
  - apps/server/src/modules/apps/postgres/migration-outcome.ts
  - apps/server/src/modules/apps/postgres/migration-rule.ts
---

# The Hub side of an app

A [version](../../docs/glossary.md#apps) reaches the [Hub](../../docs/glossary.md#the-product) through `hub.apps.sendFromBuilder`. From there the Hub owns the [app](../../docs/glossary.md#apps): it
stores the version, puts it on Cloudflare, migrates the app's database, moves the [Prévia](../../docs/glossary.md#apps) to it, and
later publishes it. Code is under `apps/server/src/modules/` unless a path says otherwise.

## How it works

### A Project and its app

A [Project](../../docs/glossary.md#apps) is a row in `projects.project` (`platform/projects/schema.ts`): a name unique in its
[company](../../docs/glossary.md#people-and-access), a deletion mark and a `host_label`. The label is
`<name part>--<company nickname>`, built once from the name and never rewritten
(`hostLabelOf` in `packages/contracts/src/identity/address.ts`). The app's host is that label under the apps'
domain. A Project deleted and created again with the same name gets a new id and the same label,
so the [dispatcher](../../docs/glossary.md#apps) cuts old sessions with `PROJECT_REPLACED`.

The first Project of a company also creates the company's Neon project (region São Paulo,
PostgreSQL 18), named `<nickname>-<companyId>` (`platform/projects/company-database.ts`). A claim row keeps two creations from racing while Neon prepares.

The app itself has its own tables in schema `apps` (`modules/apps/schema.ts`). The `app` row appears
on the first send. It holds two pointers, `live_version_id` (the Prévia) and
`published_version_id`, plus the claim of a send in progress and `database_ready`. Each
`app_version` keeps the [Builder](../../docs/glossary.md#agents)'s version number, a state (`sending`, `ready`, `failed` or
`pruning`), the manifest and a digest. Files are stored once per company by SHA-256 as `blob` rows.

### Sending a version to the Prévia

The end of a Builder turn calls `apps.sendFromBuilder` as the turn's person, with the run id as the
attempt key (`apps/server/src/main.ts`, `modules/apps/app-versions.ts`). `sendVersion`
(`modules/apps/send.ts`) runs in this order, following decision
[0046](../../docs/decisions/apps/0046-version-worker-first-migrations-in-one-transaction.md):

1. One transaction stores the blobs, the version as `sending` and the files, and takes the app's
   send claim. A second send while a live claim exists is refused with `APP_VERSION_SENDING`.
2. With no transaction open, the Hub uploads the Worker `v-<versionId>` to the Workers for
   Platforms namespace (`apps/server/src/infra/cloudflare/cloudflare.ts`). The upload carries no binding,
   the CPU limit, tags naming the company and the Project, and the screens as static assets. A
   module that throws at start fails the send as `APP_VERSION_NOT_STARTING`, before any database
   is touched.
3. The Hub asks Neon for the owner's connection string for this act only. If the app's database is
   not ready, it creates the schema and the logins.
4. It applies the version's pending migrations as the migration login, all of them in one
   transaction with their ledger rows.
5. A last transaction checks the claim is still this send's, marks the version `ready`, moves
   `live_version_id` to it and marks old versions for pruning.

A send is refused unless its sender reaches every [lake](../../docs/glossary.md#data) table the app's versions name, the new one
included, and every table already in the app's published data (`reachesAppData` in
`modules/apps/data-reach.ts`), because the app's code reads all of it as one login.

Before each outside step the send checks that the Project is not being deleted and that the claim
is still its own. A failure marks the version `failed` with its code, frees the claim and leaves
the pointer where it was.

Pruning keeps the new version, the published one and the three newest other `ready` versions,
and removes the rest, Worker first (`modules/apps/prune.ts`).

### The Prévia and the published app, each on its host

There is one Worker per version, and each environment has its own host ([0024](../../docs/decisions/apps/0024-app-address-one-host-per-app.md)): the published app
at `<label>`, the Prévia at `<label>--previa`, under the same apps' domain. The host a visit opens
says which version it runs ([the app contract and the dispatcher](app-contract-and-dispatcher.md)).
A tab opened through `/apps/open` is on the published host and runs `published_version_id`. The
Prévia's frame in the Hub (`apps/web/src/features/apps/components/preview/preview.tsx`) loads the Prévia's host,
which the Hub sends as `Project.previewAddress`; it runs `live_version_id`, or the example app
before the first version (`callTo` in `modules/apps/handoff.ts`). Only who is in the Project enters the
Prévia (`projectAccess`, `platform/projects/hosts.ts`). A label of 56 to 63 characters, made before the Prévia's mark was reserved, has no Prévia
host: the Hub sends `previewAddress: null`.

### Publishing, and going back

Publishing moves only `published_version_id` (`publishIn` in `modules/apps/live.ts`). It runs in one
transaction: lock the app, find a kept `ready` version by number, check that the Project still
grants every [connector](../../docs/glossary.md#connecting-systems) read the manifest declares (`ungranted`), check that who publishes reaches
all of the app's data (`reachesAppData`'s rule, against the catalog read before the transaction),
and move the pointer. The Prévia, the Builder's Git and the data stay as they are, and a send in
progress neither blocks it nor fails because of it.

There is no separate rollback: going back means publishing an earlier kept version. Migrations are
not undone, and a migration that would break the version still running is rolled back
([the app database](#the-app-database)).

### Who uses the app, with which role

Who is in the Project enters as `BUILDER` and holds every [role](../../docs/glossary.md#people-and-access): an owner and an administrator are
in every Project, a developer in the ones they created or were given
(`projects.project_member`), and a member in none. This holds for the Prévia and for the published
app. Anyone else needs a row in `projects.app_access` and enters only the published app, as `USER`
with that row's role (`platform/projects/hosts.ts`). A member of the company is put on the list by
choosing their name. Who is outside the company enters by an app invitation only. Whoever builds in
the Project manages its list. Only an owner or an administrator reads the company's list and takes
a person off every app.

A row with `every_role` holds every role. Only the migration to the list writes it, so a member who
already used an app keeps what they had. Choosing a role for that row turns it off. The role
offered must be one the published manifest declares (`platform/projects/app-access.ts`). Revoking access
deletes the row and ends the person's app sessions. A role the published version stops declaring
stays on the row: the person still opens the app, with no role.

### The app database

Each Project has one schema, `app_<projectId>`, inside its company's Neon project, and three
logins (`appLogin` in `packages/contracts/src/apps/app-login.ts`):

- `app_<id>_run` runs the app, with `statement_timeout` 5 s and `transaction_timeout` 6 s;
- `app_<id>_migrate` owns the schema and applies migrations, with no timeouts, so a version's
  migration transaction is not cut;
- `app_<id>_read` reads only, for the Project agents' `app_data_read` and the Dados page.

The Prévia and the published app use the same schema and the same run login. A version that
reaches the Prévia migrates the tables the published app is reading. That is why each migration
batch runs an outcome check inside its one transaction, around the migrations
(`apps/server/src/modules/apps/postgres/migration-outcome.ts`). It copies every table first and rolls back if
a column disappears, a type changes incompatibly, or a value or a row is lost, so the previous
version keeps reading and writing. Before running, a parser allows only a fixed list of statement
kinds (`apps/server/src/modules/apps/postgres/migration-rule.ts`). A migration already applied whose SHA-256
changed is refused.

No password is stored. Each is an HMAC-SHA-256 of the login name under the installation's app
login key, computed by the Hub when it creates the login and by the dispatcher on each call. The
logins exist only inside their company's Neon project, so a derived password opens nothing in
another company's project.

### What the Hub repairs at start

After it starts listening, the Hub runs `apps.repair()` (`modules/apps/repair.ts`) without blocking
start. For each company with an app, it fails sends whose claim expired, finishes marked
deletions, uploads again any missing Worker of a Prévia or published version from the blobs it
keeps, creates the schema and logins again, applies the Prévia's migrations, and prunes what is
marked. This covers a database restored or a Worker Cloudflare lost. Older kept versions are not uploaded again.

### Deleting a Project

Deletion marks the Project first, so every read, admission and send treats it as gone. Then,
with no transaction open, the Hub removes every version's Worker, drops the schema and the three
logins, deletes the app's rows, releases the Builder's conversations and deletes the Project row
(`modules/apps/removal.ts`, `platform/projects/marked.ts`). A step that does not confirm leaves the mark,
and the next start resumes it. The company's Neon project stays until the company itself is
deleted.

## Where it lives

[`modules/apps/`](../../apps/server/src/modules/apps/) holds send, publish, prune and repair;
[`platform/projects/`](../../apps/server/src/platform/projects/) the hosts and the access list.

## What exists today

An owner, an administrator or a
developer publishes (`platform/identity/roles.ts`); a member does not.

## How to change it

A new step of a send goes in `send.ts` in the order above, with the claim check before it. A new
statement kind in a migration changes `migration-rule.ts`.

## Decisions and rules

- [0046](../../docs/decisions/apps/0046-version-worker-first-migrations-in-one-transaction.md).
- [0024](../../docs/decisions/apps/0024-app-address-one-host-per-app.md).
