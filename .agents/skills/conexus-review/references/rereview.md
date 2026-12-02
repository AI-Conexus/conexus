# Re-review

Read only when the pull request already has a verdict and its head changed (Gerrit: a vote falls
when the code changes). Same reviewer seat, same verdict template
([compare](compare.md#the-verdict-template)), three phases, after the rules of step 1.

## What it receives

The earlier verdict, the head it reviewed, the new head, and the round number the launcher gives
(1 to 3). Nobody counts it in the pull request body.

## 1. Reconcile every earlier finding

Open each finding of the earlier verdict, Fechamento and Issue futura included, at the new head.
Put it in one class, with the `file:line` or output that shows it; none may be silently dropped.

- **Addressed**: the cause is gone, not only the symptom.
- **Partially addressed**: say what is left.
- **Still open**.
- **Refuted**: the builder's reply is right; say why.
- **Invalidated**: the change made it moot.

## 2. Read what the push brought

Read `git diff <reviewed>..<new>`. Each fix gets the earlier steps 3 to 6 and the sweep of its
class: a fix that creates a new finding is a finding of this round.

## 3. A fresh pass over the whole pull request

Run steps 3 to 9 on the new head over the whole diff, because the previous pass could have missed
things, and its design (step 2) is not redone. Every finding of this pass is new, labelled and
carries its fix line.

## Verdict

The verdict lists the reconciliation table, then the new findings. Approve when no Bloqueia is
open; open items the reviewer marks minor do not hold it, and the builder fixes them with no new
round ([delivery L9](../../../../docs/guides/delivery.md)). The third round that still requests
changes goes to the founder, whatever the cause (L11).
