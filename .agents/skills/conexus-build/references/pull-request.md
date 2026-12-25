# The pull request text

Every pull request, in English ([delivery L23](../../../../docs/guides/delivery.md)). It names its card
"For #N", never with Closes, Fixes or Resolves, in the text or a commit message: the merge would close
the card before its proof.

```markdown
## For you
<what changed, in what a person sees; how to try it; what to watch for; how to undo it; what was not
proved>

## Before and after
<a screen: pictures at 1366 and 390 px; no screen: a number or an output, "12 of 25 units arrived,
now 25">

## References
| Piece, stored field or guard | Reference, `file:line` at its version | Here: the same, or what differs and why |
| --- | --- | --- |

## Checked
<each command or action and what it showed; each claim says live, on a double, or read>

For #N.
```

- When the test meter in the `check` job warns, one line of the body says why the new tests are
  needed ([testing T32](../../../../docs/guides/testing.md)).
- The rows are the ones [code C75](../../../../docs/guides/code.md) asks of what this pull request
  builds.
- Take the before pictures ahead of the first edit. Upload with `gh pr create --attach`, never as
  committed files; open each first: no company data ([security S40](../../../../docs/guides/security.md)).
  Each picture names its commit; a new head that changes the screen retakes it (`gh pr edit --attach`).
- A small documents change or a one-line change needs only what changed and how it was checked; one
  with no card keeps the reference row [AGENTS.md](../../../../AGENTS.md) asks.
