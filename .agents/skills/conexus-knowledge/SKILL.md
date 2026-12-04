---
name: conexus-knowledge
description: "Finds where a subject lives in the Conexus code and how it works today, through the generated index `knowledge/llms.txt` and its pages. Use before a change, a study or a review whenever the question is where something is in `main` or how Conexus already does it, or which rule, decision or guide covers it, even when the task does not say knowledge."
---

# Knowledge

`knowledge/` describes what `main` holds, one page per subject. It describes code, never a rule:
the rules live in the guides and the decisions, and a page links to them by identifier.

## How to use it

1. Read `knowledge/llms.txt`: grouped by module, with each page's title and the sentence of its
   `description`, then the published documents, In the repository, not on the site (read those on
   disk) and Not documented yet. A subject in that last list has no page: read its code.
2. Open the page whose line answers the question. Its `code` field names the folders and files it
   covers, and its `packages` field the workspace packages.
3. Read the code the page names before you trust a sentence of it. Where the page and the code
   disagree, the code wins, and the page is a finding for the pull request that touches it.

## Find a rule, a decision or a guide

From the repository root. Search in English, or in Portuguese for `.agents/references/metodo.md`.

- A rule by identifier: `grep -rn -A8 '\*\*C75\.\*\*' docs/guides .agents/references`.
- A rule by subject: `grep -rn -i 'session' docs/guides .agents/references`, then read only the
  matching item.
- A decision by title: `grep -n -i 'session' knowledge/llms.txt`, which gives title, path and
  status, then read the file's `## Decision` section.
- A guide: the `## Rules` section of `knowledge/llms.txt`.

Cite what you find as `file:line`.

## Guardrails

- A page says only what `main` holds; what is planned stays in the card and the roadmap.
- Never edit `knowledge/llms.txt` by hand; it is generated.
- A page whose `code` your diff touches is updated in this pull request or the next one
  ([delivery L21](../../../docs/guides/delivery.md)).
- No index yet, or no page for the subject: read [the architecture](../../../docs/architecture.md)
  and the code.
