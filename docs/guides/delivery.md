---
description: What the repository keeps and how it is written.
---

# Delivery guide

What the repository keeps and how it is written. How a step moves is in
[the delivery rules](../../.agents/references/delivery.md).

In every guide, each rule uses [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119): **must** and
**must not** state a requirement; **should** and **should not** need a stated reason to break;
**may** is free choice. Brackets name the enforcing machine, "rule to write" for a promised check,
or "review": a Biome or GritQL mark names the exact rule that refuses the case, and a rule no tool
refuses in full also carries "review". Guidance does not authorize violating an approved contract,
product decision, security boundary or operational prohibition.

## 6. What the repository keeps

- **L21.** The repository **must** keep only what changes what the next agent does: the proof's line in
  the card's approval record (L6), a proof's criterion and result in its decision record, a learned rule in its
  guide, the study's reference table in the card; and, in `knowledge/`, one page per subject that describes what `main` holds, written in the pull request that brings the code it names or the next one, never for code that is not in `main`. Study reports and proofs stay in `conexus-notes`, in `cards/<n>-<name>/` or `assuntos/<subject>/`, as `<date>-<name>.md` notes; what
  only proves a stage was done stays in the pull request. The site publishes only what `site/published.json` names; the rest of `docs/` is for agents and the team, read on GitHub. [check-docs]
- **L23.** The Hub's visible text, accessible names and placeholders **must** come from the i18n
  catalogs (web W37); the README, roadmap, cards and founder's page **should** be in Portuguese. All else,
  site documentation with `VISION.md` and `docs/product/` included, **must** be in English;
  Portuguese comes later through the site's i18n. [review]
- **L24.** A file in `docs/`, or one the site publishes, **must** carry a one-line `description` in its front matter, except a
  decision record, whose `Status:` line serves; `knowledge/llms.txt` is generated and is the only
  map. A file **must** stay under its ceiling below, which counts no front matter outside
  `knowledge/`; links **must** resolve; rule identifiers **must** be unique and cited ones exist; a
  rule **must** live in one file; retired process names **must not** appear: wave, N0 to N5,
  receipts, Factory as the old review robot, Codex review, `conexus-spec`, `conexus-prove`,
  `conexus-development`, dossier. A page in `knowledge/` **must** carry `title`, `description`,
  `packages` and `code`, each path existing. A decision record's third line **must** be `Status:`
  and whether it stands, with or without a recorded founder word: `Accepted`, `Proposed`,
  `Superseded by [NNNN]`, or `Accepted (<scope>); Proposed (<scope>)`; its ceiling skips that
  line. [check-docs, review]

| File | Ceiling, in words |
| --- | ---: |
| `AGENTS.md` | 400 |
| `VISION.md` | 1,625 |
| `docs/roadmap.md` | 1,600 |
| `docs/architecture.md` | 2,500 |
| `docs/guides/code.md` | 3,500 |
| `docs/guides/security.md` | 3,000 |
| `docs/guides/data.md`, `design.md` | 2,500 |
| `docs/guides/testing.md`, `web.md` | 2,000 |
| `docs/guides/docs.md` | 1,500 |
| `docs/guides/delivery.md` | 590 |
| `.agents/references/delivery.md` | 1,710 |
| `.agents/references/metodo.md` | none (L21) |
| `docs/decisions/<module>/*.md` | 350 |
| A card, in its GitHub body | 2,500 per unit (review), none (L21) on the founder's page |
| `docs/how-to/*.md` | 800 |
| `docs/reference/*.md` | none: one short entry per piece or mechanism |
| `.agents/skills/*/SKILL.md`, body | 1,000 |
| `.agents/skills/*/references/*.md` | 1,500 |
| `knowledge/**/*.md` | 1,500 |

## 8. Git

- **L26.** Work and commits belonging to others **should** be preserved; this never permits
  reset, clean, stash, force-push or discarding another's work.
  [review]
