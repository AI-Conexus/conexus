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
ajuste". Aqui entram os nomes que já não existem em `.agents/` e `docs/guides/`, as linhas do módulo
dono no cartão, no estudo e na review, e o veredito sempre postado no pull request (L20).
