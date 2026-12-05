# Copying code from a reference package

Read only when the unit copies code from a reference package that is not installed (Mastra Code's
`SandboxFilesystem` from `@mastra/code-sdk` was one). A copy is the reference table's row,
embrulhado or remendo: the file names the package, its version and the source file it came from,
and its boundaries entry pins that version ([code C75](../../../../docs/guides/code.md)); a change
to the copy is said in that row.

## While you copy

- Copy nothing the reference table does not list.
- Names change to this tree's words.
- A test that comes with the part is kept only if it passes through the public door without
  changing its meaning; otherwise it is rewritten against the criteria.
- Every line kept passes the study rule ([`conexus-study`](../../conexus-study/SKILL.md)).

## Code from Mastra Code or Factory

The house style applies to it (code C11, C18, C24, C25, C77). Adapt while copying:

- `interface` becomes `type` (C25).
- A file over 300 lines splits, and a function over 60 lines splits (C77).
- Remove `as` casts (C24) and `export default` (C11), and a top-level function is a `function` (C18).
