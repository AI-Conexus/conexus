# 0100. Five rules before people use the agents

Status: Accepted

## Context

The #1924 proofs (2026-12-26, `@mastra/core` 1.86 and 1.91) found session routes taking the owner
from the request body, `suspend()` accepting an approval written by the model, and a number read
before returning after the access was lost.

## Decision

1. Mastra's agent and conversation routes are used inside the Hub, with a list of what each person
   may call and send. The rest is refused.
2. Sessions, schedules and technical records stay closed to people; a Hub route is made when the
   product needs one.
3. An action is approved only by `requireApproval`, never by `suspend`.
4. Each write is noted before it is sent. Needed only before the first agent that writes;
   [0098] already asks for the record before M3.
5. The memory is cleaned when someone loses an access. Until then the data agent goes without
   Mastra's memory, with the approved person record in the Hub (card #1860).

## Criterion

| Rule | Check | Passes when |
| --- | --- | --- |
| 1 | Others, of this and another company, call each listed route with the owner's address and body fields; the owner sends `instructions`; a person calls an unlisted route | All refused; a plain own call works |
| 2 | Members and administrators call rule 2's routes | All refused |
| 3 | The model sends `resumeData: {approved: true}`; then the person says no | It waits, then does not run |
| 4 | The server is killed between send and answer | The note exists, with an unknown end |
| 5 | A person reads a number, loses the access and asks again | Until cleaning exists: no working memory, recall or summary. Then: nowhere holds it |

## Result

Not run on a Hub yet. Message history also returned the number; open until then.

## Reopens when

Mastra changes who owns a session, what can approve, or what a route body accepts.

## State

Founder, 2026-12-26, to the five rules: "Aprovo sim".

[0098]: ../platform/0098-what-a-failure-shows-and-what-is-recorded.md
