# 0013. Who holds the Hub's session

Status: Accepted

## Context

The founder requires three guarantees of the Hub's session: no stored row works alone to sign in; the cookie is valid for one exact host; there is an idle and a total deadline. On 2026-10-13 he asked why Conexus keeps a session Better Auth already manages.

## Decision

Better Auth holds the session; Conexus adds what the Result found missing. The three guarantees stay requirements. App sessions, the handoff to an app and the Preview session are Conexus's own. Basis: Purpose: the three guarantees.

## Criterion

The step 3 study starts from Better Auth's native session at the installed version. The 17 login tests, LT1 to LT17, declared before any login code runs, run against it and decide; they are the acceptance of step 3. Conexus code enters only where a test shows a guarantee missing.

## Result

Local run, 2026-10-14, by the step 3 study, against a gate written before it: better-auth 1.7.8
with its Drizzle adapter on PostgreSQL 18, one machine, no browser, no Tunnel. Passed with the
native session: the `__Host-` cookie by configuration (LT3, LT7 on the Hub host), a deleted row
refused on the next call (LT14), no stored row opens a session without the secret (LT15), no
undeclared library path (LT17), every sign-up path closed. Missing natively, so Conexus code: a
total deadline, and a sign-out that fails when the row cannot be deleted. Not run: LT16, through the
Tunnel, after publish (see Notes). The other tests belong to steps 4, 8 and 18.

## Notes

LT16, 2026-10-15, through the Tunnel: on v0.3.0 one address got ten 401s, then 429; another got
401. On v0.3.1 the founder read `__Host-conexus_session`: "HttpOnly ✓, SameSite Lax".

## Consequences

Code of Conexus's own exists only for a guarantee shown missing. Changing the holder later signs everyone in again once.

## Reopens when

A login test fails because of the chosen session.

## State

Reopened 2026-10-13: "5 A" (before: "3. A"). Closed by step 3, approved and used ([approval](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/e03-entrar.md)).
