# Acesso, fechamento: as regras de auth com um dono só e o caso recusado provado

Trilho: agentes e apps. Fecha o trabalho de acesso das partes 2 e 3 (capacidade 4 da trilha,
`docs/steps/trilhas/agentes-e-apps.md`) e entra depois delas, que mudam os mesmos arquivos.

## A página do fundador

**No fim desta etapa** o trabalho de auth das partes 2 e 3 passa pela revisão que você pediu às
~10h00 de 2026-12-01: "A gente vai fazer um review completo para a gente tirar todos esses patches,
gambiarra, implementação, decisão antiga, e aí sim finalizou auth". As decisões antigas saem na
parte 2; esta etapa não desfaz nenhuma. Nada muda no que uma pessoa vê. Por trás, as unidades
fazem isto:

- duas regras que tinham duas cópias passam a ter uma cada: segurar a sessão até o fim de cancelar ou
  renovar um convite passa a chamar a função que já faz isso no convite de app (U2), e publicar
  confere as conexões com o papel que a admissão leu, sem lê-lo de novo (U3);
- o papel de quem cria a empresa passa a ter um valor só, o da biblioteca de login (U2);
- o registro de fronteiras (`docs/reference/boundaries.md`) ganha duas entradas, as concessões de
  dados e a sessão segura até o fim do comando, e corrige três: o último dono, renovar e cancelar
  um convite, e a porta de dados que nenhum agente chama ainda (U1);
- entram os testes do caso recusado: camada e modelo não abrem a camada `current`, a rodada do lago
  segue levando a tabela quando quem publicou perde a concessão e sai (o app continua), a porta de
  dados recusa quem não é membro, e a Central não tira nem rebaixa o único dono (U4); e o operador cuja sessão sai no
  meio não cancela nem renova um convite (U2).

Ficam com mais de uma cópia, e por quê: o último dono segue recusado em três lugares, a biblioteca,
a saída e a Central, porque juntá-los custa mais do que lê (decisão F1); as duas conferências dos
dados, a das tabelas e a do alcance, releem o papel, porque no envio e na Prévia rodam fora da
admissão, onde quem saiu da empresa é um estado legítimo, e ao publicar a trava da admissão mantém
o papel igual (U3, "O que fica"); os
dois nomes do mesmo consumidor, `builder` e `construtor`, esperam a issue
https://github.com/developmentconexus-ops/conexus/issues/1628.

**O roteiro de uso.** Esta etapa não tem tela. O roteiro é o das partes 2 e 3, refeito no fim desta
etapa na empresa de teste, e tem de dar o mesmo resultado. Dora e Bia são Desenvolvedoras, Caio é
Membro.

1. Dora cria o Projeto Vendas. Em Projetos, Bia não o vê.
2. Em Vendas, na página "Pessoas no Projeto", Dora compartilha com Bia. Bia passa a ver Vendas. Dora
   tenta compartilhar com Caio e lê: "Essa pessoa não constrói apps. Mude o papel dela em Pessoas
   para compartilhar."
3. Dora publica a versão 1 do app de Vendas, que lê `clientes`. O app mostra os clientes. Caio
   abre o endereço e recebe a página de não encontrado.
4. Em "Quem usa o app", Bia põe Caio com o papel Vendedor. No Início de Caio aparece "Seus apps"
   com Vendas, e ele abre o app como Vendedor.
5. Você abre Projetos e vê Vendas sem que ninguém o tenha compartilhado com você.
6. Dora envia à Prévia a versão 2, que também lê `notas`. A Prévia mostra as notas. O app publicado
   continua na versão 1 e não alcança `notas`.
7. Dora publica a versão 2. O app publicado passa a mostrar as notas.
8. Dora publica a versão 3, sem `notas`. Quando a publicação responde, o app publicado já não
   alcança `notas`, salvo nas duas exceções escritas na parte 3 (os limites 3 e 4 dela).

Os passos 1 a 5 são o roteiro da parte 2, e os passos 3 e 6 a 8 o da parte 3. O "não alcança" dos
passos 6 e 8 não aparece na tela: são os testes dos critérios 9 e 10 da parte 3.

**O que você faz, e quando.** No começo: aprova esta página. No fim: o roteiro acima, que só
confere que nada mudou.

**A visão.** "O Hub é de quem prepara a empresa e de quem monta; o app é de quem o usa"
(`VISION.md:40`). Esta etapa não muda quem entra onde.

**Fica de fora.**
- O agente real lendo dados pela sua permissão (caso 1 do laboratório). Hoje nenhum agente lê dados
  da empresa no `main`, então não há caminho a testar. Vai com a etapa 3 do lago, na issue
  https://github.com/developmentconexus-ops/conexus/issues/1622.
- A cópia de um dado do lago ou da Prévia para uma tabela do app (casos 10 e 11). É limite que
  você aceitou no cartão da parte 3 (~12h45 de 2026-12-01, item 3), na issue
  https://github.com/developmentconexus-ops/conexus/issues/1623.
- O papel do app aplicado pelo banco, um login por papel (caso 5). Não é limite aceito: o cartão da
  parte 3 o põe em "Fica de fora, e por quê", e o login do publicado que ela cria é o passo para
  lá.
- As issues `next-card` abertas de acesso, papéis, convites e entrada do app. Esta etapa leva só
  uma parte de uma delas: o comentário de `publish-check.ts` longe da sua função, o segundo
  comentário do item 1 da issue
  https://github.com/developmentconexus-ops/conexus/issues/827, na U3. As do pedido de publicação
  (752, 753, 755, 756, 758 e 763) saem com a parte 2, que apaga o pedido na sua U2.
  As já resolvidas no `main` o firstmate fecha. A triagem, issue a issue, foi entregue ao
  firstmate; as que ela não fecha ficam abertas como estão.

