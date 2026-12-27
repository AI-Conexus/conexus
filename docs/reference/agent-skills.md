---
title: Agent skills
description: Which installed pstack skills this repository uses, which to turn off and the setting that does it.
---

# Agent skills

Our skills are in `.agents/skills/`. The pstack plugin is installed by each person and adds its
own. This page says which of pstack's this repository does without. Nothing here is applied: each
person chooses.

## Used

`poteto-mode` and its playbooks, `how`, `why`, `architect`, `tdd`, `blast-radius`,
`typescript-best-practices`, `unslop`, `technical-writing`, `deslop`, `no-comments`, the
`principle-*` skills, `setup-pstack`, and, only when a person asks, `interrogate`, `arena`, `swarm` and the
`thermo*` skills.

## To turn off

| Skill | Why |
| --- | --- |
| `sharpen`, `in-your-own-words` | `conexus-align` does it |
| `correct`, `reflect` | `conexus-retro` does it |
| `create-verification-skill`, `maintain-verification-skill` | `conexus-qa` is our verification skill |
| `babysit`, `fix-ci`, `fix-merge-conflicts`, `get-pr-comments` | the builder and the launcher follow a pull request to its merge |
| `automate-me`, `recall`, `ketchup`, `what-did-i-get-done` | the board and git hold what was done |
| `bro`, `teach` | `conexus-explain` explains to the founder |
| `poteto-help` | the description of each skill already routes |
| `figure-it-out`, `show-me-your-work` | the decision map and the card keep large work and its trail |
| `make-pr-easy-to-review` | the pull request text has one shape, in `conexus-build` |
| `benchmark-checklist` | `conexus-eval` owns measurement; turn it on for a performance card |

## The setting

Claude Code cannot turn off one skill of a plugin by hiding it: `skillOverrides` does not affect
plugin skills, which `/plugin` enables or disables with the whole plugin
([skills](https://code.claude.com/docs/en/skills), read 2026-12-27). A permission rule does block
one skill from running, and its name stays listed
([permissions](https://code.claude.com/docs/en/permissions)):

```json
{
  "permissions": {
    "deny": [
      "Skill(pstack:sharpen)",
      "Skill(pstack:sharpen *)"
    ]
  }
}
```

Add one pair per skill of the table. Put it in your local project settings (`settings.local.json`) to apply it
to yourself, or in `.claude/settings.json` to apply it to both partners. Check it once: ask for a
denied skill and see the call refused.

To hide the `/` menu entries and save context, disable the whole plugin, which also removes the
skills in use.
