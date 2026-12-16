---
title: The Central
description: The Operations Central with its clients and their deletion, the bell of notifications, the company's administration record and the Hub's status.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/hub-api"
code:
  - apps/server/src/hub/operations/
  - apps/server/src/hub/status/
  - apps/server/src/hub/notifications/
  - apps/server/src/hub/audit/
  - apps/server/src/central-of.ts
  - apps/web/src/hub/operations/
  - apps/web/src/hub/status/
  - apps/web/src/hub/notifications/
---

# The Central

The Operations [Central](../../docs/glossary.md#central) is Conexus's own side of the [Hub](../../docs/glossary.md#hub): its record of the client [companies](../../docs/glossary.md#company). This
page also covers three pieces that report what happens: the bell, the administration record and
the Hub's status.

## How it works

### Clients

Only the [operator](../../docs/glossary.md#operator), a person the installation marks as its administrator, uses the Central. The
screens under `/operations` answer not found to any other signed-in person, and the Hub refuses
on its own every call about clients
and about a client's [lake](../../docs/glossary.md#lake) in the Central. The Hub's status, below, is public.

A client is a CNPJ and a legal name over a company that identity owns. The operator can:

- **Register** it, which creates the company with no member and the first owner's invitation, in
  one transaction. The e-mail leaves after the commit. An attempt key makes a repeat safe, and a
  CNPJ already registered is refused.
- **Correct** it, only while its administrator is awaited, at the revision read.
- **Delete** it, confirming the name. With nothing outside the Hub's database, that is one
  transaction. With a Neon database or a lake, the company is first marked as deleting, which ends
  every admission; then its [apps](../../docs/glossary.md#app)' Workers, its conversations, the database and the lake go, and a
  last transaction removes the rows. If a step fails, the client stays `DELETING` and the same
  request resumes.

[`central-of.ts`](../../apps/server/src/central-of.ts) joins the Central to the lakes it frees.
The operator also creates and deletes a client's lake there ([lakehouse](../lakehouse/overview.md)).

### The bell

[`hub/notifications`](../../apps/server/src/hub/notifications/) stores notifications of two kinds
of event, each row visible to its person only: a treated table that held or came back, and an
automation's run that ended or paused. The screen reads the list every minute while the window is
visible, shows the unread count and marks them as read. The list has 30 a page.

A treatment run that closes tells who may approve treatments (owner and administrators), once per
change: a model that holds when its last built-or-held run had not, and a model that builds after a
hold. A skipped or failed run changes nothing. A model holds when a blocking test of its own fails,
or when a table of the same run that a blocking relationship of it checks against does not swap
([`treat.py`](../../apps/extraction/src/conexus_extraction/treat.py)). The close commits first, then `notify.treatmentChanged`
writes one row per person and model and sends one e-mail for each new row, with the table's name, the
hour and the link, and nothing of the data. The link is `/<nickname>/data/<layer>/<table>`, the company's
`/<nickname>` for a table that left, and `/companies/<id>` while the owner has chosen no nickname. A row or e-mail that fails is printed
(`TREATMENT_NOTICE_FAILED`, `TREATMENT_MAIL_FAILED`) and the run stays closed. The panel lists these
rows (`<tabela> travou`, `<tabela> voltou`), and tapping one opens the table, or the company's home
when the table no longer exists. The bell uses `textOf` to show the table's label in the screen's
language. The treatment e-mail uses `portugueseOf` and keeps the label in Portuguese.

An automation's row is one per run; a new one for a scheduled run or a pause also sends an e-mail
that names the automation, with none of the answer. Its link opens the run's conversation, the
automation when there is none, or the company's home on a pause.

:::warning
Nothing on `main` calls `notify.automationRan`, because the server has no automations. The panel
lists no automation row; old unread ones only count and can be marked read.
:::

### The administration record

[`hub/audit`](../../apps/server/src/hub/audit/) keeps who changed people, access, [connections](../../docs/glossary.md#connection) and
publication. A [subject](../../docs/glossary.md#subject) calls `recordAdmin` in its own transaction, so the act and its line commit
together. When Better Auth has already committed the act, `recordAfterLibrary` writes the line in a
second command; if that fails, the act stands and the log says `ADMIN_ENTRY_NOT_RECORDED`.

A line stores the actor's name and, when there is a subject, the subject's name. It stores
**Conexus** for an operator, not the operator's personal name. The migration fills older lines
from the accounts on record. Later account changes do not rewrite those names. Only the
company's owner reads it, 50 lines a page, newest first, in the **Administração** tab of
**Registro de dados**.

### The Hub's status

The server writes a row at each start. `GET /api/status`, which needs no session, answers the live
version and the last two starts. The Central's **Estado do Hub** shows them in Brasília time.
`GET /api/health` only says the program is alive, without touching a database.

## Where it lives

| Part | Server | Screen |
| --- | --- | --- |
| Clients | [`hub/operations`](../../apps/server/src/hub/operations/) | [`hub/operations`](../../apps/web/src/hub/operations/) |
| Bell | [`hub/notifications`](../../apps/server/src/hub/notifications/) | [`hub/notifications`](../../apps/web/src/hub/notifications/) |
| Administration record | [`hub/audit`](../../apps/server/src/hub/audit/) | [`hub/data`](../../apps/web/src/hub/data/) |
| Status | [`hub/status`](../../apps/server/src/hub/status/) | [`hub/status`](../../apps/web/src/hub/status/) |

## What exists today

All four run. The treatment is the bell's one producer. Notifications also have a table of addresses for
[copy](../../docs/glossary.md#copy) failures (`alert_recipient`) that no code reads or writes.

## How to change it

A new act in the record adds its kind to `ADMIN_ENTRY_KINDS` and its shape to `AdminEntry` in
[`admin-entries.ts`](../../packages/hub-api/src/admin-entries.ts), calls `recordAdmin` where the act
commits (`recordAfterLibrary` for a library's act), writes its sentence in
[`admin-sentences.ts`](../../apps/web/src/hub/data/utils/admin-sentences.ts), with its words in the
`data` catalogs, and takes a migration for the table's
check.

## Decisions and rules

- Company scope and row policy, the operator's included: [0039](../../docs/decisions/access/0039-company-scope-and-row-policy-in-the-hub.md).
- Invitations by e-mail: [0017](../../docs/decisions/access/0017-invitation-email-cloudflare.md).
- Resources outside the database are freed with no transaction open: [data D22](../../docs/guides/data.md).
