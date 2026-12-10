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
  - apps/server/src/platform/aws-lake-grants.ts
---

# Permissions

A person's role and, for data, what the company granted them decide what they do in a company;
inside Projetos and apps, the lists of their members decide too. Apart from both, the operator is a fact of the installation, not a company role.

## How it works

### Roles

A member holds one of `owner`, `admin`, `developer` and `member`
([`packages/hub-api/src/roles.ts`](../../packages/hub-api/src/roles.ts)).
[`roles.ts`](../../apps/server/src/hub/identity/roles.ts) declares what each role holds with Better
Auth's access control, and the plugin's own routes read the same table.

| Action | Owner | Admin | Developer | Member |
| --- | --- | --- | --- | --- |
| Ask the Assistant, use own model accounts, read members and groups | yes | yes | yes | yes |
| Create and enter Projetos, publish apps, read app data, open a domain for a conversation | yes | yes | yes, only Projetos they created or were given | no |
| Delete a Projeto, manage the company's model accounts and connections | yes | yes | no | no |
| Manage copies, data grants, groups, the internet list, treatment; read the data record | yes | yes | no | no |
| Invite, remove members, change roles | yes | yes | no | no |
| Turn the whole internet on or off, read the administration record, choose the nickname | yes | no | no | no |

Giving a role is also limited: among members, only an owner gives, removes or changes the `owner`
role; the operator, from the Central, may too. A developer
or member removes only themselves, by leaving.

### Admission

[`actions.ts`](../../apps/server/src/hub/identity/actions.ts) names each action of the Hub, who takes
it (`MEMBER`, `COMPANY` or `OPERATOR`), the statement the role needs and whether the rows that decided
stay locked until the commit. [`admission.ts`](../../apps/server/src/hub/identity/admission.ts) reads
the membership in the work's own transaction and returns a proof (`MemberProof`,
`CompanyOperatorProof` or `OperatorProof`) that only that file can construct. An outsider, an
unknown company, a company being deleted and a role without the action get the same not-found, except editing another person's job title or
department, which answers `NOT_IN_ROLE`.

A `COMPANY` action also admits the operator on that company, without being a member. The operator
invites only owners. `OPERATOR` actions are the Central's: clients, their lakes and account kinds.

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

An owner or an administrator uses every connector operation and reads every table, by the statement
`connector: use` ([`may-use.ts`](../../apps/server/src/hub/identity/may-use.ts)). Anyone else gets only
what the company granted to them, to one of their groups or to the whole company. A grant only adds.

A grant is a row of `access.data_grant`: on a connection (`READ`, or `WRITE`, which includes `READ`),
on one operation (a tool), on a layer of the lake, on one table of the `current` or `tratado` layer,
or on one treatment model. Screen: Configurações, Acessos, for owners and administrators
(`PUT .../data-grants/connection` and `/lake`, `GET .../data-grants`). A change replaces one target's rows for one connection, or all its lake rows, writes the
administration record in the same transaction only if something changed, and refuses a target or
resource that left meanwhile.

Connection, tool and lake grants are used. A person reads, of `current`, `tratado` and `negocio`,
the tables their grants cover (`mayReadLake`, [reading](../lakehouse/reading.md)); `raw` is no mark's.

The lake grants also stand in Lake Formation (card #1647). Each `LAYER`, `LAKE_TABLE` and
`TREATMENT_MODEL` row is a mark: `SELECT, DESCRIBE` to the account's IAM principals under a condition
on the reader session's tags, company clause first, written only by `conditionOf`
([`lake-grants.ts`](../../apps/server/src/hub/access/lake-grants.ts)); owners and administrators get the
three areas by the `conexus-gestor` tag. `reconcileLake` reads the marks in one short transaction, then,
as the lake's granter role (`conexus-<lake>-concede`, entered from the company's session of that lake),
lists the three areas and each known table, grants itself only the tables whose listing lacks its own
grant (a table lists its grants only to a granter holding one there; a table the lake lacks lists
nothing) and lists those again, then grants and revokes the difference, one after the other
([`lake-sight.ts`](../../apps/server/src/hub/access/lake-sight.ts),
[`aws-lake-grants.ts`](../../apps/server/src/platform/aws-lake-grants.ts)). A place it still cannot see
whole counts as one failure. Batches hold 10 marks or 4 of its own grants, and one table's entries go
in one lane, since two batches writing one table at once fail. Only grants under this
company's clause are revoked. A change in Acessos, a copy round's close, a treatment run's close and an
hourly clock ask a reconcile; one runs per company, and asks meanwhile give one more run. A reconcile
with a failed entry logs `LAKE_GRANTS_FAILED` with the company, the count and the distinct reasons,
never a message: the AWS error codes of the grant, revoke, self-grant and listing calls that were
refused, and `NO_ANSWER` or `HIDDEN` for a place AWS gave no code for (a silent listing, a table still
unlisted after the granter granted itself it), so a count never comes without a reason. A swap's
rename erases a table's grants, so the treatment spec carries each model's own marks
(`marksOfTables`, the areas' grants stay the reconcile's) and the task grants them again right after
the rename, before the old table is dropped
([`swap.py`](../../apps/extraction/src/conexus_extraction/swap.py)); a refused grant only prints.

A read enforces the marks: the Hub enters the lake's reader role with the asker's session tags, the
company and the person plus either `conexus-gestor` or one `conexus-g-<team>` tag per team, so Lake
Formation answers only the tables whose condition the tags satisfy
([`aws-reader.ts`](../../apps/server/src/platform/aws-reader.ts)). A member of more than 48 teams
reads no lake. A removed mark holds from the next query that follows the reconcile's revoke.

### Who speaks

A read carries a `Speaker`: a person (role and grants), an agent (the person's, within what its
version declares) or a published version (what it declares, checked at publish time).
[`hub/access`](../../apps/server/src/hub/access/) is the door that says what a principal may use:
`createAccess().viewOf` lists the company's systems, asks `mayUseEach` and keeps only the allowed
operations. The data catalog uses it ([reading company data](../lakehouse/reading.md)).

### The second wall

PostgreSQL row policies bound each scope to its company on the Hub's tables
([0039](../../docs/decisions/access/0039-company-scope-and-row-policy-in-the-hub.md)). Better Auth's
own tables have no policy, so reads of them filter by the person or company in the query.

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
- Who knows who reads the lake, and how the marks become grants:
  [0078](../../docs/decisions/lakehouse/0078-how-the-lake-knows-who-reads.md).
- Admission, locks and not-found: [security S6 to S13](../../docs/guides/security.md).
