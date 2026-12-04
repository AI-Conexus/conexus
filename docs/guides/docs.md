---
description: The rules for the type, place, shape and language of a documentation page.
---

# Documentation guide

How a Conexus documentation page is written. This guide adopts
[Diátaxis](https://diataxis.fr/) for the type of a page and the
[Google developer documentation style guide](https://developers.google.com/style/highlights) for
its prose. Where this guide is silent, the Google guide applies. Rules read as the opening of the
[delivery guide](delivery.md) says. Delivery [L24](delivery.md) owns the ceilings, and
[L21](delivery.md) owns what the repository keeps.

The rules apply to a new page, and to an existing page in the pull request that touches it.

## 1. The types

| Type | The reader asks | Folder |
| --- | --- | --- |
| Tutorial | "Can you teach me by doing?" | docs/tutorials/ |
| How-to | "How do I get this task done?" | [docs/how-to/](../how-to/) |
| Reference | "What exactly is it?" | [docs/reference/](../reference/), [docs/guides/](.), docs/glossary.md |
| Explanation | "Why is it so, and how does it work?" | [knowledge/](../../knowledge/), [the architecture](../architecture.md), [docs/decisions/](../decisions/) |

- **X1.** A page **must** have one type, and sit in that type's folder. Content of another type
  goes to the page of that type, with a link
  ([Diátaxis](https://diataxis.fr/): four distinct needs, four forms). [review]

## 2. One owner for each subject

- **X2.** Before you write, search for the page that already owns the subject. If it exists, add to
  it or link to it, and **must not** open a second page on the same subject
  ([Mastra, canonical ownership](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/INFORMATION_ARCHITECTURE.md), `INFORMATION_ARCHITECTURE.md` lines `28-34`;
  [Google, designate canonical documentation](https://abseil.io/resources/swe-book/html/ch10.html)).
  [review]

## 3. The shapes

- **X3.** A how-to **should** follow this shape
  ([GitLab task topic](https://docs.gitlab.com/development/documentation/topic_types/task/)):
  1. A title that starts with an imperative verb.
  2. When to do the task.
  3. The prerequisites.
  4. Numbered steps.
  5. How to check that it worked
     ([Mastra how-to template](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/.claude/skills/mastra-docs/templates/how-to.md)).
  [review]
- **X4.** A tutorial **should** follow this shape
  ([Diátaxis, tutorials](https://diataxis.fr/tutorials/)):
  1. What the reader has at the end.
  2. Steps that work every time, each with the result the reader sees.
  3. No optional detour, and as little explanation as the step allows.
  [review]
- **X5.** A reference **should** give one entry for each piece, ordered as the thing it describes is
  built, with no story and no instruction
  ([Diátaxis, reference](https://diataxis.fr/reference/)). [review]
- **X6.** An explanation in `knowledge/` **must** follow the shape of
  [knowledge/AGENTS.md](../../knowledge/AGENTS.md). Any explanation **should** answer a why: the
  design, its history, its constraints ([Diátaxis, explanation](https://diataxis.fr/explanation/)).
  [review]

## 4. The writing

- **X7.** A page **should** stand alone: a reader who lands on it needs no other page to understand
  what it says
  ([Mastra, "Keep each page self-contained"](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/STYLEGUIDE.md), `STYLEGUIDE.md` line `44`).
  [review]
- **X8.** A page **should** define a term the first time it uses it, or link to the glossary
  ([Mastra, "Define jargon on first use"](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/STYLEGUIDE.md), `STYLEGUIDE.md` line `139`).
  [review]
- **X9.** Every claim about behaviour **must** be checked in the code. An existing page is context,
  not proof
  ([Mastra, accuracy](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/STYLEGUIDE.md), `STYLEGUIDE.md` lines `18-19`).
  [review]
- **X10.** A rule cited by its identifier **should** come with what it says, in one sentence, so the
  page stands alone
  ([Mastra, "Keep each page self-contained"](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/STYLEGUIDE.md), `STYLEGUIDE.md` line `44`).
  [review]
- **X11.** Titles and headings **should** use sentence case, a condition **should** come before the
  instruction it governs, and a sequence **should** be a numbered list
  ([Google highlights](https://developers.google.com/style/highlights)). [review]
- **X12.** Link text **must** say where the link goes
  ([Google highlights](https://developers.google.com/style/highlights)). [review]
- **X13.** A page **should** speak to the reader as "you", in the active voice
  ([Google highlights](https://developers.google.com/style/highlights)). [review]
- **X14.** A file in `docs/`, or one the site publishes, carries a one-line `description`, as
  delivery L24 requires. It **should** say what the page gives the reader
  ([Mastra, description required](https://github.com/mastra-ai/mastra/blob/05cad114ab838c3248e21dd8673203c636611cb1/docs/styleguides/CHECKS.md), `CHECKS.md` line `87`).
  [check-docs, review]

## 5. Internal and external

- **X15.** What can be public **should** be written as public from the start. An internal page links
  to the public one, and a public page **must not** depend on an internal one
  ([GitLab, public handbook first](https://handbook.gitlab.com/handbook/about/handbook-usage/)).
  [review]
- **X16.** Hiding a page **must not** be used to protect it: a hidden page stays reachable by its
  address
  ([Docusaurus, `unlisted`](https://docusaurus.io/docs/api/plugins/@docusaurus/plugin-content-docs#markdown-front-matter)).
  [review]
- **X17.** The customer site, when there is a customer, **should** be a second site built from this
  repository ([Docusaurus multi-instance](https://docusaurus.io/docs/docs-multi-instance); founder,
  2026-12-04, E). [review]

## 6. The language

- **X18.** Site documentation **must** be written in English, the vision and the product pages
  included. Portuguese enters through the site's
  [Docusaurus translation folders](https://docusaurus.io/docs/i18n/tutorial), and the Portuguese
  original of a rewritten page stays in the translation folder of its path. Founder, 2026-12-04, H2.
  [review]
