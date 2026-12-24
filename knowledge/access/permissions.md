---
title: Permissions
description: Who may do what in a company, from the four roles and the installation's operator to the grants of data and the fields of the Hub that authorize each screen action.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/hub-api"
code:
  - apps/server/src/hub/identity/roles.ts
  - apps/server/src/hub/identity/actions.ts
  - apps/server/src/hub/identity/admission.ts
  - apps/server/src/hub/identity/may-use.ts
  - apps/server/src/hub/access/
  - apps/web/src/hub/access/
  - packages/hub-api/src/roles.ts
  - packages/hub-api/src/data-grants.ts
---

# Permissions

A person's [role](../../docs/glossary.md#role) and, for data, what the [company](../../docs/glossary.md#company) granted them decide what they do in a company;
inside [Projetos](../../docs/glossary.md#project) and [apps](../../docs/glossary.md#app), the lists of their members decide too. Apart from both, the [operator](../../docs/glossary.md#operator) is a fact of the installation, not a company role.

## How it works

### Roles

A member holds one of `owner`, `admin`, `developer` and `member`
([`packages/hub-api/src/roles.ts`](../../packages/hub-api/src/roles.ts)).
[`roles.ts`](../../apps/server/src/hub/identity/roles.ts) declares what each role holds with Better
Auth's access control, and the plugin's own routes read the same table.

| Action | Owner | Admin | Developer | Member |
| --- | --- | --- | --- | --- |
| Ask the [Assistant](../../docs/glossary.md#assistant), use own model accounts, read members and groups | yes | yes | yes | yes |
| Create and enter Projetos, publish apps, read app data, open a domain for a conversation | yes | yes | yes, only Projetos they created or were given | no |
| Delete a Projeto, manage the company's model accounts and [connections](../../docs/glossary.md#connection) | yes | yes | no | no |
| Manage [copies](../../docs/glossary.md#copy), data [grants](../../docs/glossary.md#grant), groups, the internet list, treatment; read the data record | yes | yes | no | no |
| Invite, remove members, change roles | yes | yes | no | no |
| Turn the whole internet on or off, read the administration record, choose the nickname | yes | no | no | no |

Giving a role is also limited: among members, only an owner gives, removes or changes the `owner`
role; the operator, from the [Central](../../docs/glossary.md#central), may too. A developer
or member removes only themselves, by leaving.

### Admission

[`actions.ts`](../../apps/server/src/hub/identity/actions.ts) names each action of the [Hub](../../docs/glossary.md#hub), who takes
it (`MEMBER`, `COMPANY` or `OPERATOR`), the statement the role needs and whether the rows that decided
stay locked until the commit. [`admission.ts`](../../apps/server/src/hub/identity/admission.ts) reads
the membership in the work's own transaction and returns a proof (`MemberProof`,
`CompanyOperatorProof` or `OperatorProof`) that only that file can construct. An outsider, an
unknown company, a company being deleted and a role without the action get the same not-found, except editing another person's job title or
department, which answers `NOT_IN_ROLE`.

A `COMPANY` action also admits the operator on that company, without being a member. The operator
invites only owners. `OPERATOR` actions are the Central's: clients, their [lakes](../../docs/glossary.md#lake) and account kinds.

### What the screens read

Screen actions do not decide from the role (the one exception is the guard of the owner's welcome
steps). The Hub sends the answer:

| Screen action | Field of the answer |
| --- | --- |
| Invite, and with which roles | `mayInviteAs` of the company |
| Remove a person, or leave | `mayRemove` of the member row |
| Change a role, and to which | `mayChangeTo` of the member row |
| Edit job title and department | `mayEditProfile` of the member row |
| Tabs and buttons of copies, network, treatment, records, groups, grants, app data, building | `may.<name>` of the company ([`CompanyMay`](../../packages/hub-api/src/roles.ts)) |

`mayRemove` is true for the person themselves, or for someone who may remove and gives the row's role
([`memberships.ts`](../../apps/server/src/hub/identity/memberships.ts), `viewOf`). It does not count
the owners, so on the only owner a button can still lead to the refusal described in
[access](overview.md).

### Data: connectors and the lake

An owner or an administrator uses every [connector](../../docs/glossary.md#connector) operation and reads every table, by the statement
`connector: use` ([`may-use.ts`](../../apps/server/src/hub/identity/may-use.ts)). Anyone else gets only
what the company granted to them, to one of their groups or to the whole company. A grant only adds.

A grant is a row of `access.data_grant`: on a connection (`READ`, or `WRITE`, which includes `READ`),
on one operation (a tool), on a layer of the lake, on a folder of a layer (a name prefix of one or
two levels, `LakeFolder`), on one table of the `bronze` or `silver` layer, or on one treatment model
(its `gold` table). A lake grant has one level, read. Screen: Configurações, Acessos, for owners and administrators
(`PUT .../data-grants/connection` and `/lake`, `GET .../data-grants`): by group or person, a tree of each
layer's folders and tables to mark; by place (`?tab=resource&layer=…&folder=…` or `&table=…`), who reads a
layer, folder or table and where it comes from, with "Dar acesso" and "Tirar". The web keeps its own copy of
the reach rule ([`reach.ts`](../../apps/web/src/hub/access/utils/reach.ts), tested on the server's cases)
and one editor of a target's lake from a place ([`marks.ts`](../../apps/web/src/hub/access/utils/marks.ts));
a `silver` table is found by the `id` of the copy its `listTreatedTables` entry carries, never by name.

A write carries what its author saw and what they chose (code C38): `from` and `access` for one
connection (`PUT .../connection`), or for each changed layer of the lake (`PATCH .../lake`); a layer
left out stays. Under the target's advisory lock, a unit that already stands as chosen is left, one
that no longer stands as `from` refuses the whole write with 412 `WRITE_STALE`, and the rest are
replaced. So two administrators on different layers or connections both succeed, and neither puts back
what the other removed. A screen then reads the grants again and keeps the refusal's words on it. The
change and its administration record commit together, and a target or resource that left meanwhile is
refused. Both operations declare `write: { kind: 'edit' }` on the contract
([`operation.ts`](../../packages/hub-api/src/operation.ts), card #2350).

Acessos shows connector subject and tool labels in the screen's language, using `textOf`.
Grants still identify a tool by its operation id, not by the displayed label.

Connection and tool grants are used. The lake grants fold into one `LakeReach`
([`granted-reach.ts`](../../apps/server/src/hub/access/granted-reach.ts),
[`lake-reach.ts`](../../apps/server/src/hub/identity/lake-reach.ts)): containers of the three layers,
where a layer covers its folders and tables, a folder every name under `<folder>__` (now and later,
not a look-alike such as `vendasx__`), and a table itself; a covered container drops out.
`mayReadLake` gives it, `ALL` for an owner or an administrator. The reach decides which
[folders and tables](../lakehouse/folders.md) a person lists in each layer, which tables the
[lake read](../lakehouse/reading.md) shows and answers, and, through `mayReadTables`, which `bronze`
tables the copy screens and the apps' data count as theirs. Whoever manages data grants makes a
folder and moves a `silver` or `gold` table; the mark on a moved table names it by id and holds,
while a folder mark covers whatever is in the folder at each read.

A lake grant lives only in the Hub's database: changing one makes no AWS call, and nothing
reconciles AWS with the grants. In Lake Formation the
lake's recipe gives the company's reader role `SELECT, DESCRIBE` on every table of `bronze`, `silver`
and `gold`, the same whatever the grants say
([`lake.ts`](../../infra/aws/lib/lake.ts)). The person's fence is an STS session policy:
[`lake-view.ts`](../../apps/server/src/hub/data/lake-view.ts) `readerAccessOf` turns the reach into
`ALL` (no policy) or the policy of its containers
([`aws-reader.ts`](../../apps/server/src/platform/aws-reader.ts) `policyOf`, at most 2,048 characters).
When the whole reach does not fit, a table read takes only the table asked, and a query the container
of each table it names inside the reach; a query still too large is `QUERY_REFUSED`. `readersOf`
keeps one Athena client per lake, person and policy, so each session names its own reader in AWS's
record and a removed mark enters a new session at the next read.
A person whose grants cover nothing is answered without a call to AWS.

### Who speaks

A read carries a `Speaker`: a person (role and grants), an agent (the person's, within what its
version declares) or a published [version](../../docs/glossary.md#version) (what it declares, checked at publish time).
[`hub/access`](../../apps/server/src/hub/access/) is the [door](../../docs/glossary.md#door) that says what a principal may use:
`createAccess().viewOf` lists the company's systems, asks `mayUseEach` and keeps only the allowed
operations. The data catalog uses it ([reading company data](../lakehouse/reading.md)).

### The second wall

PostgreSQL row policies bound each [scope](../../docs/glossary.md#scope) to its company on the Hub's tables
([0039](../../docs/decisions/access/0039-company-scope-and-row-policy-in-the-hub.md)). Better Auth's
own tables have no policy, so reads of them filter by the person or company in the query.
Saved queries (`readSavedQueries`, `keepSavedQueries`) show it: a member writes and deletes only their own, the policies also
let the company's members read those marked shared, and the list gives them only to who reads some lake table.

## Where it lives

| Part | Where |
| --- | --- |
| Roles, actions, admission, who uses what | [`hub/identity`](../../apps/server/src/hub/identity/) |
| Grants of data and the access door | [`hub/access`](../../apps/server/src/hub/access/) |
| Wire shapes | [`roles.ts`](../../packages/hub-api/src/roles.ts), [`data-grants.ts`](../../packages/hub-api/src/data-grants.ts) |
| Grants screen | [`apps/web/src/hub/access`](../../apps/web/src/hub/access/) |

## What exists today

Roles, admission and data grants run. Access to one app of a company is kept by Projects, not here.

## How to change it

A new thing a role may do adds a statement in `roles.ts`, an entry in `actions.ts` and, when a screen
needs it, a `may` field in `CompanyMay` filled by `readCompany`
([`companies.ts`](../../apps/server/src/hub/identity/companies.ts)). A new kind of grant adds its
column checks in [`tables.ts`](../../apps/server/src/hub/access/tables.ts) with a migration.

## Decisions and rules

- Company scope and the row policy:
  [0012](../../docs/decisions/access/0012-company-column-row-policy-later.md),
  [0039](../../docs/decisions/access/0039-company-scope-and-row-policy-in-the-hub.md).
- Who reads the lake:
  [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md), and the Hub deciding
  each read: [0089](../../docs/decisions/lakehouse/0089-the-hub-decides-each-read.md).
- Admission, locks and not-found: [security S6 to S13](../../docs/guides/security.md).
