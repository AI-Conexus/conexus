# The decision map

For work bigger than one session whose way is not clear yet. The map holds decisions, not build
tasks. It is finished when nothing is left to decide before the cards are written.

## On the board

- **The map** is one issue, on [the project board](https://github.com/orgs/AI-Conexus/projects/1),
  in its milestone.
- **Each open decision** is a sub-issue of the map. Its body is the question and its type:
  - **alinhar**: a round with the person ([conexus-align](../SKILL.md)). The default.
  - **pesquisar**: a fact a decision waits on. The agent finds it alone and cites the source.
  - **protótipo**: the person has to see or click something to decide.
  - **tarefa**: something done by hand so a decision can be made, such as access to a system.
- **Order** is GitHub's "blocked by" relation between sub-issues. What can be taken now is open,
  unblocked and unassigned. Assign yourself before the work.

The map's body, in Portuguese:

```markdown
## Destino
<o que existe quando o mapa termina, em uma ou duas linhas>

## Decidido
- [<nome do sub-issue>](link): <a resposta em uma linha>

## Ainda não sei perguntar
<o que se sabe que vem, sem pergunta precisa ainda>

## Fora
<o que ficou fora deste destino, e por quê>
```

## Charting it

1. Align on the destination, the map's first round.
2. Ask a second round across the whole area, wide and not deep, for the open questions.
3. When the way turns out clear and fits one session, stop: no map.
4. Create the map, then a sub-issue for each question you can state precisely now, then the
   "blocked by" relations. The rest stays under "Ainda não sei perguntar".

## Working it

One sub-issue per session, with as many rounds as it takes; research runs beside it. The answer is a comment on its sub-issue, which closes,
and one line in the map's "Decidido". Each answer may turn an unclear area into new sub-issues or
rule one out. The map links the answer and never restates it.

Name an issue by its title in everything a person reads, never by number alone.

Adapted from `wayfinder` in [Matt Pocock's skills](../../NOTICE.md).
