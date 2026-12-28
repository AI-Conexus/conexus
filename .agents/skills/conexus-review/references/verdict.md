# The questions and the verdict

## The questions

Ten that no tool asks. Each yes is a finding (cite the number), judged by its cost.

1. Does a boolean or mode parameter pick between two behaviours (C77)?
2. Can a type hold a state that cannot exist, such as a sibling field always null for one
   discriminant value (C22)?
3. Does an exported function only pass its own parameters on?
4. Does a module's door hold SQL or a rule instead of re-exporting and assembling (C13)?
5. Does a file name not say its subject (`utils`, `helpers`, `-more`), or was it split only to fit
   the line limit?
6. Is one fact written twice: if this value changes, is more than one file edited (C26)?
7. Does a `catch` swallow an error its call does not document (C48 to C53)?
8. Does a `catch` answer success or an empty list, or decide by the message's text (C52)?
9. Does a test assert source text, a CSS class, or that our own helper was called, instead of
   behaviour through the public door (testing T5 to T7)?
10. Do two functions take the same steps in the same order over different data, with other names?

Sweep each finding's class across the whole diff. Also look for: module state that assumes one
process (C63); a comment, tool description or skill that claims more than its mechanism and tests
prove (C70); a column or field written and never read, or the reverse (D18); an outside call without
a deadline (C57); a negative test removed without its protection (testing T10); a write in the
diff, the step's or a library's, with no row in the card's failure table; an `if` for one value or a
retry that hopes another part is ready.

When the diff touches `apps/` or `packages/`, run `pnpm run cochange --base origin/main`: a linked
file the diff leaves untouched is an Issue futura. A piece that uses Mastra is a finding unless the
card or the study quotes Mastra's AI on it.

## Findings

Every Bloqueia and Fechamento ends in a **fix line** (founder, 2026-11-30): the cause (the first
wrong decision, the gate that let it through, every other place with the pattern), the reference
that decides the fix at `file:line`, and the fix with its test and the mutation that test kills. An
Issue futura names its trigger and its issue. A finding with no rule, shown defect or quoted founder
word behind it is a `Nit:`.

A rule on an app's own behaviour (confirming a button, who sees what inside the app) put in the
platform is a finding; the vision's platform rules (approval of what an agent learns, isolation
between companies) still hold.

## The template

```markdown
Rodada <n> de 3 (n: os vereditos que pediram mudanças, contando este se pedir). Reviewed: <head commit>.
O que foi pedido: <atendido | não>. Como foi feito: <bom | tem Bloqueia>.

## Meu desenho
<required, step 2>

## O que foi pedido
<one line per criterion: met, missing, extra or wrong, with what was run or read>
<new tests on the base: each fails for what reason, or the finding>

### Screens
<a change a person sees: each control clicked and each state seen; on a screen card's last pull
request, each prototype and build capture pair by path, and what differs>

## Como foi feito
<one line per reference table row and built piece it misses: `file:line` opened, same or differs>
<the questions that answered yes; each vision section: alinha, deve ser recusada or não toca>

## Findings
1. <Bloqueia | Fechamento | Issue futura> <symptom>. Evidence. Breaks: <rule, question or
   criterion>. Cost (Bloqueia only): L12's sentence. Fix line.

## Verdict
approve | request changes: <one line>

## O que aprendemos
<the stage where each error was born>
```
