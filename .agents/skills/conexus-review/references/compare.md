# Compare with the references

Read in steps 3, 5 and 9, for every built piece, test and finding.

- Two findings on one mechanism: should it exist, or does a library hold it?
- Open the reference's own code at the trace (`file:line` at the shelf commit the card names), never
  a summary of it. Compare the logic: what the reference does that ours lacks (an empty page ending
  a walk, a retry, a limit), and what ours does that no reference does.
- A built piece without a trace, or with a relay-only one, is a Bloqueia.
- A divergence the card records and justifies holds. One it does not is a Bloqueia.
- Parallel logic: the piece redoes, under another shape, what our own code, an installed library or
  the reference's mechanism already does. Extends "isso já existe noutro sujeito?"
  ([code C26](../../../../docs/guides/code.md)).
- Unneeded: a dependency, layer, option, file or state that neither the card nor the reference
  requires. Subtract before add.
- Tests: compare each test with its criterion's sentence; a weakened test, a special case that
  passes it, or a test change the cartão does not ask for is a finding.
- Practice: judge with the loaded principles (typescript-best-practices). Each finding
  names its principle.
- A piece that uses Mastra (agent, tool, approval, memory, workspace, sandbox, workflow, request
  context, routes) is a finding unless the study or the card quotes
  [Mastra's AI](../../conexus-study/references/sources.md#where-each-source-is-read) on it.
- Platform or app: a piece that puts in the platform a rule on the app's own behaviour inside the
  app (confirming a button, who sees what inside the app) is a finding; the Builder makes that
  behaviour when whoever builds the app asks. The rules [the vision](../../../../VISION.md) gives the
  platform (approval of what an agent learns, isolation between companies and the rest) still hold
  and are no finding.
- The rule a finding cites points to the founder's words, a quoted vision line, a card criterion, a
  reference with code or a guide's rule identifier; a rule with no such origin supports no finding.
- Fill the verdict's "Comparação com as referências": one line per built piece, the reference
  `file:line` opened, same or differs (why the card records it, or the finding).

## The fix line

Every finding ends in one (founder, 2026-11-30):

- **A Fechamento with no design choice**: its cause, the reference, the exact fix, the test and the
  mutation that test kills. It is fixed from this line by the unit's builder, with no separate analysis.
- **Every Bloqueia, red CI included, and every finding with a design choice**: "root-cause analysis
  required". The analysis finds the cause and plans a fix grounded in references, never a patch.
- **An Issue futura**: its trigger and the issue it goes to (L12).

The root-cause analysis is one fresh Opus session that neither built nor reviewed the pull request,
posted on it like the verdict. For each finding that requires it: the first wrong decision behind
it (card, brief, build, review, or `main` before the step), the gate that let it through, every
other place with the same pattern, the reference that decides the fix (the installed code at
`file:line`, the native docs, Mastra's AI for a Mastra piece), and the exact fix with its test and
the mutation that test kills; or why the finding has no basis. A cause in a skill, guide or brief
goes to the method queue (L20). The builder executes only this plan; the delta check reads it beside
the earlier verdict.

## The verdict template

One verdict, posted on the pull request:

```markdown
Rules read: <files> at <main commit>. Reviewed: <head commit>.

## Meu desenho
<step 2, in lines>

## Reference table
<each row: its verdict held, or the finding>

## Comparação com as referências
<one line per built piece>

## Testes novos sobre a base
<each test: fails on the base, for what reason, or the finding>

## Ran
<command or action, and what it showed>

## Sweep table e Visão
<the checklist's table; one line per vision section>

## Findings
1. <Bloqueia | Fechamento | Issue futura> <symptom>. Evidence: <file:line or output>. Breaks:
   <rule id or criterion>. Cost (Bloqueia only): L12's sentence. Fix line.

## Verdict
approve | request changes: <one line why>

## O que aprendemos
<one or two lines: the stage where each error was born and what that stage's skill lacked>
```