**As decisões suas nesta etapa.** Nenhuma. Esta etapa não desfaz nenhuma decisão sua. As escolhas
técnicas estão em "As decisões do firstmate".

## As unidades

| Grupo | Unidade | O que entrega | Pastas | Guia além do de código | Depende de |
| --- | --- | --- | --- | --- | --- |
| G1 | U1 | O registro: concessões (B4), sessão segura (B5), último dono (B6), porta de dados sem leitor (C3), renovar e cancelar (C5), o comentário vencido de `model.ts` (C4; o de `publish-check.ts` é da U3) | `docs/reference/boundaries.md`, `knowledge/lakehouse/overview.md`, `H/access/model.ts` | security | partes 2 e 3 em `main` |
| G1 | U2 | Um dono para a sessão segura (B5) e para o papel do criador (B7): a lista de papéis, `keepOwner` e `beforeLeave` leem `creatorRole` | `H/identity/`, `docs/reference/boundaries.md` (a entrada B5) | security | U1; a U4 para a mutação do critério 11 |
| G1 | U3 | Publicar lê o papel da admissão (C6b) | `H/connectors/publish-check.ts`, `H/apps/live.ts` | security | U2 |
| G1 | U4 | O caso recusado das concessões, do último dono na Central, da rodada do lago e da porta de dados | testes de `H/copies/`, `H/apps/`, `H/access/`, `H/identity/`; `scripts/server-test-seconds.json` | testing | U1 |

`H` = `apps/server/src/hub`. Um grupo, um pull request, um commit por unidade (delivery L9: abaixo
do L2 um grupo não se divide). A U4 não toca arquivo das outras e pode ser construída ao lado delas,
mas é um builder só.

**Orçamento de código alterado, estimado, sem medida.** U1: 1 linha de código e cerca de 75 de
documento. U2: 16. U3: 20. U4: 0 (só testes). Total: perto de 45 linhas de código.

**As citações** são do `main` em `1ecd2b351`. As partes 2 e 3 movem linhas em `H/identity/`,
`H/apps/live.ts` e `docs/reference/boundaries.md`. Cada unidade diz o que elas mudam ali, e o
builder relê cada linha na base.

## Os critérios de aceite

| # | Unidade | Critério, observável de fora, com a recusa | Teste que o prova | Nível |
| --- | --- | --- | --- | --- |
| 1 | U1 | `boundaries.md` tem a entrada das concessões de dados, com as linhas da biblioteca, a peça feita à mão, o porquê e os testes que a fixam; `npm run docs` passa | `npm run docs` e leitura do revisor | must |
| 2 | U1 | A entrada do último dono nomeia os três lugares que recusam o único dono, por que são três, e para cada um o teste que o fixa (critério 10 para a Central) | leitura do revisor | must |
| 3 | U1 | As entradas de renovar e cancelar e do e-mail do convite dizem que o Hub serve só ao operador e citam só testes que existem, e `knowledge/lakehouse/overview.md` não diz mais que o contrato de dados serve uma leitura viva | `npm run docs`; `git grep -n 'invitation-lifecycle' -- docs/reference knowledge scripts` vazio (o de `scripts` depois da U4) | must |
| 4 | U2 | O operador cuja sessão é apagada enquanto o cancelamento ou a renovação de um convite espera recebe 401 `SESSION_REQUIRED`, e o convite fica como estava | `H/operations/owner-invitation.test.ts`, "o operador cuja sessão sai no meio não cancela nem renova" | must |
| 5 | U2 | Para cada papel, os papéis que Pessoas oferece (`mayInviteAs`) são exatamente os que a biblioteca aceita no convite desse papel | `H/identity/invitations.test.ts`, "os papéis oferecidos são os que a biblioteca aceita, papel a papel" | must |
| 6 | U3 | O membro tirado da empresa enquanto a publicação espera recebe 404, e a versão publicada não muda. É a guarda da trava que torna válido o papel da prova; a U3 é refatoração e não muda o que se vê, e o tipo (`by: PersonSpeaker`, sem `undefined`) prova o resto | `H/apps/publish.test.ts`, "tirado no meio da publicação: 404 e o publicado fica"; `npm run typecheck` | must |
| 7 | U4 | Bia com a camada `tratado` inteira, com uma tabela de `tratado`, com a camada `negocio` ou com um modelo não vê a tabela `current` na lista de Dados nem envia versão que a lê (`NOT_IN_ROLE`); com a camada `negocio` ou um modelo, a ligação segue fechada para ela | `H/copies/lake-list.test.ts`, "tratado e negocio não abrem a camada current" | must |
| 8 | U4 | Pela porta do Hub (sem rota: a rodada é interna), Dora publica um app que lê `notas`; tirada a concessão dela, e depois tirada Dora da empresa, o plano da rodada do lago ainda leva `notas` para o app | `H/apps/publications.test.ts`, "quem publicou perde a tabela e sai: a rodada segue levando a tabela" | must |
| 9 | U4 | Pela porta do contrato (sem rota: `main.ts:75` não a liga), a porta de dados rejeita com a falha `NOT_FOUND` quem não é membro da empresa, em cada consumidor | `H/access/conformance.test.ts`, "quem não é membro não passa da admissão, em cada consumidor" | must |
| 10 | U4 | O operador da Central que tira ou rebaixa o único dono recebe 409 `LAST_OWNER`, e o dono fica | `H/identity/memberships-central.test.ts`, "Central: o único dono não sai nem perde o papel" | must |
| 11 | U2 | A regra do criador tem um valor só: com `creatorRole` trocado à mão, o convite (critério 5), a Central (critério 10) e sair pelo `leave` (`memberships.test.ts:180`) mudam juntos; e `git grep -nE "['\"]owner['\"]" -- apps/server/src/hub/identity/admission.ts apps/server/src/hub/identity/memberships.ts apps/server/src/hub/identity/member-hooks.ts` sai vazio (hoje: `admission.ts:15`, `memberships.ts:242,245`, `member-hooks.ts:32`) | a mutação do passo 4 da U2; o `git grep` | must |
| 12 | U1, U2 | `boundaries.md` tem a entrada da sessão segura até o commit, com a linha da biblioteca, `holdSession` como a peça feita à mão e os seus chamadores (o convite de app; e cancelar e renovar, com o teste do critério 4, desde a U2), e o porquê; `npm run docs` passa | `npm run docs` e leitura do revisor | must |

