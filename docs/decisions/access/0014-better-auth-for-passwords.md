# 0014. Better Auth for password, reset and attempt limit

Status: Accepted

## Context

Password handling is solved code. [0013](0013-who-holds-the-hub-session.md) says who holds the session.

## Decision

Better Auth handles password, password reset and the sign-in attempt limit. Basis: The founder's answer, after explanation.

## Criterion

None written before. Brought from earlier work.

## Result

Not run.

## Consequences

The session is Better Auth's too ([0013](0013-who-holds-the-hub-session.md)), so no library route needs a path around it.

## Reopens when

One of the 17 login tests fails because of the library.

## State

Brought. Founder, 2026-10-13: "4. A".
