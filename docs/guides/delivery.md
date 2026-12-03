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

- **L21.** The repository **must** keep only what changes what the next agent does: the use line in
  the card's approval record (L6), a proof's criterion and result in its decision record, a learned rule in its
  guide, the study's reference table in the card; and, in `knowledge/`, one page per subject that describes what `main` holds, written in the pull request that brings the code it names or the next one, never for code that is not in `main`. Study reports and proofs stay in `conexus-estudos`, in the card's folder `cards/<n>-<name>/` (or `assuntos/<subject>/`), one note `<date>-<name>.md` with its YAML header; what
  only proves a stage was done stays in the pull request. The site publishes only what `PUBLISHED` in `site/docusaurus.config.mjs` names; the rest of `docs/` is for agents and the team, read on GitHub. [check-docs]
- **L23.** What a person uses or decides **should** be in Portuguese: README, roadmap, cards,
  founder's page, operational how-tos and all visible text, accessible names and placeholders,
  with Brazilian presentation of dates/numbers. AGENTS.md, guides, architecture, decisions, skills,
  `knowledge/` and other how-tos stay in English. [review]
- **L24.** A file in `docs/` **must** have a line in `docs/index.md` and stay
  under its ceiling below, when it has one; links **must** resolve; rule identifiers **must** be
  unique and every cited one exist; a rule **must** live in one file; retired process names **must
  not** appear. They are: wave, N0 to N5, receipts, Factory as the old review robot, Codex review,
  `conexus-spec`, `conexus-prove`, `conexus-development`, dossier; they appear nowhere else. A card's
  words outside the founder's page, divided by its units, stay under 2,500; L21 guards the page. A page in `knowledge/` **must** carry `title`, `description`, `packages` and
  `code`, each path existing; `knowledge/llms.txt` is generated. A decision record **must** carry on its third line `Status:` and whether the decision stands, with or without a recorded founder word: `Accepted`, `Proposed`, `Superseded by [NNNN]`, or `Accepted (<scope>); Proposed (<scope>)`; the line is not counted in its ceiling. [check-docs, review]

| File | Ceiling, in words |
| --- | ---: |
| `AGENTS.md` | 400 |
| `VISION.md` | 1,600 |
| `docs/index.md` | 500 |
| `docs/roadmap.md` | 1,600 |
| `docs/architecture.md` | 2,500 |
| `docs/guides/code.md` | 3,500 |
| `docs/guides/security.md` | 3,000 |
| `docs/guides/data.md`, `design.md` | 2,500 |
| `docs/guides/testing.md`, `web.md` | 2,000 |
| `docs/guides/delivery.md` | 590 |
| `.agents/references/delivery.md` | 1,710 |
| `.agents/references/metodo.md` | none (L21) |
| `docs/decisions/*.md` | 350 |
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
