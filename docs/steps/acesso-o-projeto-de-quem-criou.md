# Acesso, parte 2: o Projeto é de quem o criou, e o app publicado é de quem está na lista

Trilho: agentes e apps. Identidade e Projetos são pastas da Plataforma, que não é trilha (delivery
L1), e a L1 só diz para onde vai um defeito dela. Esta etapa é produto e serve à capacidade 4 da
trilha, "As pessoas do app e o vendedor" (`docs/steps/trilhas/agentes-e-apps.md`). O firstmate
confirma a trilha.

## A página do fundador

**No fim desta etapa** o Projeto é de quem o criou. Você e os administradores veem todos. Outro
Desenvolvedor só entra num Projeto quando quem o criou, você ou um administrador o compartilha com
ele. O Membro não vê Projeto nenhum. Ele acha em "Seus apps" os apps em cuja lista está e abre cada
um com o papel que a lista diz. Quem está no Projeto põe e tira pessoas dessa lista (sua resposta
"1. Sim", ~10h40).

**O roteiro de uso.** Na empresa de teste: Dora e Bia são Desenvolvedoras, Caio é Membro.

1. Dora cria o Projeto Vendas. Em Projetos, Bia não o vê.
2. Em Vendas, na página "Pessoas no Projeto", Dora compartilha com Bia. Bia passa a ver Vendas. Dora
   tenta compartilhar com Caio e lê: "Essa pessoa não constrói apps. Mude o papel dela em Pessoas
   para compartilhar."
3. Dora publica o app. Caio abre o endereço e recebe a página de não encontrado.
4. Em "Quem usa o app", Bia põe Caio com o papel Vendedor. No Início de Caio aparece "Seus apps"
   com Vendas, e ele abre o app como Vendedor.
5. Você abre Projetos e vê Vendas sem que ninguém o tenha compartilhado com você.

**O que você faz, e quando.** No fim: faz o roteiro, diz o que viu e aprova os textos das telas
(lista em "Os textos das telas").

**A visão.** "O Hub é de quem prepara a empresa e de quem monta; o app é de quem o usa"
(`VISION.md:40`) e "quem entra nele é convidado pela empresa" (`VISION.md:70`). Suas palavras de
~10h15: "Os admins e os owners podem ver esse projeto. E aí, só se o desenvolvedor compartilhar com
outra pessoa [...] para os membros conseguirem acessar esse aplicativo, eles teriam que estar com
acesso dentro do aplicativo".

