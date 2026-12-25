---
name: conexus-jira
description: Reads one Jira site of a company through the Jira connector. The connection belongs to one Atlassian account that opens one site, and it only reads, so the skill teaches the ready reads, how they page, how a person and a custom field arrive and what a refusal means. Use before reading Jira or writing code that does.
---

# Jira

The connection is one Atlassian account, authorized by the company itself, that opens exactly one Jira site. It reads that site's issues, projects and fields, and nothing else: no write, no comment, no other site.

A refusal is the answer, never a thing to get around. If the person asks to create, change, assign or comment on an issue, say that this connection only reads.

## Rules for every read

- Every read answers `{ linhas, temMais }`. When `seguinte` is present, send it back as `pagina`, with the same `desde`, to read the next issues. Projects page by position: send `inicio` as the number of projects already read. Fields come in one answer.
- One page per call. Read the next page only when the person's question needs it.
- A person never arrives with a name or an e-mail: each person in an issue is their Atlassian account id. Never guess who an id is.
- The connection sees only what its account sees: a project the account cannot browse is not in any answer.
- A refusal comes with what Jira answered: its messages. A 400 on the issues read is a refused search, never zero issues.

## The ready operations, by subject

Each subject has a part you read on demand (`skill_read`, `references/<subject>.md`) with its operation and its fields.

- `tarefas` (Tarefas): `tarefas`. The issues of every project, oldest first.
- `projetos` (Projetos): `projetos`. The projects the account sees.
- `campos` (Campos): `campos`. The site's fields, which name the keys of the custom fields.
