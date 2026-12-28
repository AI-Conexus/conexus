# Palavras do fundador sobre mudanças de método

Só registro (delivery L20): ninguém lê este arquivo para trabalhar, e a regra mora no seu dono.
Cada entrada tem a data, as palavras dele e o que mudou. Quando passar do teto, as entradas mais
antigas saem; o git guarda todas.

## Method change: aligned development

On 2026-12-27 the founder asked: "deixar muito definido nossa metodologia de desenvolvimento porque
sinto que falta tipo o grill-me-with docs do pocock [...] não para vibecoding e sim desenvolvimento
de software alinhado [...] com system design", and on the skills: "só quero garantir que vamos levar
o melhor de cada, seja instalar as skills nativas dele e mencionando, ou desabilitando por exemplo
as que julgar que tem overlap ou não vamos usar". He confirmed the method page with "Sim": a
mandatory conversation for what changes something; four kinds of decision are his; a one-page spec;
2 or 3 prototypes for a new screen; the heavy review only when he asks; a retrospective at each
milestone; this log out of the reading path (L20).

On the same day, to the questions of the review, he answered "Inglês na skill", "Só nos nossos
agentes" (pstack) and "Sim, corrigir" (L6, L13, L14: firstmate records his words and merges only
with his yes, an approved review and green CI). His round 3 choice, "Decisão separada, merge
junto", and the restriction while production is parked are written in L6, L13 and L17 (L20).

## Mudança de método: quatro ajustes da auditoria do M2

Em 2026-12-27, perguntado se aprovava quatro ajustes antes de construir o Lab (limpar os restos
antigos, postar os vereditos de review nos pull requests, dizer em cada card qual módulo é dono da
mudança, ligar as duas verificações contra código ruim), o fundador disse: "Aprovo fazer os quatro
ajuste". Aqui entram os nomes que já não existem em `.agents/` e `docs/guides/` e o veredito sempre
postado no pull request (L20); o módulo dono fica para o método novo, mais enxuto.

## Method change: the smallest method

On 2026-12-27, asked if he approves the method (`conexus-spec` with the three original Pocock
skills, pstack in the build, the cuts and the three gates), the founder answered: "Aprovo sim, porém
quero que deixe guardado o nosso metodo antigo, e voce começe a monitorar nosso método novo para a
gente ir avaliando e ter um self improvement loop analisando erros e etc, seja em tools, skills,
memorias e etc."

The old method is `main` at `f857c4d18` (2026-12-27): `git show f857c4d18:.agents/skills/` returns to
it. `conexus-spec` replaces `conexus-align`, `conexus-study` and `conexus-scope`;
`conexus-knowledge`, the rubric, the light method and the pattern card are gone; L13 asks the
browser proof only of a full-risk card. The guides' cuts are a later pull request.

The same day, to two more points, he answered "Sim": `wayfinder` is copied like the other three and
started only after his yes, with our tracker file beside it; and one vocabulary for how work is
divided (milestone, map, spec, part, unit) goes to `docs/how-we-work.md`.
Asked "E a parte de protype temos também?", the original `prototype` skill is copied as the fifth.

## Method change: Mastra's routes behind one mount

On 2026-12-28, delegating the Lab's architecture decision for the night, the founder said: "Eu confio
em você baseado nos resultados para julgar ser crítico e escolher baseado nos princípios do conexus e
poteto mode o correto, e dar andamento ao desenvolvimento".

Decision 0102 records the choice. It writes one exception in code C28 and changes C33, S39, W1, W9
and L30 to agree with it.
