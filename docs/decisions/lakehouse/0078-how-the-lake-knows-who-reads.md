# 0078. How the lake knows who reads

Status: Accepted

## Context

A person reads through a Conexus role, in a Project only what it received. The agent writes free
SQL, so the lake itself must refuse the rest.

## Decision

In layers: the Hub decides, AWS enforces at each query.

- The Hub decides who reads and alone reads Athena; the copy task only writes through it [0076].
  No person gets AWS credentials.
- One reader IAM role per company, entered with two session tags: the company and who reads, today
  a person's role, by its id, which the owner cannot change.
- Lake Formation grants by tag, per table, derived from the Hub's marks and reconciled.
- A session policy cuts a Project further.
- Reads obey only the role: no branch for personal data.
- The platform's pieces are IAM roles of the company stack [0073]; the company's are tags.
- No session outlives the decision: a removed mark holds from the next query.
- Fallback: an IAM role per reader, changing no mark or data.

## Criterion

Proof plan, 2026-11-20: a new role reads with no new IAM role, and each reader is
refused the rest.

## Result

- 16 of 16 cases; a new role read 1.9 s after one grant. `DESCRIBE` goes once on the company's
  database and catalog.
- A Project's session policy, with an IAM role per role: 20 of 20.

**Not proved.** Tags, Project and address lock in one session; column and row filters by tag; many
grants per account. A tag grant spans the account, so tagging is the guard; the Hub keeps
Athena results within a company apart.

## Consequences

A new role needs only AWS grants.

## Reopens when

A proof above fails; the fallback covers it.

## State

Accepted 2026-11-21. Founder, 2026-11-20: F-C "okay" (fallback: an IAM role per role);
2026-11-21: "p1 a"; on API keys, "p2 foi apenas um exemplo que vi da Nekt de permissao, por agora
nem vamos utilizar isso". Amended by [0082](0082-the-lake-holds-tables-and-files.md), [0089](0089-the-hub-decides-each-read.md), and
2026-12-05: "Não quero ter essas lógicas, essas ramificações" (2026-11-15).

[0073]: 0073-platform-by-cdk-one-stack-per-company.md
