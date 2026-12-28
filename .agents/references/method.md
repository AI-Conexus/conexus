# Palavras do fundador sobre mudanças de método

Só registro (delivery L20): ninguém lê este arquivo para trabalhar, e a regra mora no seu dono.
Cada entrada tem a data, as palavras dele e o que mudou. Quando passar do teto, as entradas mais
antigas saem; o git guarda todas.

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

## Method change: a card with nothing to prove on the Hub

On 2026-12-28, asked what the new gate does with a big card that has nothing to open on the test Hub,
such as one of method or checks only, the founder chose: "Uma linha dizendo o motivo".

Delivery L17 and the description of `conexus-qa` now allow it: the card closes with one reason line,
which stays on it. A card with a screen or a behaviour a person can open never uses the line.

## Method change: one tree of documents

On 2026-12-27 the founder answered "Aprovo juntar docs e knowledge" and "Aprovo ordem", and for the
night of 2026-12-28 asked: "Trocar os nomes antigos". `knowledge/` is `docs/explanation/`,
`docs/guides/` is `docs/rules/`, the two delivery files are one and file names are English
(issue #2559). Rule identifiers are unchanged.

## Method change: a server folder is a module

On 2026-12-27 the founder answered "Aprovo glossario e tabelas com hub saindo" and "Aprovo ordem",
and for the night of 2026-12-28 asked: "Trocar os nomes antigos". The rules and the retro skill say
"module" for a server folder that owns one product theme (issue #2562). Rule identifiers are
unchanged.

## Method change: the connector skill learns the long-lived key

On 2026-12-28 the founder asked for the piece that keeps a Meta login alive: "Quero sim que construa
e ja veja baseado nas referencias para implementarmos tanto em logica, como em folder strcuture
arquivos, anstracoes e de acordo com nossa metodologia". `conexus-connector`'s `sources.md` gets the
row of the `longLived` login and `gaps.md` the two pieces it leaves (card #2586, pull request #2592).

## Method change: the Lab's pieces move

On 2026-12-27, asked "DESIGN.md forbids the motion asked for. What changes?", the founder answered:
"Regra muito malfeita então, pode ter regra nova e não só para telas agenticas nao". On 2026-12-28,
asked "Você aprova a tela do Lab e a conversa como estão, com o jeito novo nos três pontos?", he
answered "Sim".

Rule V26 now names the Central's Lab as an exception beside the entry screens; DESIGN.md "Motion"
holds the movements. The change covers the Lab only, not a new rule for every screen (card #2578).
