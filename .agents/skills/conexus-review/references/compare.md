# Compare with the references

Read in reading 2 and for every built piece, test and finding.

- Two findings on one mechanism: should it exist, or does a library hold it?
- Open the reference's own code at the trace (`file:line` at the shelf commit the card names), never
  a summary of it. Compare the logic: what the reference does that ours lacks (an empty page ending
  a walk, a retry, a limit), and what ours does that no reference does.
- A built piece without a trace, or with a relay-only one, is a Bloqueia.
- A divergence the card records and justifies holds. One it does not is a Bloqueia.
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

## The fix line

Every finding ends in one (founder, 2026-11-30):

- **Every Bloqueia and every Fechamento**: the reviewer writes in the finding the cause (the first
  wrong decision behind it, the gate that let it through, and every other place with the same pattern), the reference that
  decides the fix (installed code at `file:line`, native docs, Mastra's AI for a Mastra piece), and
  the direction of the fix with its test (the one that owns the behaviour, testing T32) and the mutation that test kills. A finding whose cause or
  reference is not yet found says what was searched and stays a finding. A cause in a skill, guide
  or brief goes to the method queue (L20). No separate analysis session exists.
- **An Issue futura**: its trigger and the issue it goes to (L12).

## The verdict template

One verdict, posted on the pull request:

```markdown
Rodada <n> de 3 (n: os vereditos que pediram mudanças, contando este se pedir). Rules read: <files> at <main commit>. Reviewed: <head commit>.
O que foi pedido: <atendido | não>. Como foi feito: <bom | tem Bloqueia>.

## Meu desenho
<required. Step 2, in lines>

## O que foi pedido
<required. One line per criterion: met, missing, extra or wrong, with what was run or read>

### Testes novos sobre a base
<each test: fails on the base, for what reason, or the finding>

### Ran
<the changed path on base and head, and its failure; then each other command or action, with what it
showed>

### Screens
<a change a person sees: each new control clicked and what it did, each state seen; on a screen
card's last pull request ([screen](screen.md)) also each pair, the prototype's (or base's) capture
and the build's, by path, and what differs>

## Como foi feito
### Comparação com as referências
<required. One line per reference table row, and per built piece it misses: the `file:line` opened,
same or differs (why the card records it, or the finding)>

### Sweep table e Visão
<the checklist's table; each rubric test the diff touches that no tool asks, with its answer; one
line per vision section>

## Findings
1. <Bloqueia | Fechamento | Issue futura> <symptom>. Evidence: <file:line or output>. Breaks:
   <rule id, rubric item and test letter, or criterion>. Cost (Bloqueia only): L12's sentence. Fix line.

## Verdict
approve | request changes: <one line why>

## O que aprendemos
<one or two lines: the stage where each error was born and what that stage's skill lacked>
```

