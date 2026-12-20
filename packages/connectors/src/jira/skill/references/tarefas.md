# Tarefas

`tarefas` lists the issues of every project on the site, oldest created first. It takes `limite` (up to 100 a page), `pagina` (the cursor of the next page) and `desde` (an instant with its offset).

## The search

- The read always sends a bounded search: `updated >= <milliseconds> ORDER BY created ASC`, with 0 when there is no `desde`. Jira refuses a search with no restriction.
- `desde` brings the issues changed at that instant or after it. Jira's search may take seconds, or minutes after a bulk edit, to see a change.
- A page may bring fewer issues than asked when issues carry many fields. The list ends when Jira says it is the last page, never by the count.
- A cursor lasts 7 days. A page cursor belongs to its search: send it with the same `desde`.

## A row

- `id` is the issue's id, `key` the key a person sees (`EX-1`).
- `fields` holds the system fields: `summary`, `project`, `status` (with `statusCategory`, the group: to do, in progress, done), `assignee`, `reporter`, `creator`, `created`, `updated`, and the rest the site has.
- `personalizados` holds the site's custom fields by their id (`customfield_10010`). Read `campos` to learn each id's name and type.
- Every person, in `fields` and in `personalizados`, is their Atlassian account id: a text, or a list of texts for a field of many people. An empty person is `null`.
- Instants come as Jira writes them, `2026-12-01T09:00:00.000+0000`, with the offset and no colon.

## Deleted issues

A deleted issue leaves no mark: it is not in the search any more. The copy learns it only from a whole read.
