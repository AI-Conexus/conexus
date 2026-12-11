---
description: Read each step of a Hub conversation in the Mastra database.
---

# Read a conversation's trace

How to see, in the Mastra database, each step of a Hub conversation: the model calls, the tools, the
account that served it and the provider's error, when there is one. Decision:
[0068](../decisions/agents/0068-mastra-tracing-in-its-own-database.md). Use this when you need to
know what a conversation did.

## Prerequisites

The conversation id: the last part of its address in the Hub, for example `a1b2c3d4-…`.

## Steps

1. In Neon, open the Hub project and, in it, the Mastra database (not the Hub's).
2. In the side menu, click **SQL Editor**.
3. Paste the query below, replace `<conversation-id>` with the id you copied and click **Run**.

```sql
SELECT
  "startedAt",
  "spanType",
  "name",
  "model",
  "metadataRaw"->>'accountKind'                                     AS conta,
  ROUND(EXTRACT(EPOCH FROM ("endedAt" - "startedAt")) * 1000)::int AS ms,
  ("attributes"->'usage'->>'inputTokens')::int                      AS tokens_entrada,
  ("attributes"->'usage'->>'outputTokens')::int                     AS tokens_saida,
  "error"->'details'->>'statusCode'                                 AS erro_status,
  "error"->'details'->'responseBody'->'error'->>'message'           AS erro_motivo,
  left("inputPreview", 200)                                         AS entrada,
  left("outputPreview", 200)                                        AS saida
FROM mastra.mastra_span_events
WHERE "traceId" IN (
    SELECT "traceId" FROM mastra.mastra_span_events WHERE "threadId" = '<conversation-id>'
  )
  AND NOT "isPending"
ORDER BY "startedAt"
```

## Read the result

Each row is one step, in order. `model_step` is a model call, with its tokens; `tool_call` is a tool;
`conta` appears on the `conexus-account-pick` row and says which account served it (`api_key` or the
subscription). When the provider refused, `erro_status` carries the number, for example `400`, and
`erro_motivo` the text it sent.

To see everything a row keeps (the whole request, the response, the error body), replace the column
list with `*` and click the cell.

## The conversations of a company

The Hub address starts with the company's nickname, not its id. The id is the last part of the
company's page in the Central, `/operations/clients/<id>`.

```sql
SELECT "threadId", min("startedAt") AS inicio, count(*) AS passos,
       count(*) FILTER (WHERE "error" IS NOT NULL) AS com_erro
FROM mastra.mastra_span_events
WHERE "resourceId" LIKE '%company:<company-id>:%' AND NOT "isPending"
GROUP BY "threadId"
ORDER BY inicio DESC
LIMIT 50
```

## Notes

- The trace keeps what the person wrote and what the model read from the connections. Do not copy
  those values out of the database.
- Mastra deletes traces older than 14 days, every day at 03:30.
- A turn in progress shows the rows already finished; the others arrive within 5 seconds after each
  step.