**O que você decidiu.** Às ~12h45 você aprovou o cartão com as recomendações ("2. Cartao sia suas
recomendacoes") e deu ao firstmate a aprovação final:
- a tabela nova `projects.project_member`, com as permissões de banco abaixo (regra D11);
- o pedido de publicação sai;
- o papel de quem usa o app fica na lista, e quem já usava entra com todos os papéis;
- compartilham e tiram do Projeto só quem o criou, você e os administradores;
- a lista da empresa, "Quem usa os apps" em Pessoas, fica só sua e dos administradores;
- os textos das telas desta página.

**As permissões da tabela nova (regra D11).** O login das rotas da empresa (`hub_company`) lê, grava
e apaga as linhas (`SELECT, INSERT, DELETE`, como `projects.conversation` e `access.data_grant`,
`database-grants.sql:490,202`). Ganha também `UPDATE` numa coluna só, `granted_at`, que nenhum
comando escreve: o Postgres exige isso para travar a linha (`FOR SHARE`, critério 11), como já é
feito em `auth.member` (`database-grants.sql:257`). A linha some sozinha quando o Projeto é apagado
ou quando a pessoa sai da empresa. Um time do Better Auth por Projeto ficou de fora: pôr alguém no
time pede a permissão de mudar membros (`member: update`), que o Desenvolvedor não tem.

**O que esta etapa desfaz de decisões suas.**
- O pacote de ~10h00, na parte "todo Dev em todo Projeto": o Desenvolvedor passa a entrar só nos
  Projetos que criou ou que compartilharam com ele. Quem sustenta são as suas palavras de ~10h15
  acima, que vieram depois e substituem essa parte.
- O item 6 de ~04h10 ("membro sem papel abre o app e vê o que o app abre a todos"): o membro fora
  da lista deixa de abrir o app. Na lista e sem papel, ele continua vendo o que o app abre a todos.
  Sustentam as palavras de ~10h15.
- O item 5 de ~04h10 ("o papel sai da tela Quem usa o app para dentro do app [...] a tela fica para
  convidar quem é de fora"): o papel fica na tela até o cartão do SDK, e a tela passa a receber
  também membros da empresa (sua resposta "1. Sim" de ~10h40 e o "papel na lista" de ~12h45).
- O item 4 de ~04h10 ("o membro deixa de ter todos os papéis no publicado"), só para quem já usava
  o app: ele fica com todos os papéis, como hoje, até alguém escolher um papel para ele na lista.
  Quem entra na lista depois desta etapa entra com um papel ou sem nenhum, como o item 4 diz.
- A etapa 18, B (só dono e administrador mexem na lista): desfeita pela sua resposta "1. Sim" de
  ~10h40.
- A etapa 18, B2 ("o membro vê quem usa o app, sem mudar"). O Membro não entra mais em Projeto
  nenhum (pacote de ~10h00, "Membro só usa apps"), e o Projeto só se abre para quem está nele.
  "Quem usa o app" passa a ser visto e mudado só por quem está no Projeto, você e os
  administradores. A lista da empresa mostra o nome de todo Projeto que tem gente de fora; aberta a
  todos, mostraria a outro Desenvolvedor o nome de um Projeto que não foi compartilhado com ele.
- A etapa 24.3.4, no pedido de publicação aprovado ali: o pedido sai, porque com o Membro fora dos
  Projetos ninguém mais chega a ele (hoje quem já publica recebe "Você já pode publicar sem pedir.",
  `H/requests/requests.ts:103`). Volta, com cartão, se você quiser "Desenvolvedor pede,
  Administrador aprova".
- A etapa C, na lista "Quem passa a ler pelo app, se você publicar", que só aparecia a quem decidia
  um pedido: sai com o pedido. Quem lê pelo app passa a ser quem está na lista de "Quem usa o app",
  escolhido pessoa a pessoa, e o que cada app lê continua em Acessos, aba "Por sistema e dado"
  ("Apps que leem"). Os pedidos e os avisos de pedido já gravados também saem; as decisões já
  tomadas continuam no Registro.

**O que muda para quem já usa.** Ninguém mais abre todo app só por ser da empresa. A migração faz
duas coisas:
- dá o Projeto ao Desenvolvedor que já trabalhou nele: enviou ou publicou uma versão, conversou
  com o Construtor ou leu dados pelo Construtor;
- põe na lista de cada app publicado o membro que deixou sinal de uso: leitura de dados pelo app
  gravada no Registro, que conta também a leitura pela Prévia (o Registro não diz qual das duas),
  ou uma sessão ainda guardada no app. Entra também o membro que, antes de entrar na empresa, foi
  convidado para o app de fora. Num app com papéis, cada um entra com todos os papéis, como hoje.
  Quem só abriu a Prévia entra assim também: os dados continuam lidos pela permissão de cada pessoa.

O que a migração não alcança. O Hub não guarda histórico de aberturas, e o Registro só grava as
leituras do app desde a versão 0.24.109 (feita em 2026-11-21); antes disso já havia apps em uso.
Quem usou um app só antes disso, ou só abriu sem ler dado, e não tem mais a sessão guardada, não
aparece: passa a precisar de alguém que o ponha na lista. Quem nunca abriu também. O Projeto sem
sinal de quem o criou fica com você e os administradores, que o compartilham.

**Fica de fora.**
- Compartilhar com um grupo. Só pessoa a pessoa por enquanto. Volta quando uma empresa tiver
  Desenvolvedores demais para compartilhar um a um.
- Passar o Projeto para outro dono. Volta quando um administrador precisar disso.
- Os papéis criados dentro do app pelo SDK. Ainda não há cartão para eles.
- A porta de conversa do Construtor. Hoje ela só existe no Studio de desenvolvimento, sem tela do
  Hub. A etapa que fizer essa porta usa a mesma conferência de Projeto desta.
- O que o laboratório de acesso achou no banco do app publicado. Os casos 4 e 8 vão para uma parte
  3, com cartão próprio, que perde o passo dela em `H/requests/requests.ts` (decidir o pedido),
  porque o pedido sai aqui. O caso 11 (a Prévia copia um dado para uma tabela do app e o publicado
  lê a cópia) não se corrige agora: fica escrito como limite, ligado ao gatilho "Prévia com banco
  próprio", e a análise `conexus-acesso-lab-causa` leva esse limite a você numa pergunta dela.
- O caso 6 do laboratório: a pessoa de fora, convidada para o app, vê pelo app dado do lago. Às
  ~05h00 você disse "Se entrar uma pessoa de outro, ela poderia ver pelo app" e pediu para
  verificar. Fica como está, escrito aqui como limite. Fechar é escolha sua, em outra etapa.

As escolhas técnicas (a migração, onde fica a conferência) estão na tabela "As decisões do
firstmate", cada uma com a razão e como desfazer.

## As unidades

| Grupo | Unidade | O que entrega | Pastas | Guia além do de código | Depende de |
| --- | --- | --- | --- | --- | --- |
| G1 | U1 | A tabela `project_member` e as permissões dela, sem código que a leia | `apps/server/migrations/`, `apps/server/database-grants.sql`, `H/projects/tables.ts`, `docs/reference/boundaries.md` | data | parte 1 em `main` |
| G2 | U2 | O mundo de testes com quem constrói como Desenvolvedor; sai o pedido de publicação, com "quem passa a ler" | testes de `H/`; `H/requests/`, `H/connectors/opens.ts`, `H/projects/app-users.ts`, `H/identity/teams.ts` (`audienceOf`), `H/notifications/`, `packages/hub-api/src/requests.ts`, `request-failures.ts`, `apps/web/src/hub/requests/`, `apps/server/migrations/`, `database-grants.sql`, `docs/architecture.md` | testing, data | U1 |
| G2 | U3 | Papéis, a conferência de Projeto num ponto só, compartilhar e tirar, a recusa da Prévia por alcance num dono só, a migração dos Projetos | `H/identity/`, `H/projects/`, `H/apps/`, `H/connectors/`, `H/conversations/`, `packages/hub-api/`, `apps/edge/` | security | U2 |
| G2 | U4 | O app publicado só para quem está no Projeto ou na lista, com o papel; "Seus apps"; a migração das listas | `H/projects/`, `H/identity/`, `packages/hub-api/`, `apps/server/migrations/` | security | U3 |
| G2 | U5 | As telas: Projetos some para o Membro, Início com "Seus apps", "Pessoas no Projeto", "Quem usa o app" com membros | `apps/web/`, `packages/hub-api/` (`Company.may`, `ProjectPerson.mayRemove`), `H/projects/project-people.ts` e seu teste | design | U4 |

G1 é só a regra D11, num pull request próprio. Todo o resto é G2, um pull request só (L9: abaixo
do L2 um grupo não se divide), um commit por unidade. Assim nenhum `main` fica com o Membro sem
app: a admissão nova (U4) entra junto com os papéis novos (U3).

**Orçamento de código alterado, estimado, sem medida.** U1: 60. U3: 750. U4: 500. U5: 600. Soma: perto
de 1.900 linhas, sem contar a U2, que só remove (perto de 1.400 linhas fora os testes). O L2 fala em cerca
de 4.000, sem testes nem gerados (`docs/guides/delivery.md`, L2).

**As citações** são do `main` em `c36201d0a`. A parte 1 move linhas (por exemplo `actions.ts:35`
vira `:46` e `memberships.ts:295` vira `:296`). O builder relê
cada uma na base.

## Os critérios de aceite

Pessoas dos testes: Ana (dona), Rui (administrador), Dora e Bia (Desenvolvedoras), Caio (Membro),
Eva (de fora da empresa). Vendas é o Projeto que Dora cria.

| # | Unidade | Critério, observável de fora, com a recusa | Teste que o prova | Nível |
| --- | --- | --- | --- | --- |
| 1 | U1 | `projects.project_member` existe com as chaves e as permissões da página do fundador (regra D11). Apagar o Projeto ou tirar a pessoa da empresa apaga a linha | `H/projects/tables.test.ts`, `catalog.test.ts` (instantâneo) | must |
| 2 | U3 | Dora cria Vendas e o vê em `GET .../projects` e `GET .../projects/{id}`. Bia não o vê na lista e recebe 404 no `GET` | `H/projects/project-people.test.ts` "criador vê, outro Dev não" | must |
| 3 | U3 | Toda operação do contrato com `{projectId}` no caminho e com rota Fastify registrada responde 404 a Bia sem compartilhamento, com uma entrada válida. Nas que o papel de Bia tem, o log da recusa diz `NOT_SHARED`; nas outras, o papel recusa antes. Uma operação nova com `{projectId}` entra no teste sem ninguém lembrar | `H/projects/project-doors.test.ts` (enumera `packages/hub-api`) | must |
| 4 | U3 | Ana e Rui veem e abrem Vendas sem linha | `project-people.test.ts` "dono e admin sem linha" | must |
| 5 | U3 | Dora compartilha com Bia (`PUT .../projects/{id}/people/{personId}`), e Bia passa a ver e enviar versão. Bia compartilha com outra Desenvolvedora e recebe 404; Rui compartilha e tira; Dora tira Bia | `project-people.test.ts` "compartilhar e tirar" | must |
| 6 | U3 | Compartilhar com Caio (Membro) recusa com `PROJECT_PERSON_NOT_BUILDER` e a frase "Essa pessoa não constrói apps. Mude o papel dela em Pessoas para compartilhar." | `project-people.test.ts` "Membro recusado"; `apps/web/.../project-people.test.tsx` mostra a frase | must |
| 7 | U3 | Ninguém tira a linha de quem criou, a não ser Ana ou Rui. Bia tentar tirar Dora dá 404, como a admissão faz com uma ação sem direito (`admission.ts:232-233`) | `project-people.test.ts` "criador fica" | must |
| 8 | U3 | Caio não cria, não lista e não abre Projeto: 404 em `POST .../projects`, `GET .../projects` e `GET .../projects/{id}` (a admissão recusa o papel sem a ação com o mesmo não encontrado, S10). As contas de modelo e o sino de Caio continuam | `project-people.test.ts` "Membro fora" | must |
| 9 | U3 | Dora rebaixada a Membro: a chamada seguinte a Vendas dá 404. Promovida de novo, volta a entrar | `project-people.test.ts` "rebaixada" | must |
| 10 | U3 | Bia tirada da empresa e convidada de novo não volta a Vendas | `project-people.test.ts` "sai e volta" | must |
| 11 | U3 | Tirar Bia enquanto ela envia uma versão: depois que a retirada fez commit, nenhum commit final do envio dela acontece | `H/apps/send-races.test.ts` "tirada no meio" | must |
| 12 | U3 | Projeto sem linha nenhuma: só Ana e Rui o veem | `project-people.test.ts` "Projeto antigo" | must |
| 30 | U3 | Bia sem compartilhamento pede o passe da Prévia de Vendas: não encontrado. Bia compartilhada abre a Prévia; tirada, a chamada seguinte do app na Prévia é recusada e a sessão dela na Prévia e no publicado é encerrada | `H/apps/app-handoff.test.ts` "Prévia de quem está no Projeto" | must |
| 31 | U3 | Dora tira Bia enquanto Rui tira Dora, ao mesmo tempo: as duas terminam ou a que perdeu recebe 404, e nenhuma espera até o banco abortar | `H/projects/project-people-races.test.ts` | must |
| 35 | U3 | Caio (Membro), com concessão de toda tabela que o app lê, pede o passe da Prévia de Vendas: não encontrado, antes de qualquer consulta ao banco do app. Dora, com a Prévia aberta, rebaixada a Membro: a chamada seguinte do app na Prévia recusa com `APP_ACCESS_REFUSED` | `H/apps/preview-data.test.ts` "o Membro não entra na Prévia" | must |
| 36 | U3 | A Prévia diz o motivo certo, no passe e em cada chamada (`checkAppCall`, conector do app, aviso de leitura). Bia compartilhada perde uma tabela que o app lê: a chamada seguinte recusa com `APP_DATA_NOT_REACHED`, e a borda mostra "Você não tem acesso a todos os dados que este app usa." e "Peça ao administrador acesso às tabelas que o app lê.", nunca "O Conexus está fora do ar.". Bia com concessão de toda tabela que o app lê, com o banco do app sem responder: `APP_DATABASE_UNAVAILABLE` (503, "O banco do app não respondeu."), nunca a frase de pedir acesso | `H/apps/preview-data.test.ts` "tirada a tabela…" e "sem resposta do banco do app…"; `apps/edge/src/dispatcher.test.ts` (a matriz) | must |
| 13 | U3 | A migração dá a cada Projeto antigo as linhas que os dados de hoje sustentam (decisão F3 do firstmate) | `apps/server/migrations/...project_member_backfill` testado em `H/projects/project-backfill.test.ts` | must |
| 14 | U3 | Bia sem compartilhamento não vê o nome de Vendas em "Quem usa os apps" da empresa nem em "Quem usa o app" | `H/projects/app-access.test.ts` "nomes fechados" | must |
| 15 | U4 | Caio fora da lista abre o app publicado de Vendas: não encontrado | `H/apps/app-access-journey.test.ts` "Membro fora da lista" | must |
| 16 | U4 | Bia põe Caio com o papel Vendedor (`PUT .../access/{personId}`): Caio entra com `{ kind: 'USER', role: 'Vendedor' }` | `app-access-journey.test.ts` "Membro na lista" | must |
| 17 | U4 | App que não declara papel: Caio na lista entra com `role: null` | `app-access-journey.test.ts` "sem papel" | must |
| 18 | U4 | Um papel que a versão publicada deixou de declarar: Caio entra com `role: null`. Vale para membro e para Eva | `app-access-journey.test.ts` "papel não declarado" | must |
| 19 | U4 | Bia tira Caio: a sessão aberta dele é encerrada e a próxima abertura dá não encontrado | `app-access-journey.test.ts` "tirado" | must |
| 20 | U4 | Dora abre o publicado como `BUILDER` sem linha na lista. Bia sem compartilhamento e sem linha: não encontrado. Bia sem compartilhamento e com linha: entra como `USER` com o papel da linha | `app-access-journey.test.ts` "quem está no Projeto" | must |
| 21 | U4 | Eva convidada com papel entra com o papel e não vê Projeto nem Prévia. Sem convite: não encontrado | `H/projects/app-invitations.test.ts` (já existe, muda a expectativa da Prévia) | must |
| 22 | U4 | Bia, fora de Vendas, não põe ninguém na lista de Vendas (404). Dora e Rui põem. App sem publicação: `APP_NOT_PUBLISHED` (já existe, `app-failures.ts:37`) | `H/projects/app-access.test.ts` "quem gerencia a lista" | must |
| 32 | U4 | Dora põe Caio na lista enquanto Ana tira Caio da empresa: depois das duas, Caio não tem linha e não abre o app | `H/projects/app-access-races.test.ts` "pôr e sair" | must |
| 37 | U4 | Eva, de fora, convidada ao app de Vendas como Vendedor; depois Ana a convida à empresa como Membro: o convite do app continua aberto. Eva aceita os dois e abre o publicado com `{ kind: 'USER', role: 'Vendedor' }`. O mesmo com o convite à empresa como Desenvolvedora, com Vendas não compartilhado com ela | `H/projects/app-invitations-company.test.ts` "o convite da empresa deixa os de app abertos" | must |
| 23 | U4 | `GET /api/companies/{companyId}/apps` de Caio lista Vendas depois do critério 16 e não antes, com o endereço | `H/projects/company-apps.test.ts` | must |
| 24 | U4 | A migração põe na lista de cada app publicado o membro com leitura do app gravada (`data.data_read`, `agent = 'APP'`, Prévia ou publicado) ou sessão guardada no endereço publicado. O membro que já tinha linha (convidado de fora antes de entrar na empresa) tem a linha atualizada: sem papel e com todos os papéis. Num app com papéis a linha migrada tem todos os papéis; num app sem papéis, `role = null` (decisão F4). Dono, admin e quem ganhou linha em F3 ficam de fora; a linha de quem é de fora não muda | `H/projects/app-access-backfill.test.ts` | must |
| 34 | U4 | Caio, migrado com todos os papéis, roda num app com papéis uma operação só do papel Gerente, como hoje. Bia escolhe para ele o papel Vendedor: a operação de Gerente passa a dar `ROLE_FORBIDDEN`. Nenhum `PUT` grava uma linha nova com todos os papéis | `app-access-journey.test.ts` "migrado", pela rota pública do app (T5) | must |
| 26 | U5 | Para Caio, a barra da empresa não tem "Projetos", e o Início mostra "Seus apps" com os apps da lista dele. Para Dora, nada muda | `apps/web/.../companies/$companyId/index.test.tsx`, `route.test.tsx` | must |
| 27 | U5 | Em Vendas, "Pessoas no Projeto" lista quem está, marca quem criou, compartilha com quem constrói e tira. Com todos que constroem já dentro, Dora continua tirando (sem "Compartilhar"), e você tira até quem criou. Bia compartilhada vê a lista sem "Compartilhar" nem "Tirar" (`mayRemove` falso em toda linha, `mayShareWith` vazio) | `apps/web/src/hub/projects/project-people.test.tsx`, `H/projects/project-people.test.ts` "todos dentro" | must |
| 33 | U5 | Na página Pessoas, o bloco "Quem usa os apps" aparece só para quem gerencia (dono e admin); para Dora e Caio a página abre sem erro e sem o bloco | `apps/web/src/hub/identity/people.test.tsx` | must |
| 28 | U5 | "Quem usa o app" lista membros e pessoas de fora juntos, com o papel de cada um, e põe um membro pela escolha numa lista, sem e-mail | `apps/web/src/hub/projects/access.test.tsx` | must |
| 29 | U5 | Cada tela nova ou mudada, em 1366 e 390 px, nos dois temas | QA (testing T23, T25) | must |

Os critérios 4 e 21 já valem no `main`. Ficam para pegar regressão. Todos os outros ficam vermelhos
no `main` de hoje.

## A matriz de estados

| Tela | Primeira vez | Vazio | Carregando | Erro | Não encontrado | Sem permissão | Vencido ou recusado |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pessoas no Projeto (nova, item do grupo "O Projeto" da barra) | Só quem criou, marcado | Projeto antigo sem linha: lista vazia com a frase de vazio | Esqueleto da tabela, como "Quem usa o app" | `sentenceOf(error)` | Página de não encontrado (S10) | Quem está no Projeto sem tê-lo criado vê a lista sem "Compartilhar" nem "Tirar". "Tirar" segue o `mayRemove` de cada linha; "Compartilhar" aparece quando `mayShareWith` não está vazio | Compartilhar com Membro: a frase do fundador, junto ao campo |
| Quem usa o app (muda) | Só quem está no Projeto, sem linha | "Publique o app para dar acesso a alguém." (já existe, `access.tsx:287`) | "Carregando quem usa o app…" (já existe, `:241`) | `sentenceOf(error)` | Página de não encontrado | Sai o texto "Só o dono ou um administrador dá ou tira acesso ao app." (`:264`): só chega quem gerencia | "Papel que a versão publicada não tem mais" (já existe, `:124`) |
| Início do Membro (muda) | "Seus apps" com os apps da lista | Frase de vazio nova | Esqueleto da lista | `sentenceOf(error)` | n/a | n/a | n/a |
| Barra da empresa | "Projetos" só quando `may.build` | n/a | n/a | n/a | n/a | Membro: sem o item | n/a |

| Campo de contrato | Quem escreve | Quem lê |
| --- | --- | --- |
| `ProjectPerson.personId`, `name`, `email` | `listProjectPeople` | Pessoas no Projeto |
| `ProjectPerson.creator` | `createProject`, migração F3 | Pessoas no Projeto (marca) |
| `ProjectPerson.mayRemove` (o que o `DELETE` admite para quem lê: verdadeiro para quem pode compartilhar, e na linha de quem criou só para dono e admin; código C26, como `Member.mayRemove`) | `listProjectPeople` | o "Tirar" de cada linha de Pessoas no Projeto |
| `ProjectPeople.mayShareWith[]` (quem constrói e ainda não está; vazio para quem não criou o Projeto e não é dono nem admin, e para quem pode quando todos já estão) | `listProjectPeople` | o seletor e o "Compartilhar" de Pessoas no Projeto |
| `Company.may.build` | `readCompany` (`H/identity/companies.ts:97-116`) | barra da empresa, Início |
| `Company.may.manageCompanyAppAccess` | `readCompany` | página Pessoas (bloco "Quem usa os apps") |
| `CompanyApp.projectId`, `projectName`, `address` | `listCompanyApps` | "Seus apps" do Início |
| `AppAccessList.members` | sai: membros e pessoas de fora vêm juntos em `people` | Quem usa o app |
| `AppAccessList.mayAddMembers[]` | `readProjectAccess` | o seletor de Quem usa o app |
| `AppAccessRow.everyRole` (hoje `packages/hub-api/src/app-access.ts:13`, montado em `H/projects/app-access.ts:132-140`) | migração F4; o `PUT` grava `false` | Quem usa o app ("Todos os papéis, como antes") |

Desenho de caixas e capturas: o builder de U5 segue `docs/reference/screens.md` e as peças de `ui/`
que "Quem usa o app" já usa (`apps/web/src/hub/projects/access.tsx`: `SectionTitle`, a tabela e o
`Dialog` de "Tirar acesso"). "Pessoas no Projeto" é a mesma tabela com outra coluna. Nenhuma peça
nova de `ui/`.

## Os textos das telas

Lidos no caminho que os mostra (`access.tsx`, `projects-block.tsx`, `no-company.tsx`). Só o
primeiro tem a palavra do fundador. Os outros são propostos e ele aprova no fim (roteiro).

| Onde | Texto | Origem |
| --- | --- | --- |
| Recusa ao compartilhar com Membro | "Essa pessoa não constrói apps. Mude o papel dela em Pessoas para compartilhar." | fundador, 2026-12-01 ~10h40 |
| Título do Início do Membro | "Seus apps" | já existe, `apps/web/src/hub/identity/no-company.tsx:19` |
| Item da barra e título | "Pessoas no Projeto" | proposto |
| Botão | "Compartilhar" | proposto |
| Marca de quem criou | "criou o Projeto" | proposto |
| Vazio de Pessoas no Projeto | "Só o dono e os administradores veem este Projeto." | proposto |
| Vazio de "Seus apps" | "Nenhum app ainda. Peça a quem constrói para pôr você na lista do app." | proposto |
| Botão de pôr membro em Quem usa o app | "Dar acesso" (já existe, `access.tsx:231`), com a escolha do membro no lugar do e-mail quando é da empresa | já existe |
| Papel de quem a migração pôs na lista | "Todos os papéis, como antes" | proposto |
| Tirar de Pessoas no Projeto | "Tirar", diálogo "Tirar {nome} do Projeto?", "A próxima ação dele neste Projeto é recusada." | proposto, no tom de `access.tsx:150-156` |
| Recusa ao dar acesso por e-mail a quem já é da empresa (`APP_ACCESS_MEMBER`) | "Esta pessoa já é da empresa." | já existe: a primeira metade de `packages/hub-api/src/people-failures.ts:25`; sai "e usa o app com todos os papéis", que a U4 torna falso |
| Escolha de pessoa em "Pessoas no Projeto" e em "Quem usa o app" | rótulo "Pessoa", marcador "Escolha uma pessoa" | já existe: a coluna "Pessoa" (`access.tsx:29`) e o marcador de `teams.tsx:126` |
| Papel do membro em "Quem usa o app" | rótulo "Papel" | já existe, `invite-fields.tsx:27` |
| Carregando "Pessoas no Projeto" | `role="status"` com o nome "Carregando", sem frase | já existe, `teams.tsx:292` |
| Carregando "Seus apps" | o esqueleto, sem frase | já existe, `projects-block.tsx:14` |
| "Compartilhar" e o "Dar acesso" do membro enquanto gravam | o mesmo texto, com o botão desligado | sem texto novo |
| Confirmar de "Tirar" enquanto grava | "Tirando…" | já existe, `access.tsx:156` |
| "Só o dono ou um administrador dá ou tira acesso ao app." (`access.tsx:264`) e "Só o dono ou um administrador dá ou tira acesso aos apps." (`app-users.tsx:76`) | saem | com a U4, quem lê cada lista também a gerencia, e ninguém mais lê a frase |

## A tabela de falhas

| Gravação ou comando | Duas vezes ao mesmo tempo | Recusada no meio | Uma dependência fora | O que o processo imprime | Critérios |
| --- | --- | --- | --- | --- | --- |
| `shareProject` (insere a linha) | Trava a linha do Projeto (`for update`) antes de tudo; `INSERT ... ON CONFLICT DO NOTHING`: o segundo responde o mesmo 204 | Quem compartilha perde o papel ou a linha: a admissão segura o papel até o commit, e a trava do Projeto ordena com `unshareProject` | Banco fora: 503 `DATABASE_UNAVAILABLE` | `PROJECT_SHARED` com `by`, `projectId`, `personId` | 5, 6 |
| `unshareProject` (apaga a linha e encerra sessões) | Trava a linha do Projeto primeiro: duas retiradas cruzadas se ordenam, sem impasse; o segundo apaga zero linhas ou não alcança mais o Projeto (404) | A pessoa tirada está enviando: o `DELETE` espera o `for share` do commit final dela (S8) | Encerrar sessões depois do commit, como `revokeAccess` (`app-access.ts:257-258`): falha não desfaz a retirada | `PROJECT_UNSHARED` | 5, 7, 11, 30, 31 |
| `createProject` (linha do criador) | A chave de tentativa já existente (`project_company_id_attempt_key_key`) devolve o mesmo Projeto; a linha do criador entra na mesma transação | Criador rebaixado no meio: `commandAs('createProject')` segura o papel até o commit | Banco fora: 503 | `PROJECT_CREATED` (já existe, `H/projects/routes.ts:105`) | 2 |
| Pôr membro na lista (`PUT .../access/{personId}` vira criar ou trocar) | `INSERT ... ON CONFLICT (project_id, person_id) DO UPDATE SET role = excluded.role, every_role = false`: o último vence, os dois respondem 204 | Quem põe é tirado do Projeto no meio: a admissão segura a linha dele. A pessoa posta sai da empresa no meio: o `PUT` lê a linha dela em `auth.member` com `for share` (sem linha, 404), e a saída tira as linhas de novo no `afterRemoveMember` | Banco fora: 503 | `APP_ACCESS_CHANGED` no registro de administração (já existe, `packages/hub-api/src/admin-entries.ts:66`) | 16, 22, 32 |
| Migração F3 e F4 | Roda uma vez, no deploy, em transação (`apps/server/src/platform/migrate.ts`) | Falha desfaz a migração inteira. Toda fonte se junta a `auth.member` e a `projects.project` vivo, então quem saiu e Projeto apagado não abortam o deploy | n/a | a contagem de linhas inseridas, no log da migração | 13, 24, 34 |

## A tabela de referência

| Peça | Hoje no `main` | Referência | Como a referência faz | Veredito | Prova | Decisão | Unidade e arquivo novo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| "Este papel constrói" e "vê todo Projeto" | `project: ['create','delete']`, Membro cria (`H/identity/roles.ts:46,103-108`); `readProjects` sem enunciado (`actions.ts:35`) | `better-auth@1.7.28` `createAccessControl` e `role().authorize` (`dist/plugins/access/access.mjs:45-80`) | Um enunciado por tipo de recurso; o papel autoriza as ações dele | nativo | Critérios 2, 4 e 8 | `project: ['create','delete','read','readAll']`; dono e admin os quatro, Desenvolvedor `create`,`read`, Membro nada | U3, `roles.ts`, `actions.ts` |
| "Esta pessoa está neste Projeto" | não existe | `better-auth@1.7.28` `authorize` (`access.mjs:48-73`) e `hasPermission` (`organization/has-permission.mjs:24-27`); `refs/lowcoder` `81f1134`, `ApplicationServiceImpl.java:96`, `ResourceRole.java:20-22` | O Better Auth autoriza recurso e ações, sem id da instância. O Lowcoder guarda uma tabela de permissão com papel, e o criador é a linha OWNER | remendo: a tabela `projects.project_member` com `creator`, na forma do Lowcoder; o Better Auth não tem permissão por instância | Rodado em `better-auth@1.7.28`: `role({ project: ['read'] }).authorize({ project: { actions: ['read'], projectId: 'outro' } })` devolve `{"success":true}`, o mesmo que sem id, e o recurso `'project:vendas'` é recusado como desconhecido. O time (linha abaixo) não serve: `teamMember` só tem `teamId`, `userId`, `membershipKey` e `createdAt`, sem campos extras (`dist/plugins/organization/organization.mjs:624-660`), e os times já são os grupos das concessões. A entrada em `boundaries.md` vem na U1 | Nosso, mínimo; a regra de quem entra é do fundador (2026-12-01 ~10h15) | U1 tabela, U3 código |
| Time do Better Auth por Projeto | times são os grupos das concessões (`H/access/tables.ts:75-79`) | `better-auth@1.7.28` `addTeamMember` (`organization/routes/crud-team.mjs:633-639`) | Pôr alguém no time pede `member: update`; o teto é `maximumTeams` (`H/identity/organization.ts:52-57`) | nativo, fica de fora | Sem campo para marcar quem criou (`organization.mjs:624-660`) e com a permissão de mudar membros, que o Desenvolvedor não tem | Fica de fora (página do fundador, permissões da tabela nova) | n/a |
| RLS em vez da checagem no código | conversas usam RLS por pessoa (`H/conversations/tables.ts:8-11`) | Postgres 18, política por linha | Protótipo rodado (tabelas de brinquedo, relatório da etapa): a política em `projects.project` esconde a linha de Bia. As tabelas filhas do protótipo não tinham política, então Bia gravou nelas, e a chave estrangeira para um Projeto que ela não vê não a barrou. Fechar por RLS pede política em cada tabela com `project_id`, de sete donos, com o papel repetido em SQL (inferido, não rodado) | nativo, fica de fora | O protótipo do relatório da etapa | Fica de fora: a conferência fica num ponto do código (abaixo) | n/a |
| Recusa da Prévia por alcance | dois mapeamentos à mão em `H/apps/handoff.ts` (passe: todo resultado vira `APP_DATA_NOT_REACHED`; `admitCall`: `APP_ACCESS_REFUSED`), fora de `reachFailureOf` (`H/apps/data-reach.ts`), que o envio usa | o próprio `main`: `reachFailureOf` e `send.ts` | Um mapeamento do alcance para a falha, usado por todo chamador | remendo: nenhuma biblioteca traduz o alcance do Hub numa falha; o dono já existe no Hub e passa a ser o único | `better-auth@1.7.28` só autoriza papel e ação (`dist/plugins/access/access.mjs:45-80`), sem alcance de tabela; critério 36 e as mutações rodadas no relatório da causa | Os dois ramos de `handoff.ts` chamam `reachFailureOf` | U3, `handoff.ts`, contratos, borda |
| Ponto único da conferência | os chamadores de `liveProjectOf` (`H/projects/hosts.ts:171-188`, sem a pessoa) estão em F2; as portas não foram contadas uma a uma; `projects.get`, `list` e `remove` (`projects.ts:249-345`) e `projectIn` da admissão do app (`hosts.ts:117-165`) leem `project` direto | A da linha "Esta pessoa está neste Projeto" | O código que lê a tabela daquela linha, num lugar só | remendo: o código da mesma peça, um predicado só sobre `project_member` | A da linha "Esta pessoa está neste Projeto": `better-auth@1.7.28` não tem permissão por instância; o ponto único é a decisão F2 | Um predicado só, `projectAccess`, em `H/projects/hosts.ts`, usado por `liveProjectOf`, pela lista, por `get`, `remove` e `projectIn` | U3, `hosts.ts` |
| Quem sai da empresa | `beforeRemoveMember` chama `takeAccess` (`H/identity/member-hooks.ts:64,125`; `memberships.ts:295`) | `better-auth@1.7.28` `organizationHooks.beforeRemoveMember` (`crud-members.mjs:211`); chave estrangeira com cascata para `auth.member`, como `access.data_grant` (`H/access/tables.ts:70-74`) e `projects.conversation` (`H/conversations/tables.ts:42-46`) | A cascata do banco apaga as linhas da pessoa que sai | nativo | Critério 1 ("sai da empresa") | Nativo do banco: a cascata apaga `project_member`; nenhum passo novo no gancho | U1 |
| Quem compartilha | n/a | `refs/lowcoder` `81f1134`, `ResourceAction.java:18`, `ApplicationApiServiceImpl.java:413-420`; Budibase `users.ts:123,136`; Appsmith `WorkspaceServiceCEImpl.java:296-350` | Lowcoder: só quem tem o papel de recurso dono gerencia e compartilha o app; o dono pode dar o papel de dono a outro, não verifiquei se há limite. Budibase e Appsmith: qualquer construtor, por workspace | embrulhado: a regra do Hub sobre a tabela `project_member` (linha "Esta pessoa está neste Projeto") | Critérios 5 e 7 | Quem criou mais dono e admin (fundador, 2026-12-01 ~12h45) | U3 |
| Lista de quem usa o app | `projects.app_access` com `role`; linha de membro inerte (`H/projects/app-access.ts:132`; `hosts.ts:154-160`) | Budibase `roles[appId]` (`user.ts:60-81`); Lowcoder linhas `viewer` no mesmo recurso; Mitra perfis por usuário (estudo, `full-study.md:1619`) | Uma linha por pessoa e app, com o papel | embrulhado: reusa a tabela `app_access` do Hub; a linha de membro passa a valer | Critérios 15 a 20 | Reusa `app_access`; a linha de membro passa a valer | U4 |
| Quem gerencia a lista | só `appAccess: manage` (`roles.ts:13`; etapa 18, B) | Budibase e Lowcoder, como na linha "Quem compartilha" | Budibase: qualquer construtor; Lowcoder: só o dono | embrulhado: a conferência de Projeto (`projectAccess`) mais o enunciado `{ project: ['read'] }` do Better Auth; `appAccess: manage` fica só na lista da empresa (`readCompanyAppAccess`, `manageCompanyAppAccess`) | Critério 22 | Quem está no Projeto, mais dono e admin (fundador, 2026-12-01 ~10h40, "1. Sim") | U4 |
| "Seus apps" | só para quem não está em empresa (`no-company.tsx:7-33`; `apps_of_person`, migração `20261028231500_e18_app_grants:23-30`, sem empresa nem papel) | Budibase `filterAppList` (`workspaces.ts:10-25`); vibesdk `apps.userId = me` (`AppService.ts:322`) | A lista de apps filtrada pela pessoa | embrulhado: uma leitura nova sobre `app_access` | Critério 23 | Operação nova `listCompanyApps`, da empresa aberta | U4 |
| Migração de permissão | n/a | `refs/tooljet` `aa67409`, `data-migrations/1720434737529-MigrateCustomGroupToNewUserGroup.ts:127-175`; Appsmith `Migration053`; Factory `resource-migration.ts:240-266` | ToolJet migrou cada nível antigo para a linha nova que dá o mesmo nível; Appsmith pôs políticas em todo app antigo; Factory torna privadas sessões antigas | embrulhado: SQL de migração do Drizzle com a regra F3 e F4 | Critérios 13, 24 e 34; Postgres 18 no relatório da etapa, seções 11 e 12 | Preencher pelas evidências de hoje (F3, F4); como no ToolJet, a linha migrada dá o mesmo nível de hoje: todos os papéis (`every_role`) | U3, U4 (com a coluna) |

**A medida do transplante.** Nada vem do repositório antigo.

**A dívida.**
- `conversations.find` e `conversations.list` (`H/conversations/conversations.ts:115-151`) leem sem
  ação, só com a RLS de dono da conversa. Sem chamador em produção hoje. A etapa da porta do
  Construtor as passa pela conferência.
- A porta de conectores do Construtor (`H/connectors/builder-port.ts:143-150`) admite por papel, sem
  Projeto. Sem chamador em produção. Mesma etapa.
- `data.data_read` não guarda o ambiente (Prévia ou publicado). A migração F4 conta toda leitura
  de app, então quem só abriu a Prévia também entra na lista do publicado. Aceito: os dados
  continuam lidos pela permissão de cada pessoa. A página do fundador diz isso.
- O Registro só grava a leitura do app desde `9d1c84e15` (commit de 2026-11-21, `v0.24.109`; o dia do
  deploy não foi conferido); a tabela nasce
  na migração `20261115071451_data_read`, sem preencher o passado. Quem usou um app só antes disso e
  não tem sessão guardada fica fora da F4. A página do fundador diz isso.
- `every_role` existe só para as linhas migradas e some quando o cartão do SDK decidir os papéis.
- O sino conta aviso antigo de automação sem mostrar linha para ele: o painel deixou de mostrar esses
  avisos com o PR 1523, e nada mais os grava. "Marcar todas como lidas" limpa o número. Volta com a
  caixa de Avisos (`R6`, `docs/steps/trilhas/redesenho.md:53`) ou com o primeiro aviso novo.

## As decisões do firstmate

| # | Decisão reversível | Por quê, com a evidência | Como desfazer |
| --- | --- | --- | --- |
| F1 | Quem compartilha: fundador, ~12h45, quem criou mais dono e admin. `shareProject` e `unshareProject` exigem a linha `creator` ou `project: ['readAll']`. A linha de quem criou só sai por dono ou admin | A frase dele de ~10h15 ("só se o desenvolvedor compartilhar") não dizia se quem recebeu recompartilha; ele escolheu a leitura estrita às ~12h45 | Com a palavra dele: a condição passa a `projectAccess`; o critério 5 inverte o caso de Bia |
| F2 | A conferência de Projeto num predicado só, `projectAccess`, que `liveProjectOf(tx, ids, reader)`, a lista, `get`, `remove` e `projectIn` usam. `reader` é `{ kind: 'PERSON'; proof }` ou `{ kind: 'SYSTEM' }` | Os chamadores de `liveProjectOf` conferem o Projeto (`send.ts:64,104,249`, `app-access.ts:60`, `app-invitation-invite.ts:34`, `grants.ts:23`, `conversations.ts:86`, `hosts.ts:203`); as outras quatro leem `project` direto. O tipo obriga cada chamador a dizer quem lê. RLS foi medida e não fecha sozinha (tabela de referência) | Voltar a assinatura antiga; os testes do critério 3 ficam vermelhos |
| F3 | Migração dos Projetos: quem é Desenvolvedor hoje e construiu no Projeto ganha linha. Evidência de construir: `apps.app_version.sent_by`, `apps.app.published_by`, `projects.conversation` com `agent = 'builder'`, ou `data.data_read` com `agent = 'BUILDER'`. `requests.requested_by` não entra: só o Membro pede (o Desenvolvedor recebe `PUBLISH_REQUEST_NOT_NEEDED`, `requests.ts:103`), e o Membro não ganha linha; isso também deixa a U2 apagar a tabela do pedido antes da F3. Ler dados pelo app publicado não é construir: vai para F4. O criador marcado é quem enviou a versão mais antiga que sobrou, se for Desenvolvedor hoje. Sem evidência, sem linha. Toda fonte se junta a `auth.member` e a Projeto vivo | O criador nunca foi gravado (só no log, `H/projects/routes.ts:105`). Versões antigas são podadas (`send.ts:268-272`), então "a mais antiga que sobrou" é a melhor prova que existe, e pode errar. Dono e admin não precisam de linha | `DELETE FROM projects.project_member WHERE granted_at = <instante da migração>`: as linhas usam `now()`, igual em toda a transação da migração |
| F4 | Migração das listas: membro da empresa que não é dono, admin nem ganhou linha em F3, e que tem `data.data_read` com `agent = 'APP'` no Projeto, ou uma sessão ainda guardada em `apps.app_session` no endereço publicado (`host_label` do Projeto, sem o sufixo da Prévia), ganha linha em `app_access` com `role = null` e `every_role = true` quando a versão publicada declara papéis (num app sem papéis, `role = null` já roda toda operação, `runtime.ts:59-75`, e a marca fica `false`). O membro que já tem linha (convidado de fora antes de entrar na empresa; a linha fica inerte enquanto é membro, `H/identity/member-hooks.ts:42`, e só sai na saída, `app-access.ts:103-108`) também entra, mesmo sem sinal de uso: a linha é atualizada (`on conflict (project_id, person_id) do update set role = null, every_role = excluded.every_role, granted_at = excluded.granted_at`). O papel antigo não serve a ninguém: inerte enquanto ele é membro e apagado se ele sai. Só Projeto vivo com versão publicada. Pessoa de fora não entra na junção com `auth.member`, então a linha dela não muda. Uma instrução só. A admissão devolve `{ kind: 'BUILDER' }` a uma linha com `every_role`, o mesmo valor que todo membro recebe hoje (`H/projects/hosts.ts:155`; `packages/app-contract/src/runtime.ts:54,62`: `BUILDER` passa em toda operação), sem mudar o contrato do app. Escolher um papel no `PUT` grava `every_role = false`; nenhum `PUT` grava `true` | Hoje o membro entra como `BUILDER` e tem todos os papéis; `app_access.role` guarda um papel só (`H/projects/tables.ts:91`), então `role = null` tiraria dele, no dia da mudança, toda operação que pede papel (`runtime.ts:59-65`). Uma coluna explícita é a forma do ToolJet: o nível antigo vira a linha nova que dá o mesmo nível (`1720434737529-...ts:127-175`). Papel em lista (`text[]`) mudaria `CallerAccess` (`packages/app-contract/src/props.ts:9-12`), que vai dentro de cada app publicado. Uma marca dentro de `role` (por exemplo `'*'`) seria um valor escondido numa coluna de nome. Rodado num Postgres 18 (relatório da etapa, seções 11 e 12): a migração insere só os esperados, atualiza a linha antiga do membro num app com papéis (todos os papéis) e num sem papéis (`role = null`, marca `false`), não toca a linha de quem é de fora, a trava `check (not every_role or role is null)` recusa papel junto com todos os papéis, e escolher um papel desliga a marca. Registro: `data_read` de app só desde 2026-11-21; `app_session` sem data, só some por apagamento (`H/apps/handoff.ts:186`, `:334-347`) ou cascata da sessão do Hub, e não quer dizer "aberto agora"; `data_read` não diz se foi Prévia ou publicado (`H/data/tables.ts:34-51`, `H/apps/read-notice.ts:15-37`) | `DELETE FROM projects.app_access WHERE granted_at = <instante da migração> AND (every_role OR role IS NULL)` (`statement_timestamp()` de uma instrução só; o `UPDATE` de papel não muda `granted_at`, então a condição guarda quem já recebeu papel). Apaga também a linha antiga que a F4 atualizou: na regra velha ela era inerte para membro, então o efeito é o mesmo. A coluna sai numa migração nova |
| F5 | Sem `to_kind` na tabela nova | `access.data_grant` usa chave uuid e colunas por tipo (`H/access/tables.ts:39-118`). Uma coluna `to_kind` de um valor só não é essa forma. Quando o grupo vier, a chave muda com ela | Migração nova com a forma de `data_grant` |
| F6 | `readCompanyAccess` passa a `appAccess: manage` e continua só com quem é de fora. U5 só monta o bloco "Quem usa os apps" da página Pessoas (`people.tsx:345`) para quem gerencia. Desfaz parte da B2 da etapa 18, e a página do fundador declara | Hoje mostra a todo membro os nomes dos Projetos com gente de fora (`app-access.ts:263-326`); aberta, mostraria a um Desenvolvedor o nome de um Projeto não compartilhado, contra as palavras de ~10h15 (critério 14). A tela é para tirar alguém de fora de todos os apps. Filtrar a lista pelos Projetos de cada um guardaria mais da B2, mas só o dono e o admin usam "Tirar de todos" | Voltar o enunciado de `readAppAccess` |
| F7 | O Membro perde `request: ['create']`. O pedido sai inteiro na U2 (fundador, ~12h45) | Sem Projeto, não chega ao pedido | Devolver `ASK` ao Membro |
| F8 | Sem pergunta ao Mastra | Nenhuma peça desta etapa é do Mastra: a porta do turno do Construtor só existe no Studio local (`apps/server/src/mastra/studio.ts:14-52`, `HUB_STUDIO=1`) e fica de fora | A etapa da porta do Construtor pergunta |

## U1 A tabela e as permissões dela

**Base e modelo.** `main` depois da fusão da parte 1 (https://github.com/developmentconexus-ops/conexus/pull/1605). Sonnet.

### As linhas da tabela

"Esta pessoa está neste Projeto" e "Quem sai da empresa". Ler `H/projects/tables.ts:81-117`
(`appAccess`, chave composta, cascata, política) e `H/conversations/tables.ts:19-64` (chave
estrangeira para `auth.member`). Ler a migração `20261028231500_e18_app_grants` para a forma dos
`GRANT`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `H/projects/tables.ts` | Cria `projectMember` | ninguém ainda (U3) |
| `apps/server/migrations/` | Cria a migração gerada e a de `GRANT` | `migrate` |
| `apps/server/database-grants.sql` | Muda | `catalog.test.ts` |
| `docs/reference/boundaries.md` | Muda | revisão |

### Os contratos que a unidade cria

Tabela `projects.project_member`:
- `company_id text not null`, `project_id text not null`, `person_id text not null`;
- `creator boolean not null default false`;
- `granted_at timestamptz not null default statement_timestamp()`;
- chave primária `(project_id, person_id)`;
- `(company_id, project_id)` → `projects.project (company_id, id)`, **ao apagar: cascata**;
- `(company_id, person_id)` → `auth.member (organization_id, user_id)`, **ao apagar: cascata**;
- índice único parcial `(project_id) where creator`;
- política `policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY)`.

`GRANT SELECT, INSERT, DELETE ON projects.project_member TO hub_company` e
`GRANT UPDATE (granted_at) ON projects.project_member TO hub_company`, só para a trava `FOR SHARE`
da U3 (aprovado pelo fundador às ~12h45, regra D11; o Postgres recusa `FOR SHARE` sem `UPDATE` numa coluna, prova rodada num Postgres 18
no relatório da etapa;
mesma forma de `auth.member`, migração `20261017040314_company_scope_roles`, linhas 28-33), e a linha
`ALTER TABLE projects.project_member OWNER TO test_owner` em `database-grants.sql`, como as outras.
A (as permissões acima, D11) foi respondida (a) pelo fundador em 2026-12-01 ~12h45.

### As skills e a leitura

Drizzle e Neon (linhas de `docs/reference/stack.md` para `apps/server/migrations/`). Guia data
(D11, D17).

### A ordem do trabalho

1. **A tabela.** Critério 1.
   - **Arquivos:** `H/projects/tables.ts`, a migração gerada pela ferramenta do Drizzle do
     repositório, uma migração SQL de `GRANT`, `database-grants.sql`, `boundaries.md`.
   - **Referência a seguir:** `H/projects/tables.ts:81-117`; `H/conversations/tables.ts:42-46`.
   - **Testes:** `tables.test.ts` (as duas cascatas), `catalog.test.ts`.
   - **Mutações à mão:** tirar a cascata do membro: o caso "sai da empresa" fica vermelho.
   - **Pronto quando:** o instantâneo do catálogo muda só nas linhas da tabela nova.

### Parar se

A ferramenta do Drizzle mexer em outra migração. A chave estrangeira para `auth.member` pedir
`GRANT` em `auth` além dos que já existem (`database-grants.sql:252`). Um caminho da admissão rodar
sob outro login que lê `projects.project` (`hub_hosts`, `hub_app_people`, `database-grants.sql:495-504`)
e precisar ler `project_member`: as permissões voltam ao fundador (D11).

## U2 O mundo de testes e a saída do pedido de publicação

**Base e modelo.** U1. Sonnet.

1. **O mundo de testes.** Sem mudança de comportamento. `companyForVersions`
   (`H/apps/test-versions.ts:23-39`) passa Bruno de `'member'` a `'developer'` (`:28`). Hoje um
   Desenvolvedor constrói em todo Projeto, então os 19 arquivos que usam o ajudante seguem verdes.
   Na U3 o mesmo ajudante passa a compartilhar o Projeto com Bruno pela rota nova (nomeado lá). Os
   outros `'member')` de `H/` (56 no `main`) ficam: servem a quem só precisa existir como membro.
2. **Sai o pedido de publicação, com "quem passa a ler".** Fundador, ~12h45 ("o pedido de
   publicação sai"). Nada fica sem leitor (subtrair antes de somar):
   - **O pedido.** As operações `requestPublish`, `decidePublishRequest` e
     `cancelPublishRequest` com as rotas (`H/requests/` inteiro), as ações `requestPublish`,
     `cancelRequest`, `decideRequest` e o enunciado `request` de `roles.ts`, as falhas de
     `request-failures.ts`, o contrato `packages/hub-api/src/requests.ts` (com `Opens`), o campo
     `publishRequest` do contrato `Project` e o que o preenche (`publishRequestOf` em
     `H/projects/ports.ts`, `project-view.ts` e `main.ts`), `closeRequests` de `publishIn`
     (`H/apps/live.ts`) e de `main.ts`, e a tela (`apps/web/src/hub/requests/`
     inteiro, `RequestPublish` em `publish.tsx`, `RequestLine` em `versions.tsx` e `area.tsx`).
   - **"Quem passa a ler".** O único leitor é a linha do pedido (`request-line.tsx`, `OpensList`):
     saem `H/connectors/opens.ts` e `opens` de `H/connectors/public.ts`, `opensOf` de `main.ts`,
     `appUsersOf` (`H/projects/app-users.ts`) e `audienceOf` (`H/identity/teams.ts`), que só ele
     usa. Fica `apps-reading.ts` ("Apps que leem", em Acessos). O repasse
     `presentUnlessReadsAll` de `H/apps/public.ts` fica sem chamador e é da parte 3 (cartão dela,
     "O raio da mudança").
   - **Os avisos.** `H/notifications/request-notices.ts`, a leitura deles em `notifications.ts`, os
     tipos `REQUEST_OPENED` e `REQUEST_DECIDED` do sino (servidor, contrato e `bell.tsx`), e a
     tabela `notifications.request_notice` com `noticeIndexAndPolicies`, que só ela usa.
   - **O sino fica** (critério 8). Sem tipo com linha no painel, `bell.tsx` perde `Item`, `textOf`,
     `decidedText` e `isRequest`, e o painel diz sempre "Nenhuma notificação.". O número, a releitura
     e "Marcar todas como lidas" ficam: limpam aviso antigo de automação (dívida).
   - **As tabelas.** `drizzle-kit generate` gera uma migração que apaga `request_notice`, depois
     `requests.request` e o esquema `requests`. A primeira linha é `-- contract:` com a palavra do
     fundador. As linhas de `database-grants.sql` das duas tabelas e do esquema saem no mesmo
     commit, como no PR 1562 (`connectors.connector_write`): a regra D11 cobre a permissão que
     entra; a que sai com a tabela vai com a migração que a apaga, com a palavra que tirou o
     pedido. `docs/architecture.md`, "Roll back", ganha "the release without the request to publish
     (`requests.request`, `notifications.request_notice`)" (data D6).
   - **O registro fica.** `PUBLISH_REQUEST_DECIDED` continua em `ADMIN_ENTRY_KINDS`, no contrato
     (`admin-entries.ts`), na trava `admin_entry_kind` e no texto de `admin-text.ts`: imagens do
     `main` gravaram essa linha, e tirar o tipo da trava faria a migração recusar as linhas antigas
     ou apagar o Registro. Nada novo a grava. Teste novo em `H/audit/routes.test.ts`, "a decisão de
     um pedido de publicação gravada antes da saída do pedido continua no registro". Mutação: tirar
     o tipo de `ADMIN_ENTRY_KINDS` e do contrato (o caso fica vermelho).
   - **Os testes que têm metade no pedido** perdem só essa metade: `H/apps/lake-readers.test.ts`
     fica "o app que só lê o lago aparece em Acessos na tabela"; o caso do pedido de
     `H/audit/admin-entry.test.ts` vira "publicar deixa a linha; a publicação recusada no meio não
     deixa linha", sem o ajudante `pedidos`; `H/apps/publish-reach.test.ts:74` sai;
     `H/apps/published-by-migration.test.ts` sai, porque a migração que ele roda de novo lê
     `requests.request` (a migração fica, data D7). Os
     testes só do pedido saem (`H/requests/*.test.ts`, `request-line`, `publish-request`,
     `request-said`, os casos de pedido de `notifications.test.ts` e `isolation-requests.test.ts`).
     `bell.test.tsx` perde os dois casos de frase e toque; os outros trocam o dado por um aviso de
     automação (`AUTOMATION_PAUSED`) e mantêm o que prometem. O caso "sem não lidas" passa a ver
     "Nenhuma notificação." onde via a linha do pedido.
   - Use `git grep -n -E "publishRequest|requestPublish|PublishRequest|RequestPublish|PUBLISH_REQUEST|publish-request|request_notice|requestNotice|noticeRequests|RequestLine|request-failures|REQUEST_OPENED|REQUEST_DECIDED|\bOpens\b|opensOf|requestsOf|appUsersOf|audienceOf" -- apps packages`
     até sobrar só `PUBLISH_REQUEST_DECIDED` do registro e as migrações.

**Pronto quando:** os testes tocados passam. **Parar se:** algum teste fora do pedido só passar
mudando uma asserção.

## U3 Papéis, a conferência de Projeto, compartilhar e a migração dos Projetos

**Base e modelo.** U2. Opus: muda uma assinatura que nove arquivos de quatro donos chamam, e tem as
corridas dos critérios 11 e 31.

### As linhas da tabela

"Este papel constrói", "Esta pessoa está neste Projeto", "Ponto único", "Quem compartilha",
"Migração". Ler `H/projects/hosts.ts:84-188`, `H/identity/admission.ts:60-245` (`MemberProof`,
`roleOf`, `for share`), `H/apps/send.ts:64-113,240-255`, `H/projects/projects.ts:175-345`,
`apps/server/src/platform/database.ts:80` (`CommandTx`, `ReadTx`).

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `H/identity/roles.ts`, `actions.ts`, `companies.ts` | Muda | toda admissão; `readCompany` |
| `H/projects/hosts.ts` (`projectAccess`, `liveProjectOf`, `projectIn`) | Muda | `apps/send.ts`, `apps/app-data.ts`, `apps/app-versions.ts`, `apps/live.ts`, `apps/builder-data.ts`, `projects/app-access.ts`, `projects/app-invitation-invite.ts`, `connectors/grants.ts`, `conversations/conversations.ts`, `projects/projects.ts` |
| `H/projects/project-people.ts` | Cria | `routes.ts` |
| `H/projects/projects.ts` | Muda (lista, `get`, `remove`, criar com a linha) | rotas |
| `H/apps/test-versions.ts` | Muda (compartilha com Bruno) | 19 arquivos de teste |
| `packages/hub-api/src/projects.ts`, `project-failures.ts` | Muda e cria | web, `apps/web/sweep-replies.ts`, `layout-harness` |
| `H/apps/handoff.ts` (passe e `admitCall`) | Muda: a recusa por alcance passa por `reachFailureOf` (`H/apps/data-reach.ts`) | `checkAppCall`, `callAppConnector`, `recordAppRead`, `createAppFrameHandoff` |
| `packages/hub-api/src/apps.ts`, `project-connections.ts` | Muda: as falhas de `createAppFrameHandoff`, `checkAppCall`, `recordAppRead` e `APP_CALL_FAILURES` ganham `APP_DATA_NOT_REACHED` e `APP_DATABASE_UNAVAILABLE` (as linhas já existem em `app-failures.ts`) | a borda, `test-database.ts` (recusa código não declarado) |
| `apps/edge/src/pages.ts`, `dispatch.ts` | Muda: os dois códigos em `PAGES` e em `CHECK_REFUSALS` | o despachante |
| `apps/server/migrations/` | Cria a migração F3 | — |

### Os contratos que a unidade cria

```ts
// H/projects/hosts.ts
export type ProjectReader =
  | { kind: 'PERSON'; proof: MemberProof }
  | { kind: 'SYSTEM' }
/** Whether the reader reaches the live Projeto: the one predicate every door asks. */
export function projectAccess(tx: ReadTx | CommandTx, ids: OfProject, reader: ProjectReader): SQL
export function liveProjectOf(tx: ReadTx | CommandTx, ids: OfProject, reader: ProjectReader)
  : Promise<{ name: string; hostLabel: HostLabel | null } | undefined>
```

- `PERSON` alcança quando `roleAllows(proof.role, { project: ['readAll'] })`, ou quando
  `roleAllows(proof.role, { project: ['read'] })` e há linha em `project_member`. `SYSTEM` alcança
  todo Projeto vivo da empresa.
- A trava vem do tipo da transação, não da prova (`MemberProof` não sabe se a ação trava,
  `admission.ts:66-95`): numa `CommandTx` a linha de `project_member` é lida com `for share`;
  numa `ReadTx` (só leitura, onde `for share` falha), sem trava.
- `undefined` quando o Projeto não existe, está sendo apagado ou a pessoa não o alcança. O log da
  recusa diz `NOT_SHARED`.

Rotas (`packages/hub-api/src/projects.ts`):
- `GET /api/companies/{companyId}/projects/{projectId}/people` → `ProjectPeople { people:
  ProjectPerson[]; mayShareWith: { personId, name, email }[] }`, `ProjectPerson { personId, name,
  email, creator, mayRemove }`. Ação `readProjects`.
- `PUT .../people/{personId}` → 204. Ação nova `shareProject` (`{ project: ['read'] }`, trava).
  Passa só quem tem a linha `creator` ou `project: ['readAll']` (F1); os outros recebem
  `NOT_FOUND`.
  Falhas: `NOT_FOUND`, `PROJECT_PERSON_NOT_BUILDER` (USER, 409, frase do fundador,
  `actionKind: 'NONE'`).
- `DELETE .../people/{personId}` → 204. Mesma ação e a mesma condição do `PUT`. Linha
  de quem criou: só com `project: ['readAll']`; sem, `NOT_FOUND`.
- Os dois travam a linha do Projeto (`for update`) antes de ler a linha de quem age: duas
  mudanças no mesmo Projeto se ordenam (critério 31).
- `ProjectPerson { personId: PersonId; name: string; email: string; creator: boolean }`.

Ações (`H/identity/actions.ts`): `readProjects`, `readAppVersions`, `sendBuilderVersion`,
`readProjectSource` passam a `{ project: ['read'] }`. `useConversations` fica sem enunciado (contas
de modelo e sino); `conversations.open` passa pela conferência no `liveProjectOf`.

Registro em log: `PROJECT_SHARED`, `PROJECT_UNSHARED`, e o motivo `NOT_SHARED` na recusa (S10: só
no log).

O arquivo modelo: `H/projects/app-access.ts` cumpre C21 e C26 nos tipos de leitura. Não é modelo
para C23 (ids sem marca em `takeAccess`).

### As skills e a leitura

Better Auth (`organization-best-practices`, `better-auth-best-practices`) para `roles.ts`; Fastify
para as rotas; Drizzle para a migração. Guia security (S6, S8, S10).

### A ordem do trabalho

1. **Papéis.** Critérios 8, 9.
   - **Arquivos:** `roles.ts` (`ac.project` com quatro ações; dono e admin por extenso, porque o
     espalhamento de `MANAGE_COMPANY` e `BUILD` sobrescreveria; Desenvolvedor `create`, `read`;
     Membro sem `project`), `actions.ts`, comentários de `roles.ts:22-23,44-54` e os "every
     member" de `actions.ts:50-53,63,70,74-75`.
   - **Antes dos papéis novos, sai o que não tem leitor desde o PR 1523** (`3b6bf936e`): as ações
     `manageCompanyMemory`, `readAgents`, `publishAgent` e `manageAgents` e `manageAutomations`
     (`actions.ts:91-99`), os campos `manageAgents`, `manageAutomations`,
     `openConversationNetwork` e `publishUnattendedWrite` de `CompanyMay`
     (`packages/hub-api/src/roles.ts:25-41`, montados em `H/identity/companies.ts:102-115`, lidos
     só por `apps/web/src/platform/test-may.ts`), e os enunciados que só eles usam (`agent`,
     `automation`, `companyMemory` em `roles.ts`). A ação `openConversationNetwork` fica: a rede a
     usa (`apps/server/src/harness/network/store.ts:283`). Prova: `npm run typecheck` e `knip` sem leitor
     sobrando; `test-roles.ts` e `test-may.ts` perdem os campos.
   - **Testes:** `H/identity/one-role.test.ts` e `developer.test.ts`.
   - **Mutações à mão:** devolver `project: ['create']` ao Membro: critério 8 vermelho.
2. **A conferência.** Critérios 2, 3, 4, 9, 12, 14, 30.
   - **O que entra:** `projectAccess` e a nova `liveProjectOf`; cada chamador passa a prova que a
     sua admissão já tem (`commandAs` e `readAs` entregam `MemberProof`). `SYSTEM` só onde não há
     pessoa: liste cada um no relatório do commit. A lista, `get`, `remove` e `projectIn` usam o
     mesmo predicado. `readCompanyAccess` muda aqui (F6).
   - **`admitToApp`** (`hosts.ts:147-165`): a Prévia passa a pedir `projectAccess`. O publicado
     muda na U4, no mesmo pull request. Entre os dois commits, o Membro sem `project: read` não abre
     o publicado: os testes de hoje que o fazem abrir passam a esperar não encontrado na U3 e voltam
     a abrir, pela lista, na U4. Nenhum `main` vê esse estado (G2 é um pull request só).
   - **A recusa por alcance, num dono só** (critério 36). `reachFailureOf` (`H/apps/data-reach.ts`)
     é o único que traduz o alcance em falha, como no envio (`send.ts`). O passe
     (`handoff.ts`, `createHandoff`) e `admitCall` passam a
     `const failure = reachFailureOf(reached); if (failure !== undefined) throw new Failure(failure, …)`;
     sai o `APP_ACCESS_REFUSED` com `reason: 'DATA_NOT_READ'`. Os contratos e a borda da linha do
     raio mudam no mesmo commit; sem a borda, o código novo vira "O Conexus está fora do ar."
     (`dispatch.ts`, `refusal ?? 'EDGE_HUB_UNAVAILABLE'`). Nenhum texto novo: as frases são as de
     `app-failures.ts`.
   - **O Membro na Prévia** (critério 35) não pede código além de `projectAccess` em `admitToApp`:
     o Membro não tem `project: ['read']`. O critério prova que a conferência vem antes de
     `reachesAppData`.
   - **Testes:** `project-people.test.ts`; `project-doors.test.ts` lê as operações de
     `packages/hub-api` com `{projectId}` no caminho, chama cada uma com rota registrada como Bia,
     com uma entrada válida feita por operação, e confere o 404 e o motivo no log. As 10 sem rota
     (conversas, ferramentas, código) ficam numa lista explícita; quando ganharem rota, o teste as
     chama. `app-handoff.test.ts` para o critério 30. `preview-data.test.ts` para os critérios 35 e
     36, com as duas expectativas novas de "tirada a tabela…" (`APP_DATA_NOT_REACHED`) e de "sem
     resposta do banco do app…" (`APP_DATABASE_UNAVAILABLE`, 503); `apps/edge/src/dispatcher.test.ts`
     ganha as duas linhas da matriz.
   - **Mutações à mão do alcance e do Membro:** trocar os dois códigos em `reachFailureOf`
     (critério 36, os dois casos); voltar `APP_ACCESS_REFUSED` em `admitCall` ("tirada a
     tabela…"); voltar o passe a recusar tudo com `APP_DATA_NOT_REACHED` ("sem resposta…"); tirar
     `APP_DATA_NOT_REACHED` de `CHECK_REFUSALS` (a matriz da borda); dar `project: ['read']` ao
     `member` (critério 35).
   - **Mutações à mão:** `projectAccess` ignora o `reader`: critério 3 vermelho (pelas operações que
     o papel de Bia tem). Dono e admin precisam de linha: critério 4. A lista não filtra: critério 2.
     O rebaixado entra: critério 9. A Prévia não pede `projectAccess`: critério 30.
3. **Compartilhar e tirar.** Critérios 5, 6, 7, 10, 30, 31.
   - **Arquivos:** `project-people.ts`, rotas, contrato, `PROJECT_PERSON_NOT_BUILDER`,
     `sweep-replies.ts`, `layout-harness`; `test-versions.ts` compartilha Pedidos com Bruno.
   - **O que entra:** `unshareProject` encerra as sessões da pessoa na Prévia e no app daquele
     Projeto depois do commit, como `revokeAccess` (`app-access.ts:257-258`). `createProject`
     grava a linha `creator = true` na mesma transação.
   - **Mutações à mão:** compartilhar com Membro passa: critério 6. Bia tira Dora: critério 7. Bia
     compartilhada compartilha com outra: critério 5.
     `unshareProject` não encerra sessões: critério 30. Sem a trava do Projeto: critério 31.
4. **A corrida do envio.** Critério 11.
   - **O que entra:** `finish` (`send.ts:247-249`) já readmite com `commandAs` e segura o papel.
     A sua chamada a `liveProjectOf` passa a prova numa `CommandTx`: a linha de `project_member`
     fica presa com `for share` até o commit, e o `DELETE` de `unshareProject` espera. `standing`
     (`send.ts:108`) continua sem trava: ela só para o envio cedo.
   - **Testes:** `send-races.test.ts`. O ajudante `revokedMidway` de `identity/test-races.ts:19-40`
     prende uma linha só e não serve sozinho; siga a forma dele (prender a linha de `project_member`
     de Bia com `withOwnerLock`, conferir que o `finish` espera) em vez de um gancho no código.
   - **Mutações à mão:** tirar o `for share`: critério 11 vermelho.
5. **A migração F3.** Critério 13.
   - **Testes:** `project-backfill.test.ts` planta versões, publicação, conversa do
     Construtor, leitura do Construtor e leitura de app, com uma pessoa que já saiu e um Projeto
     apagado, roda as instruções da migração como `apps/server/src/platform/repair.test.ts:61-80`
     faz, e confere as linhas e o criador.
   - **Mutações à mão:** contar leitura de app como construir: o teste fica vermelho. Tirar a
     junção a `auth.member`: o teste da pessoa que saiu fica vermelho.
6. **Os testes da regra velha** mudam aqui: `H/connectors/app-preview-role.test.ts:61-76`,
   `H/projects/projects.test.ts`, `projects-delete.test.ts:62`, e os que listam o que o Membro
   faz em `H/identity/`. `H/apps/preview-data.test.ts`: Davi é Membro (`world`, `memberOn(…,
   'member')`) e abre a Prévia; passa a Desenvolvedor com Pedidos compartilhado, para os casos de
   concessão continuarem a provar a concessão, e Caio, Membro, entra para o critério 35.
   `H/apps/lake-readers.test.ts` (Dora Membro) é conferido. Os do publicado mudam na U4.
7. **Os textos da regra velha** que esta unidade torna falsos são reescritos no mesmo commit:
   `H/projects/hosts.ts:143-148`, `H/apps/send.ts:59`, `H/apps/public.ts:85-86`,
   `H/identity/memberships.ts:158`, `apps/web/src/hub/projects/about.tsx:13-14`,
   `projects.tsx:16`, `new-project-dialog.tsx:15`, e `docs/explanation/hub-apps.md:70,90-97`.

### Como se prova

Cada critério toca a rota pública (T5) e fica vermelho no `main` de hoje: lá Bia vê todo Projeto
(`actions.ts:35`), e o Membro cria (`roles.ts:103-108`).

### Parar se

- A enumeração do critério 3 achar uma operação com `{projectId}` cujo caminho não chega a
  `projectAccess`.
- Um chamador não tiver prova nem for claramente `SYSTEM`.
- O critério 11 ou o 31 não ficar vermelho ao tirar a trava.
- A migração do Drizzle não rodar as instruções numa transação só (o `now()` do desfazer depende
  disso).

## U4 O app publicado pela lista, "Seus apps" e a migração das listas

**Base e modelo.** U3. Sonnet.

### As linhas da tabela

"Lista de quem usa o app", "Quem gerencia a lista", "Seus apps", "Migração". Ler
`H/projects/hosts.ts:84-165` (`appUserOf`, `admitToApp`), `H/projects/app-access.ts:44-260`,
`H/identity/member-hooks.ts:39-130`.

### Os contratos que a unidade cria

- `admitToApp`, publicado: quem passa em `projectAccess` entra como `BUILDER`. **Toda outra recusa,
  menos a de empresa sendo apagada**, vai à lista (hoje só `OUTSIDER` vai, `hosts.ts:160`): o
  Membro (que a admissão recusa por papel), o Desenvolvedor fora do Projeto e quem é de fora. Com
  linha em `app_access`, entra como `{ kind: 'USER', role }`, com `role` passado por `declared()`
  (`app-access.ts:48-51`): papel não declarado vira `null`. Linha com `every_role` (só as da F4): entra como `{ kind: 'BUILDER' }`, o valor de hoje. Sem linha: a mesma recusa
  `NOT_FOUND` de hoje.
- `PUT .../access/{personId}` (hoje `changeAppAccess`, que recusa sem linha, `app-access.ts:211`)
  passa a criar ou trocar quando a pessoa é membro da empresa. Lê a linha dela em `auth.member` com
  `for share`; sem linha, `NOT_FOUND`. App sem publicação: `APP_NOT_PUBLISHED`. Grava sempre
  `every_role = false` (critério 34). Um convite aberto
  para o e-mail dela naquele Projeto é cancelado na mesma transação. Pessoa de fora continua só pelo
  convite (`checkNotMember` fica, `app-invitation-invite.ts:25`). Quem era de fora, tem linha e
  entra na empresa passa a ter a linha valendo, de propósito.
- Uma migração gerada da U4 dá a `projects.app_access` a coluna `every_role boolean not
  null default false` e a trava `app_access_every_role_check check (not every_role or role is null)`.
  As permissões não mudam (`hub_company` tem `UPDATE` na tabela inteira, `database-grants.sql:471`;
  `hub_invitation` insere sem a coluna, `:472`), e o instantâneo do catálogo, que compara só as
  linhas de `database-grants.sql` (`catalog.test.ts:15-18,103`), não muda. A F4 roda depois dela.
- A saída da empresa tira as linhas de `app_access` também no `afterRemoveMember`
  (`member-hooks.ts:125-126`), depois de apagado o membro: fecha a corrida do critério 32.
- Ações: `readAppAccess` e `manageAppAccess` do Projeto passam a `{ project: ['read'] }` mais a
  conferência. A empresa (`readCompanyAccess`, "Tirar de todos") usa uma ação nova
  `manageCompanyAppAccess` com `{ appAccess: ['manage'] }`.
- `GET /api/companies/{companyId}/apps` → `{ apps: CompanyApp[] }`, `CompanyApp { projectId,
  projectName, address, role: string | null }`. Ação `readCompany`. Lê as linhas da pessoa em
  `app_access` naquela empresa, com Projeto vivo e endereço.
- Os comentários de linha inerte saem: `app-access.ts:46,132`, `tables.ts:81,90`,
  `member-hooks.ts:42`, `memberships.ts:264`.
- **O convite da empresa deixa de cancelar os convites de app** (critério 37). Hoje
  `beforeCreateInvitation` (`H/identity/invitation-hooks.ts`, `cancelOpenOf`) e o convite de dono
  da Central (`invitation-create.ts`) chamam `cancelOpenAppInvitations` para o e-mail, "a member
  using every app" (E1). Com a lista valendo para membro, o convite do app é a entrada dele no app.
  Saem as duas chamadas, o campo `canceled` da Central e o seu laço de log
  (`company-routes.ts`), o método `cancelOpenAppInvitations` da porta `ProjectApps`
  (`H/identity/project-apps.ts`, `projectAppsOf` em `app-access.ts`) e a dependência `apps` dos
  dois. O cancelamento por Projeto continua em `revokeAccess` e no `PUT` de membro. O aceite já
  não confere se a pessoa é membro (`acceptAppInvitationCommand`, `app-invitations.ts`), então
  nada mais muda. Para Dono e Administrador o convite aceito dá uma linha sem uso enquanto eles
  veem todo Projeto; não se cancela por papel, para não escrever de novo quem vê todo Projeto.
- **Os textos da regra velha** desta unidade: `app-invitation-invite.ts:24`,
  a frase de `APP_ACCESS_MEMBER` (`packages/hub-api/src/people-failures.ts:25`, tabela "Os textos
  das telas"), as frases de `access.tsx:263-265` e `app-users.tsx:75-77` com o campo `mayManage`
  dos dois contratos (`packages/hub-api/src/app-access.ts:45,151`), que a U4 deixa sempre
  verdadeiro, `app-invitation-rows.ts:41`, `packages/app-contract/src/props.ts:8`,
  `packages/hub-api/src/app-access.ts:35`, `docs/explanation/hub-apps.md:101,103-104`,
  `docs/explanation/app-contract-and-dispatcher.md:17`, e as linhas "Why" de `app_invitation` e
  `app_access` em `docs/reference/boundaries.md` (`:150-151,166-167`), que se apoiam em E1.

### A ordem do trabalho

1. **A admissão do publicado.** Critérios 15, 16, 17, 18, 20, 21. Mutações: o membro entra sem
   linha (15); só a recusa `OUTSIDER` procura a linha (16); o papel da linha é ignorado (16); a
   admissão devolve o papel não declarado (18); a dona precisa de linha (20).
2. **Quem gerencia a lista e pôr membro.** Critérios 19, 22, 32. Mutações: Bia fora do Projeto põe
   alguém (22); o `PUT` sem `for share` no membro, ou sem a retirada no `afterRemoveMember` (32).
   `revokeAccess` já encerra a sessão (`app-access.ts:258`).
3. **"Seus apps".** Critério 23.
4. **A coluna e a migração F4.** Critérios 24 e 34, testada como na U3. Testes: `tables.test.ts`
   "papel junto com `every_role` é recusado". Mutações: tirar a trava (o caso do papel fica
   vermelho); incluir quem ganhou linha em F3 (24); gravar `every_role = false` na migração (24);
   a F4 mudar a linha de Eva (24); a F4 deixar como está a linha antiga de um membro (24); tirar o filtro de versão publicada (24); contar a
   sessão no endereço da Prévia (24); a admissão ignorar `every_role` (34); o `PUT` não desligar
   `every_role` (34).
5. **O convite da empresa e o de app.** Critério 37. `app-invitations-company.test.ts`, "o
   convite da empresa cancela os de app", passa a "o convite da empresa deixa os de app abertos"
   e segue até o aceite e a abertura com o papel. Mutação: devolver a chamada a
   `cancelOpenAppInvitations` em `cancelOpenOf` (o caso fica vermelho).
6. **Os testes da regra velha:** `app-access.test.ts:62,216`, `app-access-journey.test.ts:165-182`,
   `publish.test.ts:51` passam a esperar a regra nova.

### Parar se

A análise `conexus-acesso-lab-causa` mudar o login do app publicado ou o convidado de fora antes
desta unidade: a admissão é a mesma, mas os testes de leitura podem mudar de expectativa.

## U5 As telas

**Base e modelo.** U4. Sonnet.

- `Company.may.build` em `H/identity/companies.ts:97-116`, no contrato `Company` do hub-api,
  `apps/web/src/platform/test-may.ts` e `test-hub*.tsx`.
- Barra da empresa (`routes/_app/companies/$companyId/route.tsx:33-65`): "Projetos" só com
  `may.build`; o `prefetch` de Projetos (`:28-29`) também.
- Início (`index.tsx:16-26`): `may.build` mostra `ProjectsBlock`; senão "Seus apps" com
  `listCompanyApps`, na forma da lista de `no-company.tsx:19-33`.
- "Pessoas no Projeto": item novo no grupo "O Projeto" (`project-rail.tsx:100-110`), rota nova
  `$projectId_.people.tsx` (entra em `PAGES` do hub-api; rodar `routes/__root.test.tsx`).
  `ProjectPerson` ganha `mayRemove`, que `listProjectPeople` monta com a mesma regra do `takeOut`
  (`H/projects/project-people.ts`); a tela mostra "Tirar" por `mayRemove` e o seletor com
  "Compartilhar" quando `mayShareWith` não está vazio. Nenhum texto novo.
- "Quem usa o app" (`access.tsx:250-294`): uma lista só; o formulário ganha a escolha de membro
  (`mayAddMembers`) ao lado do e-mail. A linha com `everyRole` mostra "Todos os papéis,
  como antes" no lugar do papel; escolher um papel troca.
- Página Pessoas: o bloco "Quem usa os apps" (`apps/web/src/hub/identity/app-users.tsx`, montado em
  `people.tsx:345`) só para quem tem `may.manageCompanyAppAccess` (novo no mesmo objeto `may`).
- Textos: a tabela "Os textos das telas", com rótulos, marcadores e carregando. Nenhum outro; um
  texto que falte para quem usa a tela para a unidade e volta ao cartão.
- Critérios 26 a 29 e 33. QA depois (`conexus-qa`).

## G1 e G2: o ponto de conferência

- **G1:** `catalog.test.ts`, `tables.test.ts`, a migração sobe num banco limpo.
- **G2:** os testes tocados de `H/identity`, `H/projects`, `H/apps`, `H/connectors`; `tool-sets.test.ts`
  não muda (nenhuma ferramenta nova); `depcruise`; o build de declarações de `packages/app`
  (contrato novo); `routes/__root.test.tsx`; telas em 1366 e 390 px, nos dois temas; QA.