## A matriz de estados

Nenhuma tela muda. Nenhum campo de contrato entra ou sai.

## A tabela de falhas

| Gravação ou comando, da etapa ou da biblioteca | Duas vezes ao mesmo tempo | Recusada no meio | Uma dependência fora | O que o processo imprime | Critérios |
| --- | --- | --- | --- | --- | --- |
| Cancelar ou renovar convite (Central), já existente | a trava da empresa ordena (`lockCompany`, `invitation-management.ts:41`) | sessão apagada no meio: 401 `SESSION_REQUIRED`, nada gravado | banco fora: 503 de sempre | a linha de log do pedido, por código | 4 |
| Publicar versão, já existente | a trava do app ordena, como hoje | membro tirado no meio: 404, nada gravado | banco fora: 503 de sempre | `APP_VERSION_PUBLISHED` só no aceito | 6 |

A etapa não cria gravação nova.

## A tabela de referência

| Peça | `main` | Referência | Veredito | Prova | Unidade e arquivo |
| --- | --- | --- | --- | --- | --- |
| Concessões de dados por pessoa, grupo e empresa (B4) | `access.data_grant` (`H/access/tables.ts:39-133`), lida por `reachOfOn` (`H/access/granted-reach.ts:61-84`) | `better-auth@1.7.28`: `team` e `teamMember` (`dist/plugins/organization/organization.mjs:584-662`), papel dinâmico `organizationRole` (`:663-675`), `authorize` (`dist/plugins/access/access.mjs:47-58`) | remendo: a biblioteca não guarda concessão por instância de recurso | better-auth 1.7.28: `team` só tem `name, memberCount, organizationId, createdAt, updatedAt`; `teamMember` só `teamId, userId, membershipKey, createdAt`; `authorize` recebe só `{recurso: ações}`, nunca o id de uma ligação ou tabela; o membro tem um papel só | U1, `boundaries.md` (entrada nova) |
| Segurar a sessão até o commit (B5) | duas cópias: `holdSession` (`H/identity/session.ts:78-94`) e `admittedInvitation` (`H/identity/invitation-management.ts:42-53`) | `better-auth@1.7.28` `getSession` (`dist/api/routes/session.mjs:12,155`, `findSession` no adaptador da biblioteca) | remendo, já com um dono: a cópia vira chamada | better-auth 1.7.28: `getSession` lê a sessão fora da transação do chamador e nada nativo segura a linha até o commit; critérios 4 e 12 | U1, `boundaries.md` (entrada nova); U2, `invitation-management.ts` |
| O único dono não sai (B6) | a biblioteca, `beforeLeave` (`H/identity/member-hooks.ts:107-113`) e `keepOwner` (`H/identity/memberships.ts:238-248`) | `better-auth@1.7.28` `crud-members.mjs:194-198` (tirar), `:284-298` (papel), `:417-425` (sair) | remendo, já registrado; o registro passa a nomear os três lugares | better-auth 1.7.28: sair não roda gancho de organização (`crud-members.mjs:404-434`) e a Central não é membro (`:178`); `boundaries.md:189-212` | U1, `boundaries.md:189-212` |
| O papel do criador (B7) | `const CREATOR: Role = 'owner'` (`H/identity/admission.ts:15`, lido em `:37-40`); o literal `'owner'` em `keepOwner` (`H/identity/memberships.ts:242,245`) e `OWNER` em `beforeLeave` (`H/identity/member-hooks.ts:32,107-108`), que espelham a contagem da biblioteca | `better-auth@1.7.28` opção `creatorRole` (`crud-invites.mjs:101,126`, `crud-org.mjs:83`, `crud-members.mjs:194,284,417`) | nativo: `creatorRole` explícito em `ORGANIZATION`, lido por `rolesGivenBy`, `keepOwner` e `beforeLeave` | critérios 5 e 11 | U2, `organization.ts`, `admission.ts`, `memberships.ts`, `member-hooks.ts` |
| Ler a sessão sem cache (C6a) | `query: { disableCookieCache: true }` (`H/identity/session.ts:21`) | `better-auth@1.7.28` `session.mjs:50` | nativo, fica | é a exigência do leitor no ponto de leitura e não depende de `cookieCache: { enabled: false }` (`H/identity/auth.ts:256`) continuar assim | fica de fora |
| O papel de quem publica (C6b) | `ungrantedBy` relê `speakerOf` e guarda `undefined` dentro de `commandAs` (`H/connectors/publish-check.ts:43-44`); `checkData` (`H/apps/data-check.ts:81-88`) e `askedReach` (`H/apps/data-reach.ts:58-59`, chamada por `refuseUnreached` em `H/apps/live.ts:102`) fazem o mesmo e ficam (ver U3) | o próprio `main`: `commandAs` entrega a prova com o papel (`H/identity/member-doors.ts:43-51`), e `publishAppVersion` segura a linha do membro (`locks: true`, `H/identity/actions.ts:55`) | embrulhado: o papel vem da prova da admissão sobre `auth.member` | critério 6 e o tipo | U3, `publish-check.ts`, `live.ts` |
| A porta de dados dos agentes sem leitor (C3) | `main.ts:75` omite `data` e `access`; nada chama `tools.open`, então `/api/tool-connector-calls` responde `NOT_DECLARED` (`H/connectors/tool-door.ts:29-68`, rota em `routes.ts:169-171`) | delivery L1; `docs/steps/trilhas/dados.md:98,255-262` dá a porta à etapa 3 do lago | embrulhado: o contrato da L1 fica, registrado; juntar `'builder'` e `'construtor'` (`H/access/model.ts:36-37`) pede issue `contrato` | `git grep principalFor` fora de testes: só `principal.ts` e `public.ts` | U1, `boundaries.md`, `overview.md` |
| Concessão de camada e de modelo (seção 6 da revisão) | `FOLD` (`granted-reach.ts:41-58`) | regra do Conexus sobre a mesma tabela da linha B4 | embrulhado | critério 7 | U4, `lake-list.test.ts` |
| O último dono pela Central (B6) | `keepOwner` (`H/identity/memberships.ts:238-248`), sem teste: `git grep LAST_OWNER` só acha `memberships.ts:247`, `hub-api` e um teste da web | `better-auth@1.7.28` conta os donos só nos endpoints de membro (`crud-members.mjs:194-198,284-298`) | remendo, já registrado | better-auth 1.7.28: a Central não é membro (`crud-members.mjs:178`); critério 10 | U4, `memberships-central.test.ts` |
| A rodada segue com quem publicou fora | `plannedOf` (`H/apps/publications.ts:59`) não lê concessão | fundador, ~09h20 de 2026-12-01: o app continua | embrulhado | critério 8 | U4, `publications.test.ts` |
| A porta de dados recusa quem não é membro (caso 6) | `createAccess` admite por `readCompany` (`H/access/public.ts:41-50`) | a admissão de `commandAs` e `readAs` sobre `auth.member` | embrulhado | critério 9 | U4, `conformance.test.ts` |

