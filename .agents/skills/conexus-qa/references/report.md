# What QA produces

Read when writing the report.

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
