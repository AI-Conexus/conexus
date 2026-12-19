---
name: conexus-gmail
description: Reads the mailbox of a company's Google account through the Gmail connector. The connection belongs to one Google account and can only read, so the skill teaches the ready reads, how the list pages, what a message row carries and what a refusal means. Use before reading mail or writing code that does.
---

# Gmail

The connection is one Google account, authorized by the company itself with the permission to read mail and nothing more: no send, no delete, no change of a label.

A refusal is the answer, never a thing to get around. If the person asks to send, reply, label or delete, say that this connection only reads.

## Rules for every read

- Every read answers `{ linhas, temMais }`. When `seguinte` is present, send it back as `pageToken`, with the same `desde` and `ate`, to read the next page. A list ends on a page with no `seguinte`.
- One page per call. Read the next page only when the person's question needs it.
- A mail is personal data: read only what the question needs, and never copy a subject, an address or a text into a log or a summary that leaves the conversation.
- A refusal comes with what Google answered: its reason and its message. `insufficientPermissions` means the person did not tick the mail box at the login: they connect again and tick it.

## The ready operations, by subject

Each subject has a part you read on demand (`skill_read`, `references/<subject>.md`) with its operations and their fields.

- `mensagens` (Mensagens): `mensagens`, `mensagem`. The ids of the mailbox, and one message read by id.
- `rotulos` (Rótulos): `rotulos`. The labels of the mailbox.