**A medida do transplante.** Nada é trazido.

**A dívida.** Nenhuma nova. Três linhas de seguimento: `checkData` (`H/apps/data-check.ts:81-88`) relê
o papel dentro da publicação, inofensivo pela trava, e some se o envio passar a admitir antes de
conferir os dados; `askedReach` (`H/apps/data-reach.ts:58-59`) relê o papel na mesma publicação,
inofensivo pela mesma trava, e some se todos os chamadores de `reachesAppData` (`H/apps/send.ts:133`,
`H/apps/handoff.ts:74,213`, `H/apps/public.ts:130`, `H/apps/builder-data.ts:46`) passarem a ler dentro
da admissão; os leitores de `creatorRole` da biblioteca em `has-permission.mjs:68-70` e
`permission.mjs:6-7` são relidos se o valor mudar. As issues de fora ficam como estão: https://github.com/developmentconexus-ops/conexus/issues/1619 a 1624.

## As decisões do firstmate

| # | Decisão reversível (delivery L6) | Por quê, com a evidência | Como desfazer |
| --- | --- | --- | --- |
| F1 | B6 segue em três lugares, sem juntar o gancho e `keepOwner`; os dois passam a ler `creatorRole` (U2) | Juntar `beforeLeave` e `keepOwner` pede traduzir `Failure` em `APIError` e abrir uma transação do Hub antes do endpoint de sair (`member-hooks.ts:94-114`), mais leitura sem ganho | um gancho que chama `keepOwner` |
| F2 | B7 em três lugares: `rolesGivenBy`, `keepOwner` e `beforeLeave` leem `ORGANIZATION.creatorRole` (escopo aberto pelo firstmate em 2026-12-01, 04h47Z) | os três espelham a regra de `creatorRole` da biblioteca (`crud-invites.mjs:101,126`, `crud-members.mjs:194,284,417`). `companies.ts:19,94` (o apelido) e `clients.ts:74,191,240` (a Central cria o dono) usam o valor `owner` do tipo `Role`, não a regra do criador, e ficam | voltar os três ao literal `'owner'` |
| F3 | C6a fica | ver a linha da tabela de referência | tirar a opção da chamada |
| F4 | C3: registrar, não apagar | apagar contraria a L1 e voltaria com a etapa 3 do lago | apagar a cadeia de `H/access` e `H/data` |
| F5 | O caso 6 entra como teste da porta, não do agente | a porta é o contrato da L1 e existe; o agente não a chama | o teste sai com a porta |
| F6 | B4 sem o script que imprime os campos | nenhuma entrada de `boundaries.md` leva script; a entrada cita as linhas da biblioteca, que a próxima atualização relê, como as outras | um script em `scripts/` com o seu teste |
| F7 | O critério 10 entra para B6 | a entrada de B6 não pode citar um teste que não existe para `keepOwner` (Prove It Works) | tirar o teste e escrever na entrada que o caminho da Central não tem teste |

## U1 O registro

**Base e modelo.** `main` com as partes 2 e 3 mescladas. Sonnet: texto e uma linha de comentário.

### As linhas da tabela

B4, B5 (a entrada), B6, C3, e C5 e C4 abaixo.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `docs/reference/boundaries.md` | Cria duas entradas (B4, B5), muda três (B6, C5, C3) | revisão |
| `knowledge/lakehouse/overview.md` | Muda `:124-126` | revisão |
| `H/access/model.ts` | Muda o comentário de `:72` | — |

