---
description: Add a database system and give a company the steps to link its database.
---

# A source read through its database

Use this family when a system is read by its database, not by an API. Decisions:
[0093](../decisions/connectors/0093-a-database-is-a-source-of-its-own.md) and
[0092](../decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md).

## A second database

1. Add the dialect to `DATABASE_DIALECTS` in `packages/connector-sdk/src/database.ts`.
2. Add its driver to `apps/extraction/pyproject.toml`.
3. Declare it with `defineDatabaseSource` in `packages/connectors/src/<id>/` and add it to
   `DATABASES` in `packages/connectors/src/index.ts`. Every text is in `pt-BR` and `en`.
4. Run the tap's tests (`apps/extraction/tests/test_database.py`) against the new database.
5. Through the internet, open its port in the copy network (`copyNetwork` in
   `infra/aws/lib/copy.ts`) and in the Hub's port check
   (`apps/server/src/modules/connectors/database-address.ts`). Through the bridge, no port opens.

Ask the company for a read-only user. Through the internet, also TLS and a public IPv4 address.

## How the copy reaches the database

- **Through the internet:** the Hub refuses an address that is not public IPv4 when linking.
- **Through the Cloudflare bridge:** the Hub makes a service token, a tunnel whose one rule is
  `tcp://<host>:<port>`, a `CNAME` `ponte-<connection id>`, an Access policy and an application
  (`apps/server/src/infra/cloudflare/cloudflare-bridges.ts`). It keeps their ids in
  `connectors.database_reach` (`apps/server/src/modules/connectors/database-connectivity.ts`) and the service
  token sealed with the login. The task runs `cloudflared access tcp`
  (`apps/extraction/src/conexus_extraction/copy/reach.py`).
- A bridge that is off or a connection that drops is retried; a first load is not.
- Deleting the connection or the company removes the bridge. A record naming a resource that is not
  that bridge's deletes nothing.

## What the company's IT does

1. Use a machine only for the bridge, isolated, or limit its outgoing traffic by firewall to the
   database and Cloudflare. Besides DNS it reaches nothing else on the company's network. Required.
2. Let it reach the internet on port 7844 (UDP or TCP). No incoming port.
3. Run the command the Hub shows as a service.
4. Create a read-only user that accepts connections from that machine.
