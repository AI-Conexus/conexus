---
title: Access
description: Companies, people, sign-in and invitations on Better Auth's organization and admin plugins, with what the Hub adds around them and who keeps a company's last owner.
packages:
  - "@conexus/server"
  - "@conexus/web"
  - "@conexus/contracts"
code:
  - apps/server/src/platform/identity/
  - apps/web/src/features/identity/
  - apps/server/src/infra/http/access.ts
---

# Access

Better Auth holds the people, the sessions, the [companies](../../docs/glossary.md#people-and-access) (its organizations), the members, the
invitations and the groups (its teams). The [Hub](../../docs/glossary.md#the-product) configures it, adds hooks around its endpoints and decides, in its own admission, who may do each thing on its own routes; the library's endpoints
decide from the same [role](../../docs/glossary.md#people-and-access) table ([permissions](permissions.md)).

## How it works

### Setup

[`auth.ts`](../../apps/server/src/platform/identity/auth.ts) builds the one Better Auth instance with the
Drizzle adapter, e-mail and password, and these plugins: `organization`, `admin`, `haveIBeenPwned`
and the Hub's own `conexus-invitation`. Sign-up is closed. The company is the plugin's organization,
stored as `company`. [`organization.ts`](../../apps/server/src/platform/identity/organization.ts) holds
the options: only the Operations [Central](../../docs/glossary.md#the-product) creates or deletes a company, an invitation lives two days,
and a new invitation cancels the pending one of the same address.

The library routes everything under `/api/auth`. The Hub closes with `disabledPaths` the paths no
screen uses; a few that no screen calls stay open or cannot be named there ([`auth-closed-paths.ts`](../../apps/server/src/platform/identity/auth-closed-paths.ts)).

### The session

A session ends after 30 minutes idle and is renewed on use, and a hook and a second check cap it at
8 hours from its creation. The cookie is a `__Host-` cookie and the cookie cache is off, so each
read finds the row. The library limits attempts on sign-in, invitations and password recovery in the database; the
password and decline routes of an [app](../../docs/glossary.md#apps) invitation are limited in the Hub process's memory. The HTTP answers of sign-in and of the session read carry no token.

[`infra/http/access.ts`](../../apps/server/src/infra/http/access.ts) is the browser boundary of the
Hub's own API: it refuses requests of another site, checks the origin of writes and, by default,
requires a session on every route.

### The first person and a company

The `first-person` command ([`commands.ts`](../../apps/server/src/commands.ts)) creates the first
person with the installation role `admin`, which makes them the [operator](../../docs/glossary.md#people-and-access), and gives a one-use link
that lasts an hour to set a password. The operator registers a client in the
[Central](../platform/central.md): a company with no member and the invitation of its first owner.
The operator is not a member of that company.

### Readable names

The owner chooses the company's nickname once. It may not be a word of the Conexus, the first word
of a Hub screen included (`RESERVED_NICKNAMES` in `packages/contracts/src/identity/address.ts`, held to the
route tree by [`reserved-words.test.tsx`](../../apps/web/src/config/reserved-words.test.tsx)).
`getCompanyByNickname` reads a company by it, and `getProjectByName` reads a
[Project](../../docs/glossary.md#apps) by the name part of its app's label (`addressName`, `null`
with no label). Each answers what the read by id answers, not found included. The rest of the API
takes ids.

### Invitations

A member with the permission invites through the library's `/organization/invite-member`, and the
invited person accepts through `/organization/accept-invitation`. A person with no account has no
session, so the Hub's plugin adds `/invitation/password`, which creates the person with their
password and signs them in, and `/invitation/decline`.

The Central invites a client's owner through the plugin's adapter, as the operator, one open owner
invitation at a time, and it can renew or cancel it. The Hub writes the e-mail and its link
(`/invitations/<id>`).

An invitation to use an app of the company belongs to [Projects](../../docs/glossary.md#apps) and answers at the same addresses.

### Removing a person, changing a role, leaving

Members use the library's endpoints to take a person out and to leave: `remove-member` and `leave`. Around removal and leaving, the Hub's hooks
([`member-hooks.ts`](../../apps/server/src/platform/identity/member-hooks.ts)) release the person's
conversations, cancel the invitations they sent, take them off the lists of the company's apps and
end their sessions there. Both get a line in the administration record (`library-record.ts`).
A member holds one role: the Hub refuses a list.

A role changes through the Hub's own operation, for a member who may change roles and for the
operator, from the role its author saw (412 when it changed since); the library's
`update-member-role` is closed. The operator, who is no member, also takes a person out through the
Hub's routes (`company-routes.ts`). Those commands, in
[`memberships.ts`](../../apps/server/src/platform/identity/memberships.ts), write through the adapter
under a lock on the company's row.

### The last owner

Better Auth's own member endpoints refuse it, in `better-auth@1.7.28`; the Hub only adds hooks
around them:

- removing a member who is an owner, when the person removing is not an owner, is refused; so an
  `admin` cannot remove an owner (`crud-members.mjs:194-198`);
- removing the only owner is refused, with the same lines;
- changing the role of the only owner is refused (`:284-298`), and so is the only owner leaving
  (`:417-425`).

The Hub has two checks of its own: `beforeLeave` refuses the only owner before any access is
released, because leaving runs no organization hook, and `keepOwner` covers the Hub's own commands,
which do not go through the endpoints.

One gap is known: two requests at once can still remove both owners, by removing or leaving,
because the library counts the owners without a lock (better-auth issue 13035). The founder accepted
it on 2026-11-29, to stay native: [security S11](../../docs/guides/security.md). The Hub adds no lock
of its own to those two and does not test that race.

### The screens

[`apps/web/src/features/identity`](../../apps/web/src/features/identity/) has sign-in, password recovery,
invitation, the people and groups screens and the owner's welcome steps. A member takes a person
out and leaves through Better Auth's client; a role change and the Central's removal call the Hub's
routes. Buttons follow fields the Hub sends,
such as a member's `mayRemove` ([permissions](permissions.md)).

## Where it lives

| Part | Where |
| --- | --- |
| Better Auth setup, session, hooks | [`platform/identity`](../../apps/server/src/platform/identity/) (`auth.ts`, `auth-hooks.ts`, `session.ts`) |
| Who may do what | `admission.ts`, `actions.ts`, `roles.ts` in the same folder; saved queries (`readSavedQueries`, `keepSavedQueries`) are every member's, and a query marked shared reaches only the members who read some lake table |
| Browser boundary | [`infra/http/access.ts`](../../apps/server/src/infra/http/access.ts) |
| Tables | [`schema.ts`](../../apps/server/src/platform/identity/schema.ts) |
| Screens | [`apps/web/src/features/identity`](../../apps/web/src/features/identity/) |

## What exists today

Everything above runs. There is no social sign-in, no self sign-up and no screen to change an e-mail
or a password while signed in: a first password is set on the invitation page or by a one-use link, a later
one only by a one-use link.

## How to change it

Start at the library's option or hook, then at `organization.ts`. A new endpoint of the library or
of a plugin is refused by `library-isolation.test.ts` until it is closed or opened on purpose. Where
the Hub works around a library behaviour, the reason is written in
[boundaries](../../docs/reference/boundaries.md).

## Decisions and rules

- Who holds the session: [0013](../../docs/decisions/access/0013-who-holds-the-hub-session.md);
  passwords: [0014](../../docs/decisions/access/0014-better-auth-for-passwords.md).
- Companies, members and invitations on the plugins:
  [0015](../../docs/decisions/access/0015-where-companies-members-invitations-live.md).
- Closed sign-up: [0016](../../docs/decisions/access/0016-closed-sign-up.md); invitation mail:
  [0017](../../docs/decisions/access/0017-invitation-email-cloudflare.md).
- Not-found and the last owner: [security S10 and S11](../../docs/guides/security.md); invitation
  entry and revocation: S12 and S13; sessions: S17 and S18.