O que as partes 2 e 3 mudam aqui: a U1 da parte 2 cria a entrada de `project_member` e reescreve
as linhas "Why" de `app_invitation` e `app_access` (`boundaries.md:150-151,166-167`). A parte 3 não
toca `boundaries.md` nem `model.ts`.

### As skills e a leitura

`auth-skills:better-auth-best-practices`, `organization-best-practices`; ler
`docs/reference/boundaries.md:1-9` (a forma de uma entrada) antes de escrever.

### A ordem do trabalho

1. **A entrada das concessões (B4).** Critérios: 1.
   - **Arquivos:** muda `docs/reference/boundaries.md`, na seção Better Auth 1.7.28, ao lado da
     entrada de `project_member`.
   - **Referência a seguir:** as três linhas da biblioteca da tabela de referência.
   - **O que entra:** título "Data grants: the Hub's own table, since a library team holds no role
     and a member holds one"; Library line com `organization.mjs:584-662,663-675` e
     `access.mjs:47-58`; Hand-made piece com `access.data_grant` e `reachOfOn`; Why com o teste
     "vence o maior: dois grupos somam, e nada nega" (`H/access/data-grants.test.ts:72`) e
     "cascatas" (`:196`); "When the library changes, reread the team schema and `authorize`".
   - **Pronto quando:** `npm run docs` passa.
2. **A sessão segura até o commit (B5).** Critérios: 12.
   - **Arquivos:** muda `docs/reference/boundaries.md`, na seção Better Auth 1.7.28, logo depois de
     "Every library write joins one Hub transaction".
   - **Referência a seguir:** a linha B5 da tabela de referência.
   - **O que entra:** título "A command holds the person's session until its commit"; Library line
     com `better-auth/dist/api/routes/session.mjs:12,155`: `getSession` lê a sessão fora da
     transação do chamador, e nada nativo segura a linha até o commit; Hand-made piece com
     `holdSession` (`apps/server/src/hub/identity/session.ts`), que lê a linha de `auth.session`
     com `for share` dentro do comando e recusa com `SESSION_REQUIRED`, chamada hoje só pelo
     aceite do convite de app (`projects/app-invitations.ts`); Why com security S8 (serializar com
     a revogação até o commit), e que esse aceite não tem teste próprio da sessão que sai no meio.
     Cancelar e renovar e o teste do critério 4 entram na entrada na U2, passo 2.
   - **Pronto quando:** `npm run docs` passa.
3. **O último dono (B6).** Critérios: 2.
   - **Arquivos:** muda `boundaries.md:189-212`.
   - **O que entra:** uma frase em Hand-made piece: `beforeLeave` recusa o único dono antes de
     liberar o acesso, porque sair não roda gancho (`crud-members.mjs:404-434`) e o gancho
     `hooks.before` roda antes do endpoint; `keepOwner` recusa no caminho da Central; os dois leem
     `ORGANIZATION.creatorRole` (U2), como a biblioteca. No Why, o teste "último dono"
     (`memberships.test.ts:180`), que cobre a biblioteca e `beforeLeave`, e o do critério 10, que
     cobre `keepOwner`.
