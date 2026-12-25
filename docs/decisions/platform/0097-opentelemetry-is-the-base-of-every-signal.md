# 0097. OpenTelemetry is the base every signal is written against

Status: Accepted

## Context

[0068] left OpenTelemetry for M10. On 2026-12-25 our code dropped a copy round's cause,
and no id tied click, round and task. The study advised M10; the founder chose now, against it:

> "Prefiro agora sabe por que, porque já criamos a base muito bem definida e já conectamos nossas
> partes a isso, lakehouse, aws, infra e muito mais já criamos o padrão correto e deixamos muito bem
> definido, par ao conexus, arquitetura, código, abstração e quando formos implementar as outras
> camdas, mastra, agentica, a gente j´atem o padrão do que ter que implemntar tudo isso e ai sim vir
> com otel por exemplo ao invés de crescer a planejar considerando isso"

## Decision

- Code speaks to the OpenTelemetry API. One file per program builds the SDK; CI refuses it elsewhere.
- The trace id is the request's id: in log lines, the round's row, the error shown and, as
  `TRACEPARENT`, the cloud task.
- No global propagator: an outside id is ignored and ours reaches no third party.
- Only allow-listed attributes and names leave: never a URL, SQL, error text or row.
- Jaeger keeps traces on our server: 14 days, no public port, 384 MB ceiling, free memory checked
  before installing.
- Logs are kept 90 days. A round is kept 1 year, its cause on it.
- Mastra keeps its store [0068] and joins by `OtelBridge` in the first agents card.

## Risks

OpenTelemetry recovers no dropped cause, and the effort could go to plumbing while the screen stays
silent: the cause is the first pull request and does not depend on it. Parts of the standard still
change: one file per program knows them.

## Reopens when

A second server needs a Collector, or a company refuses this record.

## State

Founder, 2026-12-25: "Agora"; on Jaeger: "Sim Só quero entender com o exemplo real o que é ele
mesmo, como que vai funcionar, mas eu autorizo." Supersedes the 21.1 line of [0068].

[0068]: ../agents/0068-mastra-tracing-in-its-own-database.md
