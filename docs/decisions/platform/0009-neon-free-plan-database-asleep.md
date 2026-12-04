# 0009. Neon holds the Hub's databases asleep when idle

Status: Accepted

## Context

The founder found the paid price high and wants the system working before companies are asked to join. The price he was given assumed the old Hub, which kept its database awake: implemented so, not purpose.

## Decision

An organization of Conexus's own on Neon; the Hub's is on the paid Launch plan since 2026-11-12 ([0068](../agents/0068-mastra-tracing-in-its-own-database.md)). With nobody using it, the Hub leaves its databases asleep. Basis: the founder's answer, after explanation.

## Criterion

Declared for step 2, not run: the Hub live, nobody signed in, no run for ten minutes; both databases show as asleep; the next request answers, with the wake time measured.

## Result

Run 2026-10-14 on the live Hub, pass. After 13 minutes without a request the Neon endpoint was `idle` (from 19:18Z UTC); the next `/api/status` answered in 1.0 s, against 0.17 s warm. Neon logged unexplained activity at 19:13Z.

## Consequences

Every job is shaped to let the database sleep.

## Reopens when

A cause that keeps the database awake cannot leave; the founder then chooses what to pay.

## State

Brought. Founder, 2026-10-13: "2. B ... Neon pago apenas quando tiver as empresa elas nem sabem que vou epdir, então sistema tem que estar funcional primeiro". Accepted 2026-10-14, when the founder used step 2: "Deu certo". The first decision was the free plan until the first company. On Mastra's scheduler keeping the database awake ([data D27](../../guides/data.md)), founder, 2026-11-01: "3. Okay, mas vou depois por agora no gratuito". Paid since 2026-11-12 (0068).
