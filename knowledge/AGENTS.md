# Knowledge

How the Conexus code works today, one page per subject, for agents and people who change it
([delivery L21](../docs/guides/delivery.md)). A page describes what `main` holds and never states a
rule: the rules live in [the guides](../docs/guides/) and [the decisions](../docs/decisions/), and a
page links to them by identifier.

The `AGENTS.md` of each `apps/*` and `packages/*` folder says what the folder owns, how to test it
and what never to do there; a page here says how its code works.

Each page carries four fields in its front matter, as
[delivery L24](../docs/guides/delivery.md) requires:

```markdown
---
title: Connectors
description: The connector kit and the Hub executor that runs live reads and writes.
packages:
  - "@conexus/server"
code:
  - apps/server/src/modules/connectors/
---
```

- `description` is the sentence of the page's line in the generated index, `knowledge/llms.txt`.
- `packages` names workspace packages; `code` names folders or files from the repository root,
  each existing.
- The body has the sections "How it works", "Where it lives", "What exists today", "How to change
  it" and "Decisions and rules", and stays under 1,500 words.

The pull request that brings or moves the code a page names updates the page, or the next one does.
To find where a subject lives, grep `knowledge/llms.txt`, open the page and read the code it names
before you trust a sentence; where they disagree the code wins and the page is a finding. Never edit
`knowledge/llms.txt` by hand. A rule is found by its identifier: `grep -rn -A8 '\*\*C75\.\*\*' docs/guides
.agents/references`.
