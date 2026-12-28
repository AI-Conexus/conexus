---
title: Agent skills
description: Which installed pstack skills this repository uses, which to turn off and the setting that does it.
---

# Agent skills

Our skills are in `.agents/skills/`: `conexus-spec`, `conexus-build`, `conexus-review`,
`conexus-qa`, `conexus-retro`, `conexus-explain`, `conexus-connector`, `conexus-eval`, and
`grilling`, `domain-modeling`, `codebase-design`, `wayfinder` and `prototype`, copied from mattpocock/skills at `a4351dd`
([notice](../../.agents/skills/NOTICE.md)). The pstack plugin, at version 0.9.93, is installed by
each person and adds its own; changing its version takes a method pull request. This page says which
of pstack's our agents do without.

## Used

`poteto-mode` and its playbooks, `how`, `why`, `architect`, `tdd`, `blast-radius`,
`typescript-best-practices`, `unslop`, `technical-writing`, `deslop`, `no-comments`, the
`principle-*` skills, `setup-pstack`, and, only when a person asks, `interrogate`, `arena`, `swarm` and the
`thermo*` skills.

## To turn off

| Skill | Why |
| --- | --- |
| `sharpen`, `in-your-own-words` | `conexus-spec` does it |
| `correct`, `reflect` | `conexus-retro` does it |
| `create-verification-skill`, `maintain-verification-skill` | `conexus-qa` is our verification skill |
| `babysit`, `fix-ci`, `fix-merge-conflicts`, `get-pr-comments` | the builder and the launcher follow a pull request to its merge |
| `automate-me`, `recall`, `ketchup`, `what-did-i-get-done` | the board and git hold what was done |
| `bro`, `teach` | `conexus-explain` explains to the founder |
| `poteto-help` | the description of each skill already routes |
| `figure-it-out`, `show-me-your-work` | `wayfinder` and the card keep large work and its trail |
| `make-pr-easy-to-review` | the pull request text has one shape, in `conexus-build` |
| `benchmark-checklist` | `conexus-eval` owns measurement; turn it on for a performance card |

## Where they are turned off

Only in the agents firstmate opens for Conexus. Firstmate keeps that setting; nothing in this
repository turns a skill off, and each partner's own sessions keep every skill.

A plugin skill cannot be hidden alone: `skillOverrides` does not affect it
([skills](https://code.claude.com/docs/en/skills), read 2026-12-27). A permission deny rule,
`Skill(pstack:<name>)` and `Skill(pstack:<name> *)`, blocks its call while its name stays listed
([permissions](https://code.claude.com/docs/en/permissions)).
