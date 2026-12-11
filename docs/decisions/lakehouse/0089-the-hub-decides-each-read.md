# 0089. The Hub decides each read; Lake Formation holds only the layers

Status: Accepted

## Context

A Lake Formation grant per mark per table cost each read about 70 ms per grant (7.5 s at 80), made a
removed mark wait for a reconcile, and could not list a table past about 400 marks.

## Decision

- As in Databricks and Nekt, the lake nests layer (`bronze`, `silver`, `gold`), folder (a
  prefix of the table's name, `<folder>__<table>`, up to two levels), table. A mark on one covers
  all in it, now and later. Marks go to the company, a team or a person, only add, and
  only read.
- Lake Formation grants each company's reader role `SELECT, DESCRIBE` on its layers, in the lake's
  recipe. Nothing in AWS mirrors a mark.
- At each read the Hub enters that role with a session policy of the asker's marks, one ARN pattern
  per container. Owners and administrators enter without one.
- Marks too many for one policy narrow it to what the read names; a query still too large is
  refused.
- A removed mark holds from the next read: the session is keyed by its policy.
- A table outside the marks returns nothing of itself; its answer may differ from an absent one's.

Replaces in [0078] the grants by tag derived from the marks and reconciled, and the tags beyond the
company and the person; in [0073], the grants per reader.

## Criterion

One folder granted reads its tables only; a removed mark is refused next read.

## Result

2026-12-10, a throwaway lake: 17 of 17 cases over layer, folder, subfolder, table and narrowed
policy.

**Not proved.** The same through the Hub's route on AWS (#2015); the refusal of `raw`.

## Consequences

A mark is no AWS write.

## Reopens when

A reader needs a column or row cut.

## State

Accepted 2026-12-10. Founder: "Pode seguir a parte sem tela"; "Não tem
problema ele ter mensagens diferentes pra tabela que existe e que não existe".

[0073]: 0073-platform-by-cdk-one-stack-per-company.md
[0078]: 0078-how-the-lake-knows-who-reads.md
