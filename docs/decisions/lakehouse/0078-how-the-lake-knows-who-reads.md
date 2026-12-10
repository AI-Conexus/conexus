# 0078. How the lake knows who reads

Status: Accepted

## Context

A person reads through a Conexus role, in a Project only what it received. The agent writes free
SQL, so the lake must refuse the rest.

## Decision

Layers: the Hub decides, AWS enforces each query.

- The Hub decides who reads and alone reads Athena; the copy task only writes through it [0076].
  No person has AWS credentials.
- One reader IAM role per company, entered with session tags: the company, the person by id, and
  one tag per team (48 at most) or one for managers.
- Lake Formation grants by tag, one per mark, reconciled from the marks; a swap erases them;
  the task grants them again. The lake's granter `conexus-<lake>-concede` holds grant option; the
  Hub only enters it.
- A session policy cuts a Project further.
- Reads obey only the role, no branch for personal data. A removed mark holds at the next query.
- Platform pieces are IAM roles [0073]; the company's are tags.
- Fallback: a role per reader.

## Criterion

Proof plan, 2026-11-20: a new role reads with no new IAM role, each reader refused the rest.

## Result

- 16 of 16 cases; a new role read 1.9 s after one grant.
- A Project's session policy, with an IAM role per role: 20 of 20.
- Card #1647, 53 marks: reconcile 17.6 s; a removed mark refused 12.2 s later.

**Not proved.** Project and address lock in one session; column and row filters by tag; 2,000
grants (382 s by hand). A tag grant spans the account: tagging is the guard.

## Consequences

A new role needs only AWS grants.

## Reopens when

A proof above fails; the fallback covers it.

## State

Accepted 2026-11-21. Founder, 2026-11-20: F-C "okay" (fallback: an IAM role per role);
2026-11-21: "p1 a"; on API keys, "p2 foi apenas um exemplo que vi da Nekt de permissao, por agora
nem vamos utilizar isso". Amended by [0082](0082-the-lake-holds-tables-and-files.md), and
2026-12-05: "Não quero ter essas lógicas, essas ramificações" (2026-11-15). Card #1647,
2026-12-09: "D: a; P: aprovo".

[0073]: 0073-platform-by-cdk-one-stack-per-company.md
