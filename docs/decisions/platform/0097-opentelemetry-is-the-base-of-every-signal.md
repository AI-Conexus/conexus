# 0097. OpenTelemetry is the base every signal is written against

Status: Accepted

## Context

[0068] left OpenTelemetry for step 21.1 (M10). On 2026-12-25 a copy round's cause was lost, and no
id tied click, round and task. The founder chose now:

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
- Background work starts outside the request's trace.
- Jaeger keeps traces on our server: 14 days, no public port, 384 MB ceiling, free memory checked
  before installing. The cloud task's spans reach it through the Hub.
- Logs stay pino, kept 90 days. Mastra keeps its store [0068] and joins by `OtelBridge`.
- A round's cause lives on its row for 1 year, not in telemetry.

## Alternatives

A table in our Postgres; a Collector from day one; a vendor; the whole `sdk-node` package.

## Consequences

S41 and S42 change. One more service to watch.

## Reopens when

A second server needs a Collector, the disk is outgrown, or a company refuses this record.

## State

Founder, 2026-12-25: "Agora"; on Jaeger: "Sim ... eu autorizo." Supersedes the 21.1 line of [0068].

[0068]: ../agents/0068-mastra-tracing-in-its-own-database.md
