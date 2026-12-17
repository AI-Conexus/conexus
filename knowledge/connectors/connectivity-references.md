---
title: Connectivity references
description: What Nekt, Airbyte, Databricks and the other products say about reaching a private database, with each source, the date read, what was tested here and what the limits are.
packages:
  - "@conexus/server"
code:
  - infra/aws/lib/copy.ts
---

# Connectivity references

The evidence behind [how a copy reaches a source](connectivity.md). Every row says **read** (a
vendor's public page, read on the date shown, through a model digest of the page, so quotes are
short and should be rechecked before reuse) or **tested** (run by Conexus). Only the Cloudflare
Tunnel and the SSH tunnel were tested, on 2026-12-16, with invented data on one machine; no vendor
product was run. This page records a study for
[#2277](https://github.com/AI-Conexus/conexus/issues/2277) (milestone M2) and builds nothing.

## How it works

The three products the founder asked to compare, read 2026-12-17.

| Product | What its docs say | Source | Limits stated or found |
| --- | --- | --- | --- |
| **Nekt** | An internet-reachable database: add Nekt's public IP to the firewall. Otherwise, VPC peering between the database's VPC and Nekt's, with route tables updated. Non-AWS databases: "go straight to our support channel" | [pre-work page](https://docs.nekt.com/sources/pre-work-db-connection), read | Assumes an AWS-hosted database. The current page does not mention an SSH tunnel (a 2026-12-07 note said it did). The number of fixed IPs is on another page, not read |
| **Airbyte** | SSH tunnel through a bastion "you expose to the Airbyte IPs" (host, port 22 by default, OS user, key or password), "the only way for Airbyte Cloud to reach a database that is not exposed to the internet" in that page. Private Links (AWS endpoint service behind a load balancer) as a paid add-on. IP allow-list with published addresses | [Postgres source](https://docs.airbyte.com/integrations/sources/postgres), [Private Links](https://docs.airbyte.com/platform/operating-airbyte/privatelink), [IP allow-list](https://docs.airbyte.com/platform/operating-airbyte/ip-allowlist), read | Private Links: Pro plan or above, through sales, AWS only, AWS-hosted sources behind a network load balancer. The allow-list is not on Core. The SSH tunnel asks the company to open a port to Airbyte's addresses. Code at `airbyte@82db089b` accepts any server host key (`TunnelSession.kt`, read) |
| **Airbyte Enterprise Flex** | The control plane is Airbyte's; data planes run in the company's infrastructure and "send outbound HTTPS requests to the control plane" | [Enterprise Flex](https://docs.airbyte.com/platform/enterprise-flex), read | One region per workspace; through sales |
| **Databricks Lakeflow Connect** | "Any network path that allows the gateway to reach the database is supported" (VPN, Direct Connect, peering, public). The ingestion gateway runs on classic compute in the customer's VPC; the pipeline runs serverless. For serverless compute reaching on-premises: a Private Link service, or an on-premises host that opens an outbound SSH reverse tunnel | [CDC overview](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/cdc-overview), [PostgreSQL](https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/postgresql-pipeline), [on-premises](https://docs.databricks.com/aws/en/security/network/onprem/), read | The PostgreSQL connector is Public Preview, by enrollment. Whether the overview names Private Link is unverified (two digests disagreed). The serverless private-endpoint pages were not read |

What they have in common: direct and SSH for everyone, private network links and a data plane in
the customer's network on the higher plans. No product page read hides a path behind a single
mechanism; none was run by Conexus.

## Other references

| Reference | What it shows | Source and date | Tested or read |
| --- | --- | --- | --- |
| Cloudflare Tunnel | A machine inside dials out on port 7844; the copy reads through `cloudflared access tcp` with a service token; no inbound port. Refusals 401, 403 and 530 are visible only to an HTTPS request | Lab, 2026-12-16; [firewall page](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-with-firewall/), read 2026-12-16 | Tested: 25,000 rows read, 1 of 5 long sessions dropped at 10.8 minutes, about 3.5 MB/s bound by the test machine's upload |
| Cloudflare limits | 50 service tokens per account; run two replicas per tunnel; WebSockets end when servers restart | [account limits](https://developers.cloudflare.com/cloudflare-one/account-limits/), [WebSockets](https://developers.cloudflare.com/network/websockets/), [Tunnels for Platforms](https://developers.cloudflare.com/tunnel/features/tunnels-for-platforms/), read 2026-12-16 and 17 | Read |
| SSH tunnel | A Node-made Ed25519 key is accepted by OpenSSH; a bastion forward reached a database that listened only locally; a changed host key and an unauthorized key were refused | Lab, 2026-12-16 | Tested |
| Fivetran | SSH with a key it generates; Proxy Agent with an outbound-only connection; Hybrid Deployment keeps data in the customer's network | [connection options](https://fivetran.com/docs/connectors/databases/connection-options), [hybrid deployment](https://fivetran.com/docs/deployment-models/hybrid-deployment), read 2026-12-16 | Read, the last in part |
| Estuary | Starts its own SSH tunnel binary as a child process before connecting (`estuary-connectors@65b32e2b`, `network_tunnel.go`) | Code, read | Read |
| AWS | A NAT gateway, site-to-site VPN, PrivateLink and VPC Lattice, Systems Manager hybrid nodes and ECS Anywhere, with their prices and limits | [VPN limits](https://docs.aws.amazon.com/vpn/latest/s2svpn/vpn-limits.html), [PrivateLink and Lattice](https://docs.aws.amazon.com/vpc-lattice/latest/ug/resource-gateway.html), [ECS Anywhere](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-anywhere.html), read 2026-12-17 | Read |

## Where it lives

The code the references are measured against is `infra/aws/lib/copy.ts` (`copyNetwork`). The
study reports stay in the notes repository, as [delivery L21](../../docs/guides/delivery.md)
asks; this page keeps what a reader needs to judge the classes.

## What exists today

None of these paths is in `main`. The tests above are of a lab, not of the product.

## How to change it

Add a row when a card reads or tests a new reference, with the URL, the date and whether it was
read or tested. Recheck a quote before it leaves this page.

## Decisions and rules

[0092](../../docs/decisions/connectors/0092-connectors-do-not-know-how-they-are-reached.md) holds
the guideline and the scope these references support.
