---
description: The rules for how Conexus stores data and changes its schema.
---

# Data guide

How Conexus stores data and changes its schema. This guide follows
[Evolutionary Database Design](https://martinfowler.com/articles/evodb.html) by Pramod Sadalage and
Martin Fowler, with the PostgreSQL documentation for roles and constraints. Rules read as the
opening of the [delivery guide](delivery.md) says. Neon's own sign-in, functions and storage are not
used.

Owners next door: [architecture](../architecture.md) for stores and company isolation,
[security](security.md) for authority, [code](code.md) for errors and [testing](testing.md) for proof.
Database roles and grants live beside the migrations, not in a second list here.

## 1. Stores

- **D1.** The Hub's database **must** hold the Hub's tables and the model accounts and
  network domains in a schema of its own (`builder`, `{harness/schema/tables,modules/agents/schema}.ts`), and Mastra's tables **must** live in a separate database under a
  login that cannot enter the Hub's. [database grants]
- **D4.** Each owner **should** have its own schema, not `public`. Failure: unrelated migrations
  create the same name and unintentionally widen privileges. [review]

## 2. Schema and migrations

- **D5.** Drizzle **should** own schema and generated migrations at the version fixed in [0005],
  with justified custom SQL for what it cannot generate and reproducible reference data. Examine
  impact, not just syntax. Failure: a manual database edit never reaches the next environment,
  or a generated rename drops data. [review]
- **D6.** A migration **must** only add, and a rename or a drop **must** be a later migration, after
  no running code reads the old shape. A pull request that drops a column or a table also adds a
  line to the exceptions of the roll-back in [architecture](../architecture.md), naming the release
  before which no image runs on the migrated database: the schema of an older image names the
  column in every read of the whole row. [CI migration check, review]
- **D7.** A migration that reached main **must not** change; before that it may. [CI migration check]
- **D9.** Migrations **must** run by the program's `migrate` subcommand before the Hub starts, on
  the direct address, and the program **must** refuse to start when the database lacks a
  migration it ships with. [boot check]
- **D10.** Roles and grants **must** be created by SQL, and the Hub's login **must not** own a
  table, be a superuser or have `BYPASSRLS`. [catalog snapshot]
- **D11.** The role and grant list **must** change only in a pull request of its own, with the
  founder's word. [catalog snapshot, `catalog.test.ts`]
- **D12.** Grants **must** keep each login's verbs and columns narrow, and **must not** be treated as
  row authorization: admission owns that ([security S7](security.md)). [catalog check, review]
- **D13.** Removing a function **should** check its exact signature, callers and the replacement's
  invariants without implicit cascade. Failure: `CASCADE` removes protection another path still
  needs. The migration checker is a heuristic, not a complete SQL parser. [review]
- **D32.** `migrate` **must** set a login's password only when that login, with its key file's
  password, is refused with 28P01. [`migrate.test.ts`, the verifier unchanged]
- **D33.** An index on an ICU collation (the Projects' unique name and `connection_name_key`, the company's connection name, both `und-x-icu`) **must** be rebuilt
  with `REINDEX` when the provider's ICU major version changes. PostgreSQL only warns of the
  mismatch, and a stale index lets a duplicate in or hides a row. Failure: "Ação" and "AÇÃO" both insert after an upgrade. [review]

A database is reproducible when every change is a versioned file applied the same way everywhere.
Neon's owner login joins `neon_superuser`; the Hub's runtime login does not [0038].

## 3. Where a rule lives

- **D15.** Always-true integrity **should** use PostgreSQL constraints: nullability, keys, checks,
  partial unique indexes, restricted deletion and exact numeric money. Failure: concurrent requests
  both pass a uniqueness `if` and insert duplicates. [review]
- **D16.** Business rules **should** be explicit TypeScript over the decided rows, with integrity
  left to the database rather than duplicated. Failure: a trigger and a screen compute different
  permissions. [code C26](code.md) owns the single source. [review]
- **D17.** Cross-owner foreign keys **should** protect real identity or containment, not convenience.
  Failure: a convenient FK prevents removal of data its owner already considers removed. [review]
- **D18.** Each new column and contract field **should** have a known writer and consumer. Failure:
  `expiresAt` reaches the client but no screen distinguishes expired from pending. knip cannot
  detect an unread database field. [review]

## 4. Access code

- **D19.** A store **must** reach the database only through the database module of `{platform,infra}/`, and
  only that module **may** import the driver. [dependency-cruiser]
- **D20.** Values **should** be bound parameters, with raw SQL reserved for controlled structure,
  never external values. Failure: concatenating a submitted filter changes the query. Banning
  every `sql.raw()` would also reject legitimate static SQL. [review]
- **D22.** Effects decided together **should** share one transaction, with visible write scope,
  isolation and locks chosen for the decision, and external effects separated from bounded lock
  holding. Failure: setting a password fails after its one-use link was consumed, or a vendor call
  holds a row lock indefinitely. PostgreSQL's [isolation semantics](https://www.postgresql.org/docs/18/transaction-iso.html)
  explain the choice: repeatable read shares a snapshot but can require retry after concurrent
  updates; read committed with row locks lets the next command decide on the committed row.
  Neither an isolation name nor a ban on `merge` proves atomicity. The lock order counts the rows a
  cascade reaches: a deletion locks the parent first and the cascaded child after, so a decision that
  holds the child and then writes a row checked against the parent takes the parent first. For
  example, deciding a publish request holds the app, then the asker's membership, then the request,
  or removing the asker deadlocks with the decision. [review]
- **D25.** There **must not** be a session-level lock, or a session setting outside a transaction,
  and a single owner **must** end when its holder dies: a lease row with an expiry, renewed by
  activity, or the outside system's own guarantee, as a lake copy's one open run closed through its
  queue [0076] and a company lake's stack, unique by name and created with CloudFormation's
  `ClientRequestToken` (`@aws-sdk/client-cloudformation@3.1175.0` `models_0.d.ts:2117-2134`).
  The one exception:
  the `migrate` connection, on the direct address, opens with its limits in `options`, so
  PostgreSQL itself cancels a stuck migration and frees its locks; killing the client does not.
  Founder, 2026-10-22: "1 sim 2 A". [CI search]
- **D27.** Nothing **may** keep a connection or send a statement while nobody uses Conexus, except
  the copies' clock and Mastra's scheduler.
  The copies' clock keeps each copy's next time in the copy's row. It reads the copies at the Hub's
  start, when a copy is saved and when one is due, then sleeps until the earliest one. With no
  scheduled copy it sets no timer. When the database does not answer, it tries again each minute.
  Mastra's scheduler, from the first schedule row, reads its table at start, when an automation is
  created, resumed or moved (`wake()`), and at each fire, then sleeps until the earliest one, so the
  database sleeps between fires (Mastra 1.86.0; founder, 2026-11-04: "A").
  It reads again every `tickIntervalMs` (10 s) while fires are due or its last lap was busy, and
  when reading the next fire fails, so a database that does not answer is read every 10 s.
  With no
  row, `startWorkers()` reads the table once at start and never again. [sleeping-database test]

## 5. Generated apps

- **D28.** A generated app **must** reach its data only through `db.query(text, values)`, which only
  reads, and `db.batch` for writes, in one transaction. The rule against two separate writes for one
  action **must** live in the Builder's server skill. [PostgreSQL, dispatcher]
- **D29.** An app's migrations **must** live in its own Git. The Hub **must** apply them with that
  app's migration login, and read them as SQL before Preview. [the Hub, review]
- **D31.** A column that belongs to the engine **must** leave in the code that owns the read, never
  be hidden only by a screen. Failure: Dados showed a copy engine's `_pass` as data (issue 946).
  [review]

## 6. Change with real data

- **D30.** Without company data, a shape transition **should** finish in one step: add, move every
  caller, then drop in a later migration of that step. With real data, follow D6 across steps.
  Failure: keeping two unused shapes forces every future step to synchronize them. [review]
