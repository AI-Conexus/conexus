---
description: Find each week why the CI got slower and propose fixes at the root.
---

# Review the health of the CI each week

Rule: [delivery](../../.agents/references/delivery.md) L19. The reviewer is an agent that built none of the week's steps. The job is to find why the CI got slower and to propose root-cause fixes; firstmate decides between the root now and a bridge with a date to leave (delivery L6).

## Measure

1. List the last 10 successful pull-request runs of `ci.yml` with `gh run list --workflow ci.yml --event pull_request --status success`; CI runs on no push to `main`. Skip the runs whose summary says `server=false`: the pull request reaches no server package, so one shard ran the never-rerun files alone.
2. For each run, open its page: GitHub shows the time of every job and step. Take the largest `server` shard (the job, not only the test step) and the sum of the `pnpm --filter @conexus/server test` step of all the shards (their count is the matrix of the `server` job in `ci.yml`).
3. Take the median of each over the 10 runs. Put them beside the medians of the last review; the first review compares with the numbers the "Saúde do CI" line of `https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/saude-do-ci.md` records.
4. A job whose median passes 70% of its `timeout-minutes` is the first suspect. The limit is the job's own `timeout-minutes` in `.github/workflows/ci.yml`.

5. Measure the runs the second round saved: the runs of that window whose suites ended green only on the second round, over all the runs that ran suites. Each flaky record is an open issue with the label `flaky` (`scripts/flaky-issues.ts`), one link to a run in its body or comments; count the distinct runs, not the issues. The goal is below 2%. On 2026-11-14 to 16 it was 26 of 218 runs, 12%, with 15 `flaky` issues open and none closed; five tests were 19 of the 28 occurrences. Set the figure beside the last review's.

## Fix the flaky tests

1. Take the three tests with the most occurrences in the week and fix each at the root ([testing](../guides/testing.md) T20): the test waits for the event it needs, or injects the clock the code lets it inject. The second round (T4) hides a flake from the colour of the CI, never from the issue; an issue closes when its test is fixed, with the run that proved it, and the fixes are checked in the next review's figure.
2. [Fixing a defect](../../.agents/skills/conexus-build/references/bug.md) holds the protocol: show the race deterministically before the fix, and size the repeat count by the failure rate.
3. `scripts/test-waits.grit` refuses a new fixed wait in a test file; the old ones sit in a list in `biome.json` that only shrinks, so a fix that removes the last wait of a file takes the file off the list.

## Find the why

1. Open the "Test files" table of the slowest shard in the latest run and in a run of the last review. A file that is new, or that grew by more than a few seconds, is the first suspect. `scripts/server-test-seconds.json` holds the seconds that balance the shards: record it again with `node scripts/server-shards.ts --record <log>...` on the server jobs' logs of several recent merge queue runs when it drifted.
2. For each jump, name the cause by reading the file: a real-clock wait, a pool or lease time at its production value, a database created and migrated per test, a process per case. [Testing](../guides/testing.md) T20 says what a test may wait on.
3. Prove the cause with a counterfactual measured on the same files, A and B alternated at least three times, against the local database of [local-database](local-database.md). A cause with no measured counterfactual is a guess, and is not proposed.

## Report

One report to firstmate, outside the repository: the medians against the last review, each jump with its cause and its measured gain, and the fixes in two lists, root now and bridge with a date. Say whether the median of the largest shard is back under 85% of its limit.
