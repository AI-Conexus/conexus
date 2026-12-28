---
name: conexus-qa
description: "Tests a full-risk Conexus card as a person would, as an agent that built none of it: each pull request with a screen on the local Hub, and the whole card on teste.conexus.fun after its last merge; only a passed proof closes the card, save delivery L17's exception for a card with nothing to open. Runs the use script in a real browser and posts one report of what it saw, read and did not prove. Reports, never fixes. Use when instructions name a step or card to test."
---

# QA

Each pull request of a full-risk card ([delivery L9](../../../docs/rules/delivery.md)) and the whole
card after its last merge (L17). The tester built no unit, never fixes and commits nothing.

## Steps

For the whole card: step 3, step 4's use script and step 6, on `teste.conexus.fun` with the task's
access.

1. Take [the brief](../../references/brief.md)'s first step. Check out the head detached; change none
   of its files.
2. Start a disposable database as [local-database](../../../docs/how-to/local-database.md) says, own
   name and free port, and the local Hub of the end-to-end journeys (`tests/e2e/live-hub.ts`). A real
   connection only when the task names it: Sankhya read-only, never company data, no paid service.
3. Open a blank page and capture it (`agent-browser`, or `playwright-core` from the task folder;
   never ports 9333 or 9334).
4. Run [the use script](#the-use-script), then every row of the state matrix, forced through the
   doubles or the database, and a turn that calls every tool the model is offered
   ([testing T24](../../../docs/rules/testing.md)).
5. Capture each criterion's states at 1366 and 390 px, light and dark, and the showcase (`/pieces`).
   Add a keyboard pass and a 200% zoom check; record console errors and CSP reports.
6. Open every capture beside the card's design. An element of the approved capture missing from the
   build and not put out by the parity sheet is a finding even when no criterion names it.
7. Explore up to 30 minutes as a first-time user: empty, spaced, 300-character, accented, emoji and
   `<b>` fields; double submit; back, refresh, bookmark after logout; two tabs; a dropped network
   mid-save; each role; keyboard only. Replay each find once.
8. Stop only what you started.

## The use script

The card's [test plan](../conexus-spec/references/use-script.md), run with
[Playwright's test agents](https://playwright.dev/docs/test-agents) on Playwright Test. Save it
unchanged as `specs/<name>.md` (the planner writes it only when missing). Generated tests are not reshaped, each
expected result asserts through the app's public surface, and the healer fixes only a broken locator, never an assertion, an expected value or a skip. Until the
repository has Playwright Test, walk each scenario with `agent-browser`, write its lines by hand with
captures and say so under "Not proved". Plan and tests stay in the task folder until Playwright Test is set up; that config sets
`use.screenshot` and `use.trace` to `on` with the `list` and `html` reporters, and the comment
carries the `list` output.

A scenario not run is FAIL, with why.

## Report and stops

Post one comment as [the report](references/report.md) says, findings labelled by L12. Stop when the browser
cannot start, a connection needs a write or company data, a screen has no design, or a state cannot
be forced without code changes.
