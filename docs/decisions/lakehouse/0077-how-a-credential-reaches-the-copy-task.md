# 0077. How a credential reaches the copy task

Status: Accepted (shareable and exclusive renewal architecture); implementation wire contract pending

## Context

The copy task [0076] uses the company's system for hours; the Hub keeps the sealed credential. A provider's renewal may invalidate a token that another task is still using. The connector kit declares the credential class per connector; the runtime must not infer it.

## Decision

- The Hub writes one encrypted SSM SecureString parameter per run. ECS receives the parameter name, not the secret value. The company's writer (or treatment) role is passed as the task role on each `RunTask` and can read only that company's run-parameter prefix. The task-definition execution role remains separate and is used for image pull and log delivery. The Hub's seal remains the source of truth.
- Renewal ownership follows the credential class declared by the kit:
  - **SHAREABLE:** a second login leaves the first session alive. For a client-credentials login, the task receives the declared fields and the native SDK session renews inside the run. For an OAuth2 login, the existing flow remains Hub-managed at round start and the task receives only the access token (founder, 2026-12-07: "A: só a chave de 1 hora"). This ADR does not add mid-run OAuth renewal for SHAREABLE connectors.
  - **EXCLUSIVE:** only the Hub renews. The task receives the current access token and expiry plus a run-scoped sealed capability to ask the Hub for a replacement. Refresh tokens and provider app secrets never leave the Hub.
- The exclusive path uses the existing Connector SDK `TokenSource/sessionOf` abstraction in the tap and the Hub's existing `renewedKey/turned` plus exclusive lease/revision mechanism. It must not introduce a second token manager, lease, or broker.
- The run-scoped capability is bound to the run, company, connection, connector, and connection-link generation (`linkedAt`). The Hub checks that the run is still open and that the connection generation still matches before returning an access token. Run closure and reconnect revoke it. The current runtime does not establish a universal hard deadline for every copy run, so no independent absolute TTL is invented; if a hard run deadline is introduced or confirmed, the capability may be bounded by it.
- The task does not log out the provider token on close or replacement. Token/session lifecycle and provider logout remain owned by the Hub.
- A short-round or per-table split is not a substitute for renewal: an individual table/page sequence can still outlive a token, and splitting can change cursor/checkpoint semantics.
- A credential is EXCLUSIVE until evidence measures it SHAREABLE. This is a conservative runtime classification, not a claim that every provider has been proven to invalidate its previous token.

## Criterion

- A SHAREABLE client-credentials credential renews inside the task. SHAREABLE OAuth2 retains the existing Hub-at-round-start behavior.
- An EXCLUSIVE OAuth2 credential renews only through the Hub during the run; the task never receives a refresh token or provider app secret.
- The task's native `TokenSource/sessionOf` session renews before expiry (its existing 60-second margin), shares one local opening among concurrent callers, retries once after a provider TOKEN_EXPIRED answer, and returns NEEDS_REAUTH after a second rejection. No SDK API addition is required: the Hub's existing `renewedKey` returns an expiry-bearing `Grant` and uses the existing lease/revision mechanism.
- Concurrent remote renewal requests use the Hub's existing exclusive lease/revision, so one provider refresh is persisted per revision.
- A retry after a lost HTTP response sends the same expectedRevision; if the Hub revision advanced, it returns the already-persisted current access token rather than refreshing again.
- A closed run, different company/connection/connector, or changed link generation is refused. An absolute capability expiry is required only if the run contract defines a hard deadline.
- Capability, access token, refresh token, and provider app secret never appear in logs, task description, environment values, process arguments, result objects, or database requests.

## Result

Case, the Sankhya, SHAREABLE:

- its token ends at 300 s even in use, and two sessions of one user coexist (founder's Sankhya);
- the kit's adapter renewed 4 times inside one copy of the Sankhya double;
- the encrypted parameter does not show in the task's description; an environment variable does.

Case, Agenda Google, SHAREABLE: two renewals ended no earlier access key (#1852, 2026-12-07).

## Not proved / implementation work remaining

The task receives the expiry-bearing Grant from the Hub response and passes it to the existing `TokenSource/sessionOf`; the Hub does not need to expose a new `Session.grant()` API. The task calls the endpoint only when the local session opens its TokenSource (expiry margin or provider TOKEN_EXPIRED), so `renewedKey` is intentionally forced on equal revision. `expectedRevision` makes a retry after a lost response idempotent.

- The Mercado Livre connector definition documents a 6-hour access key and a 6-month, single-use refresh key for which only the latest one counts. Do not overstate this as proof that the previous access key is immediately revoked. HubSpot is also declared EXCLUSIVE, conservatively until measured; its connector double and acceptance scenario remain separate. Keep the connector's declared class until provider evidence supports changing it.
- The exact Hub HTTP operation, request/response schema, capability encoding and purpose, any TTL/clock-skew policy if a hard run deadline is defined, retry/error mapping, rate limits, and run-close race still require a detailed contract and independent review.
- The candidate operation is `POST /api/companies/{companyId}/connections/{connectionId}/lake-copy/runs/{runId}/token`, with `session=none`, `clientAddress=true`, body `{ capability, expectedRevision }`, and response `{ accessToken, expiresAt, revision }`. If the current revision is greater than the task's expected revision and the current Grant is outside the 60-second margin, return it without refreshing; if equal, or if the current Grant is already inside the margin, call `renewedKey` once through the existing lease; if lower, refuse. The public Hub listener's existing write guard requires `Origin` to equal `PublicOrigin`; the server-to-server task request must satisfy that boundary. Origin is not authentication: the sealed capability is. The path/schema and route limits remain subject to LLD review.
- The task must keep the capability in a dedicated 0600 file and pass only its path to the tap. The tap must not receive the capability or access token as environment values. The task's token-source state also carries the initial `revision`; each successful response replaces it. Confirm the Meltano/tap mapping against security S31 in the implementation review. The capability AAD uses a dedicated purpose and binds runId, companyId, connectionId, connectorId, and linkedAt; do not bind connection.revision because token refresh increments it.
- The first #1672 use case names Mercado Livre, while subcard #1348 currently describes a HubSpot token as its motivating example. Do not infer that the providers share a credential class; the issue/spec must name the connector and fixture for each acceptance scenario.
- The SQL source changes in #2277 U4 and the exclusive OAuth `tokenSource` must be coordinated in one CopyTaskSpec V2 rollout. The strict task schema rejects unknown fields; never emit V2 fields to an older image.

## Reopens when

A credential measured SHAREABLE kills a session after all, a round's reading outlasts its access key (about one hour), the parameter store's write quota blocks a start, or provider evidence changes a connector's declared class.

## State

Founder, 2026-11-20: "se realmente for o padrão das referências, vamos fazer sim".

Founder, 2026-12-17: approved the Hub-backed, run-scoped capability direction for EXCLUSIVE credentials, with native `TokenSource/sessionOf` in the task and the existing Hub renewal mechanism. This accepts the architecture direction, not the unfinished wire contract or implementation. The exact contract must be reviewed and the CopyTaskSpec V2 rollout coordinated before implementation is dispatched.

[0076]: 0076-a-copy-runs-as-a-fargate-task-ending-by-a-queue.md
