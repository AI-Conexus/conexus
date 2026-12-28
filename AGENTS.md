# Conexus: instructions for agents

Conexus joins a company's systems and know-how into one context that its agents and apps read;
[VISION.md](VISION.md) says what it is and refuses. This repository holds the server program (Hub
and Builder), the Hub's screens, the Cloudflare edge and the shared contracts.

## Where to look

- **What to do:** the [project board](https://github.com/orgs/AI-Conexus/projects/1). One card
  is one GitHub issue; its milestone says where it sits in the order. What the card holds follows
  its risk level (delivery L30). [docs/roadmap.md](docs/roadmap.md)
  is only the direction.
- **The path:** [docs/how-we-work.md](docs/how-we-work.md) says which skills a kind of work takes.
- **How:** the skills in [.agents/skills/](.agents/skills/). Each skill's description says when to
  load it; load it before any work of that stage.
- **Why:** [docs/decisions/](docs/decisions/), one durable decision per file; the words are in
  [docs/glossary.md](docs/glossary.md), whatever a copied skill says. A card's approval is
  the founder's words on its GitHub card.
- **The rules:** [docs/guides/](docs/guides/) and [.agents/references/delivery.md](.agents/references/delivery.md), cited by identifier and never restated.
- **The map of every document:** [knowledge/llms.txt](knowledge/llms.txt), generated. The design is
  [docs/architecture.md](docs/architecture.md). How the code works today is `knowledge/`; it
  describes code, never a rule. Find a subject in the map and read the code it names.
- **The folder you change:** `apps/*` and `packages/*` each have an `AGENTS.md`. Read the most
  specific one for the folder, then this one.

## Rules for every task

- Read only what your skill and your card name, and `knowledge/` to find where a subject lives.
- Native before custom (code C75).
- Work belongs to a card on the board. The exception is a small
  change that uses a native piece already in use, alters no contract, table, migration, new screen
  or security, and fits one pull request: the author records in it the reference-table row
  (reference file, version, `file:line`); the reviewer checks it.
- A missing decision stops the work: report it, with evidence. Never invent a product rule, a
  boundary or a value to make a test pass.
- Test what a change touches with `pnpm run check:local <test files>`; the root `package.json`
  lists every other command.
- Delivery L13, L14 and L26 (merge, `main`, shared history); security S40 (no company data,
  secret or machine path); delivery L23 (language).
