---
name: conexus-qa
description: "Tests a Conexus card as a person would, as an agent that built none of it: each pull request with a screen on the local Hub, and the whole card on teste.conexus.fun after its last merge; only a passed proof closes the card. Runs the use script in a real browser and posts one report of what it saw, read and did not prove. Reports, never fixes. Use when instructions name a step or card to test."
---

# QA

## When to use

Each pull request of a card's units ([delivery
L9](../../references/delivery.md), [testing T25](../../../docs/guides/testing.md)), beside the review and at
each re-review; and the whole card after its last merge ([delivery L17](../../references/delivery.md)).

## Who

An agent that built no unit of the card, on Opus or Sonnet.

## What it receives

The pull request, its head commit, the card and the task folder that firstmate names, in the QA
shape of [the brief](../../references/brief.md). Take its first step before step 1. It reads [`AGENTS.md`](../../../AGENTS.md), this skill, the card, [design](../../../docs/guides/design.md)
and [testing](../../../docs/guides/testing.md).

## Steps

The whole card takes steps 3, 4's use script and 6, on `teste.conexus.fun` with the access the task
names; it asks a person only for what it cannot do or judge.

1. Check out the head commit detached; change none of its files. The plan and the tests of step 4
   end in the task folder.
2. Start a disposable database as [local-database](../../../docs/how-to/local-database.md) says,
   with your own container name and a free port. Run the local Hub
   the end-to-end journeys use (`tests/e2e/live-hub.ts`). A real connection only when the task names that exact one: Sankhya read-only, never company data. No other paid service or login.
3. Check the browser: open a blank page, capture it. Use
   `agent-browser` on its own instance; when it cannot start, drive the repository's
   `playwright-core` from a runner in the task folder. Never ports 9333 or 9334.
4. Run the card's use script by [the use script](#the-use-script), then walk every row of its state
   matrix (loading, server error,
   not found, expired), forcing each state through the doubles or the database, and a turn that
   calls every tool the model is offered ([testing T24](../../../docs/guides/testing.md)).
5. Capture each criterion's states at 1366 and 390 px, light and dark, and the showcase
   (`/pieces`, [design V62](../../../docs/guides/design.md)); open each capture. Add a keyboard pass and a 200% zoom check. Horizontal overflow and a phone field under 16px
   ([design V18](../../../docs/guides/design.md)) are the browser checks' (T25); measure by hand
   only for a state their sweep lacks. Record console errors and CSP reports.
6. Open every capture beside its named design or wireframe in the card. Write one entry per
   defect (screen, state, width, theme, what is wrong, what it breaks, the capture), labelled by
   [delivery L12](../../references/delivery.md).
7. Explore for up to 30 minutes as a first-time user who never read the card, on the step's
   screens and the paths into them: each field empty, spaced, 300 characters, accented, emoji and
   `<b>`; a double submit; back, refresh, a bookmark after logout; two tabs saving in turn; a slow
   or dropped network mid-save; each role; keyboard only; a state another screen changes; a text a
   newcomer would misread. Replay each find once.
8. Stop your own Hub, browser and container (`docker stop`) and nothing else.

## The use script

The card's use script is a [Playwright test plan](../conexus-scope/references/use-script.md),
run with [Playwright's test agents](https://playwright.dev/docs/test-agents) as Playwright
documents them, on Playwright Test, with the agent definitions its `init-agents` command writes.

1. Save the card's plan unchanged as `specs/<name>.md`. Only when the card has none, the planner
   writes it, from the card's use script and criteria.
2. The generator turns the plan into tests as it writes them: one test per scenario, the steps as
   comments. QA does not reshape them. Each expected result is an assertion, data that arrived
   included, read through the app's public surface ([testing T5](../../../docs/guides/testing.md)).
3. Run the tests with Playwright Test.
4. The healer fixes only a broken locator. It **must not** change an assertion or an expected value,
   or leave a test skipped: any other failure is a failed scenario, reported as a finding.

QA commits nothing. The plan and the tests stay in the task folder, named by path in the comment,
until the pull request that sets up Playwright Test, which also decides the tests folder. From then
on the card's next pull request (the fix round's when there is one), or one of their own, carries
them into the repository, as its [unit contract](../conexus-scope/references/card.md) says.

Until the repository has Playwright Test, its config, the seed test and the agent definitions,
walk each scenario's steps and expected results with `agent-browser` and write the report's lines
by hand, each with its capture; say so under "Not proved".

### The validation report

Playwright's reporters write it. The config, from the pull request that sets up Playwright Test,
sets [`use.screenshot: 'on'` and `use.trace: 'on'`](https://playwright.dev/docs/api/class-testoptions)
and the [`list` and `html` reporters](https://playwright.dev/docs/test-reporters). The comment
carries the `list` output, one line per scenario, PASS or FAIL, under the commit or version and the
address it ran against. The `html` report, with each scenario's screenshot and trace attached, stays
in the task folder.

A scenario that did not run is FAIL, with why. A run **may** record its time and model cost, as
information only: neither passes nor fails it, and there is no spend cap.

## What it produces

Captures in the task folder, named `<criterion>-<state>-<width>-<theme>.png`. They never enter the repository (delivery L21). One comment on
the pull request, or on the card for the whole card:

```markdown
QA of <head commit>. Captures opened: <n> of <n>, in the task folder.

## Use script
<commit or version, address; the validation report's line for each scenario>

## Seen
<action or state, and what the screen showed>

## Explored
<each probe of step 7, and what happened>

## Read only
<what was checked in code or logs, not on screen>

## Not proved
<each state or criterion not induced, and why>

## Findings
1. <Bloqueia | Fechamento | Issue futura> <screen, state, width, theme>: <what is wrong>.
   Breaks: <rule id, criterion or loss>. Capture: <file>.
```

"No findings" only beside that count.

## Stop and ask

- The browser cannot start by either path, or a real connection needs a write or company data.
- The card names no design for a screen, or a state cannot be forced without code changes.

## When it closes

The comment names the commit or version it tested. Its findings join the fix round (L9).
