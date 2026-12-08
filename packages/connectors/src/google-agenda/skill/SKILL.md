---
name: conexus-google-agenda
description: Reads the main calendar of a company's Google account through the Agenda Google connector. The connection belongs to one Google account, so the skill teaches the ready read, how it pages, how a repeating or cancelled event arrives and what a refusal means. Use before reading the calendar or writing code that does.
---

# Agenda Google

The connection is one Google account, authorized by the company itself. It reads the events of that account's main calendar and nothing else: no other calendar, no write.

A refusal is the answer, never a thing to get around. If the person asks to create, change or delete an event, say that this connection only reads.

## Rules for every read

- Every read answers `{ linhas, temMais }`: the events as Google sent them, and whether another page follows. When one does, `seguinte` is the cursor: send it back as `pageToken`, with the same `updatedMin`, to read the next page. A list ends on a page with no `seguinte`.
- One page per call. Read the next page only when the person's question needs it.
- An event carries title, place, dates, status and repetition. Guests, organizer, creator and description are never asked of Google: they are not in the answer, so never guess them.
- A refusal comes with what Google answered: its reason and its message. `insufficientPermissions` means the person did not tick the calendar box at the login: they connect again and tick it.

## The ready operations, by subject

Each subject has a part you read on demand (`skill_read`, `references/<subject>.md`) with its operation and its fields.

- `eventos` (Eventos): `eventos`. The events of the main calendar.