4. **Renovar e cancelar (C5).** Critérios: 3.
   - **Arquivos:** muda `boundaries.md:328-349` e a frase de `:405`.
   - **O que entra:** a frase de `:338` ("admits current administrators, and the operator on any
     company") passa a dizer que `invitation-management.ts` admite só o operador
     (`admitInvitingOperator`, `invitation-management.ts:54`); o membro cancela com `cancelInvitation` e renova com
     `inviteMember` e `resend: true`. Troca `invitation-lifecycle.test.ts`, que não existe, pelos
     testes que cobrem o caminho: `H/operations/owner-invitation.test.ts:39,93` e
     `H/identity/invitations.test.ts:100,112` ("reenviar" e "convidar de novo depois do prazo").
     Os nomes "de novo: o anterior vencido" e "de novo: o anterior com um id fora de forma" que a
     entrada cita também não existem: a entrada passa a citar os de `:100` e `:112`. Em `:405`, a
     frase "`invitation-lifecycle.test.ts` proves a failed mark permits at-least-once delivery"
     passa a citar o teste que prova isso, achado pelo nome, ou sai.
5. **A porta sem leitor (C3).** Critérios: 3.
   - **Arquivos:** muda `boundaries.md` (uma linha na entrada mais próxima do contrato de dados, ou
     uma entrada curta), `knowledge/lakehouse/overview.md:124-126`.
   - **O que entra:** "No reader since the old harness left (#1523): `main.ts` leaves out `data` and
     `access`, and nothing calls `tools.open`, so `/api/tool-connector-calls` answers `NOT_DECLARED`
     (`connectors/tool-door.ts`) until the lake's step 3 wires both. The two app-data doors without a
     reader, `apps/builder-data.ts:46` and `apps/public.ts:130`, turn `SILENT` into `NOT_FOUND`;
     the lake's step 3 passes them through `reachFailureOf` when it wires them."
     `overview.md` diz que nada chama o contrato hoje. `H/access/model.ts:36-37` não muda: a issue
     `contrato` é do firstmate (texto no relatório da tarefa).
6. **O comentário de `model.ts:72` (C4).** Critérios: nenhum (texto).
   - **O que entra:** "The company's published apps that read a connection." `AppReading` não tem
     responsável.

### Como se prova

`npm run docs`; `git grep -n 'invitation-lifecycle' -- docs/reference knowledge` vazio; a leitura
das entradas B4 e B5 pelo revisor (critérios 1 e 12).

### Parar se

A entrada de `project_member` da parte 2 já disser o que B4 diz: junte as duas e conte no relatório.

## U2 Um dono para a sessão e para o criador

**Base e modelo.** A U1. Sonnet.

### As linhas da tabela

B5 e B7.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `H/identity/invitation-management.ts` | Muda `admittedInvitation` (`:40-53`) | `cancelInvitationCommand`, `renewInvitationCommand` (`:80,115`), `company-routes.ts:166-175` |
| `docs/reference/boundaries.md` | Muda a entrada B5 que a U1 criou | revisão |
| `H/identity/organization.ts` | Muda `ORGANIZATION` (`:23`) | `auth.ts:57,166,274` |
| `H/identity/admission.ts` | Apaga `CREATOR` (`:15`); muda `rolesGivenBy` (`:37-40`) | `mayInviteAs` (`:315`), `memberships.ts:80` |
| `H/identity/memberships.ts` | Muda `keepOwner` (`:238-248`) | `removable` (`:258`), a troca de papel (`:317`) |
| `H/identity/member-hooks.ts` | Apaga `OWNER` (`:32`); muda `beforeLeave` (`:107-108`) | `auth.ts` (`hooks.before` de `leave`) |

O que as partes 2 e 3 mudam aqui: a parte 2 lê `admission.ts` e muda `roles.ts`, `actions.ts`,
`companies.ts`, mas não `rolesGivenBy` nem `invitation-management.ts`. Em `member-hooks.ts` ela
mexe na saída (`:39-130`, a corrida do seu critério 32 em `:125-126`) e em `memberships.ts` num
comentário (`:158`), movendo linhas; a contagem de donos de `beforeLeave` e `keepOwner` fica. A
parte 3 não toca `H/identity/`.

### Os contratos que a unidade cria

Nenhum contrato novo. `ORGANIZATION.creatorRole` passa a ter o tipo `'owner'` (`'owner' as const
satisfies Role`), para `rolesGivenBy`, `keepOwner` e `beforeLeave` o compararem com `Role` e com
o texto do papel gravado.

### As skills e a leitura

`auth-skills:better-auth-best-practices`, `organization-best-practices`,
`pstack:typescript-best-practices`.

### A ordem do trabalho

1. **O teste da sessão, verde no `main`.** Critérios: 4.
   - **Arquivos:** muda `H/operations/owner-invitation.test.ts`.
   - **Referência a seguir:** `withOwnerLock` e `queued` (`platform/test-database.ts`), como em
     `H/identity/admission-race.test.ts:8-30`.
   - **Testes:** o operador Ana pede `DELETE` e depois `PUT` no convite; sob `withOwnerLock`, a
     sessão dela é apagada (`delete from auth.session where token = $1`) enquanto o pedido espera;
     solto, o pedido responde 401 `SESSION_REQUIRED`, e o convite segue `pending` com a mesma
     revisão. A corrida do `PUT` pede uma sessão nova de Ana, entrando de novo.
   - **Pronto quando:** verde no `main`, antes da troca.
2. **A cópia vira chamada (B5).** Critérios: 4 e 12.
   - **O que sai:** as linhas `:42-53` de `invitation-management.ts`.
   - **O que entra:** `await holdSession(tx, { sessionToken: input.sessionToken, personId:
     input.person.id })`, importado de `./session.ts`; os imports que ficarem sem uso saem.
   - **O registro:** na entrada B5 de `boundaries.md` (U1), cancelar e renovar
     (`identity/invitation-management.ts`) passam a chamadores, e o Why cita o teste do passo 1,
     "o operador cuja sessão sai no meio não cancela nem renova". Critério 12.
   - **Mutações à mão:** tirar a chamada a `holdSession`: o teste do passo 1 fica vermelho.
3. **O criador da biblioteca (B7).** Critérios: 5.
   - **O que entra:** `creatorRole: 'owner'` em `ORGANIZATION`; `rolesGivenBy` compara com
     `ORGANIZATION.creatorRole` e filtra por ele; `CREATOR` sai.
   - **Testes:** em `invitations.test.ts`, para cada papel com `invite`, ler `mayInviteAs` em
     `GET /api/companies/:id` e convidar com cada papel de `FIXED_ROLES`; o conjunto aceito é igual
     ao oferecido. Os casos de `companies.test.ts:70,82` e `invitations.test.ts:83` ficam.
   - **Mutações à mão:** `creatorRole: 'admin'` com `rolesGivenBy` voltando ao literal `'owner'`:
     o teste novo fica vermelho.
4. **A contagem de donos lê o criador (B7).** Critérios: 11.
   - **Arquivos:** muda `H/identity/memberships.ts` e `H/identity/member-hooks.ts`.
   - **O que sai:** o literal `'owner'` em `keepOwner` (`memberships.ts:242,245`); `const OWNER`
     (`member-hooks.ts:32`).
   - **O que entra:** `keepOwner` compara `input.leaving` e `input.next` com
     `ORGANIZATION.creatorRole` e conta `eq(member.role, ORGANIZATION.creatorRole)`; `beforeLeave`
     filtra por `ORGANIZATION.creatorRole` (`member-hooks.ts:107-108`). O código `LEFT` fica.
   - **Testes:** nenhum novo; ficam o critério 10 (U4), "último dono" (`memberships.test.ts:180`) e
     o critério 5.
   - **Mutações à mão:** só `creatorRole: 'admin'` em `ORGANIZATION`, e o critério 5 fica verde
     (oferta e biblioteca andam juntas). Para `keepOwner`: o critério 10 fica vermelho (a Central
     tira o único dono); com `keepOwner` no literal ele ficaria verde. Para `beforeLeave`: em
     `memberships.test.ts:180` a primeira asserção, o `leave` do único dono (`:186`), fica vermelha
     (ele sai com 200); com `beforeLeave` no literal ela passa, e o teste só cai depois, em `remove`
     (`:188`), pela biblioteca. Anote qual asserção caiu. Rode depois da U4, que cria o critério 10.
   - **Pronto quando:** o `git grep` do critério 11 sai vazio.

### Como se prova

Os testes dos critérios 4, 5, 10 e `memberships.test.ts:180`; o `git grep` do critério 11;
`npm run typecheck`.

### Parar se

O pedido não espera na trava no passo 1 (por exemplo, a sessão é lida antes da transação): pare e
diga em que linha a sessão é lida.

## U3 Publicar lê o papel da admissão

**Base e modelo.** A U2. Sonnet.

### As linhas da tabela

C6b.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `H/connectors/publish-check.ts` | Muda `UngrantedBy` e `ungrantedBy` (`:10-23,35-44`), e o comentário `:25-29`; sobe `refusedByRole` (`:30-33`) para antes dele, sem mudá-la | `H/connectors/public.ts:140` |
| `H/apps/live.ts` | Muda `Ungranted` (`:29-41`) e `PublishInput` (`:43-48`); `refuseUnreached` (`:74-104`), `publishIn` (`:107-140`) e `publishVersion` (`:152-162`) passam o `PersonSpeaker` | `main.ts:203`; `H/apps/public.ts:47` reexporta os dois tipos |

O que as partes 2 e 3 mudam aqui: a U2 da parte 2 apaga `H/requests/`, o outro chamador de
`ungranted` e o único leitor de `CloseRequests` com `PublishInput`. A U3 da parte 3 reescreve
`refuseUnreached` e `publishVersion` (tira `present` e a leitura do catálogo, e `publishIn` volta a
receber `PublishInput`); a U4 da parte 3 chama `convergePublished` depois do comando em
`publishVersion`. `commandAs`, a chamada a `ungranted`, a chamada a `checkData` e a chamada a
`askedReach` ficam.

**O que fica, e por quê.** `checkData` (`H/apps/data-check.ts:81-88`) também relê `speakerOf` e
guarda `undefined`. Fica: o envio a chama numa leitura fora da admissão (`H/apps/send.ts:127-131`,
`database.read`, antes de `commandAs`), onde quem saiu da empresa é um estado legítimo. Na
publicação ela repete, na mesma transação, uma leitura que a trava mantém igual.
`askedReach` (`H/apps/data-reach.ts:58-59`), que `refuseUnreached` chama na publicação
(`H/apps/live.ts:102`), também relê `speakerOf` e guarda `undefined`, e fica pela mesma razão: o
outro chamador, `reachesAppData` (`H/apps/data-reach.ts:103-115`), lê numa leitura própria, fora da
admissão, no envio, na Prévia e nas leituras dos agentes. Na publicação a trava a mantém igual.

### Os contratos que a unidade cria

- `UngrantedBy` e `Ungranted` recebem `by: PersonSpeaker` (de `H/identity/may-use.ts`) em vez de
  `by: PersonId`. O ramo `speaker === undefined` (`publish-check.ts:43-44`) sai.
- `PublishInput.by` passa a ser `PersonSpeaker`. Onde `by` serve de id (o Registro, `publishedBy`,
  o log `APP_VERSION_PUBLISHED`, `checkData`), lê-se `by.personId`.
- `publishVersion` troca `async (tx) =>` por `async (tx, proof) =>` em `commandAs` e monta
  `personOf(proof.personId, proof.role)`.

### As skills e a leitura

`pstack:typescript-best-practices`.

### A ordem do trabalho

1. **O teste, verde no `main`.** Critérios: 6.
   - **Arquivos:** muda `H/apps/publish.test.ts`.
   - **Testes:** sob `withOwnerLock`, apagar a linha de um administrador em `auth.member` enquanto
     o pedido de publicar dele espera na admissão (`for share` de `roleOf`, `admission.ts:190-204`);
     solto, 404, e o ponteiro publicado não muda. Um administrador, como em
     `identity/admission-race.test.ts`, porque não tem linha em `project_member`: só a trava do
     membro o segura. Um Desenvolvedor também é segurado pela sua linha em `project_member`, que a
     parte 2 trava ao publicar (`holdRow`, `H/projects/hosts.ts`, já guardada por
     `H/apps/send-races.test.ts`), e com ele a mutação do passo 2 sobrevive.
2. **O papel vem da prova (C6b).** Critérios: 6.
   - **O que entra:** os contratos acima; o comentário `:25-29` passa a dizer que a versão
     publicada lê o que a sua versão declara (parte 3), não "as who published it", e fica em cima
     de `ungrantedBy`, a função que ele descreve; `refusedByRole` sobe para antes dele (issue
     https://github.com/developmentconexus-ops/conexus/issues/827, item 1).
   - **Mutações à mão:** `locks: false` em `publishAppVersion` (`actions.ts:55`): o teste fica
     vermelho. Ele guarda a trava que torna válido o papel da prova. A troca em si não muda o que
     se vê: o `npm run typecheck` sem `undefined` em `by` é a sua prova.

### Parar se

Se `commandAs` não entregar o papel na prova, pare.

## U4 O caso recusado

**Base e modelo.** A U1. Sonnet.

### As linhas da tabela

As três linhas de teste da tabela de referência.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `H/copies/lake-list.test.ts` | Cria um caso | — |
| `H/apps/publications.test.ts` | Cria um caso | — |
| `H/access/conformance.test.ts` | Cria um caso; `Scenario`, `released`, `pedidos` e `SCENARIOS` saem para `test-consumers.ts` | — |
| `H/access/test-consumers.ts` | Cria, com os cenários de `conformance.test.ts`, sem mudar o conteúdo | `conformance.test.ts` |
| `H/identity/memberships-central.test.ts` | Cria um caso | — |
| `scripts/server-test-seconds.json` | Apaga a chave de `invitation-lifecycle.test.ts` (`:131`), arquivo que não existe | `scripts/server-shards.test.ts:87,110,146` |

O que as partes 2 e 3 mudam aqui: a parte 2 reescreve um comentário de `memberships.ts` (`:158`)
e move linhas, sem tocar `keepOwner`. A U3 da parte 2 faz o envio pedir `project: ['read']`
(`sendBuilderVersion`, `H/identity/actions.ts`): só envia quem está no Projeto, e o Membro não
entra em nenhum (`H/identity/roles.ts`). Ela também deixa `conformance.test.ts` em 299 das 300
linhas que o Biome aceita (code C77). A U2 da parte 3 dá a `PlannedDataset` o campo `reader` e
muda `publications.test.ts:42-49`.

### As skills e a leitura

`pstack:typescript-best-practices`; `docs/guides/testing.md`.

### A ordem do trabalho

1. **Camada e modelo.** Critérios: 7.
   - **Testes:** como em `lake-list.test.ts:167-220`, mas Bia é Desenvolvedora com o Projeto
     compartilhado, como na página: sem o Projeto, o envio dela não passa da admissão e não chega a
     `NOT_IN_ROLE`. Bia com `tratado: { kind: 'LAYER' }`
     não lista `sankhya_notas`; com `tratado: { kind: 'TABLES', tables: [notas.id] }`, idem; com
     `negocio: { kind: 'LAYER' }`, idem; com `negocio: { kind: 'MODELS' }` sobre um modelo criado
     por SQL do dono, idem. Em cada caso, o envio de uma versão que lê `notas` responde
     `NOT_IN_ROLE`. Nos dois de `negocio`, `usesOn` (`H/access/test-grants.ts:40`) mostra a
     ligação fechada.
   - **Mutações à mão:** `layer === 'current'` vira `true` em `granted-reach.ts:52`, depois em
     `:55`; `TREATMENT_MODEL` passa a ligar `currentLayer` (`:57`). Cada uma deixa o teste vermelho.
2. **A rodada segue.** Critérios: 8.
   - **Testes:** Dora, Desenvolvedora com o Projeto compartilhado e a concessão de `notas`, publica
     a versão que lê `notas`; Ana tira a concessão dela, depois tira Dora;
     `publicationsOf` ainda planeja `notas` para o app.
   - **Mutações à mão:** `plannedOf` filtrado por `mayReadTables` de quem publicou: vermelho. A
     mutação pede ler `app.publishedBy` na linha de `plannedOf`, que hoje não o seleciona; são
     poucas linhas, só para a mutação.
   - **A forma:** o caso confere a linha do plano da base. Sem a parte 3 é `{ projectId, dataset }`;
     com ela, `{ projectId, dataset, reader }` e `reader = app_<id>_pub`. A que entrar depois no
     `main` ajusta este caso, como ajusta `publications.test.ts:42-49`.
3. **A porta recusa quem não é membro.** Critérios: 9.
   - **Arquivos:** `Scenario`, `released`, `pedidos` e `SCENARIOS` passam, sem mudar, de
     `conformance.test.ts` para `H/access/test-consumers.ts`, ao lado de `test-grants.ts`; o teste
     novo fica em `conformance.test.ts`, que sem isso passa das 300 linhas.
   - **Testes:** para cada consumidor da porta, o contexto do cenário com `personId` de uma pessoa
     sem linha em `auth.member` (`personOn`, `H/identity/test-hub.ts:229`); a chamada à porta
     rejeita com a falha `NOT_FOUND`.
   - **Mutações à mão:** em `createAccess` (`H/access/public.ts:43`), trocar `readAs` por uma
     leitura sem admissão com papel `member`: vermelho.

4. **O último dono pela Central.** Critérios: 10.
   - **Testes:** em `memberships-central.test.ts`, como o caso de `:8`: o operador tira o único
     dono, e depois o rebaixa a administrador; cada pedido responde 409 `LAST_OWNER`, e o dono fica
     com o papel.
   - **Mutações à mão:** `keepOwner` (`memberships.ts:238-248`) volta logo no começo: vermelho.
5. **A chave do arquivo que não existe.** Critérios: 3.
   - **O que sai:** `"src/hub/identity/invitation-lifecycle.test.ts": 7.2` de
     `scripts/server-test-seconds.json:131`.
   - **Pronto quando:** `node --test scripts/server-shards.test.ts` passa e
     `git grep -n invitation-lifecycle -- scripts docs/reference knowledge` não acha nada.

### Parar se

Não houver como criar um modelo de tratamento num teste sem a rota do tratamento: deixe o caso
`MODELS` de fora e diga por quê.

## G1 O ponto de conferência

Depois da U4: `npm run typecheck`, `npm run docs`, e os testes das unidades:
`node --test` em `owner-invitation.test.ts`, `invitations.test.ts`, `companies.test.ts`,
`publish.test.ts`, `lake-list.test.ts`, `publications.test.ts`, `conformance.test.ts`,
`memberships-central.test.ts`, `memberships.test.ts`, `scripts/server-shards.test.ts`. A suíte
inteira é da CI.
