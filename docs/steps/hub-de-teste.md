# O Hub de teste

Trilho: dados

Cartão curto, fora da ordem do roteiro, de plataforma (delivery L1: a plataforma não é trilha). Ocupa
a vaga de Dados só porque nenhuma etapa de Dados está em construção no `main` (`npm run second-card`:
"one card per track"); a marca existe para a verificação `second-card` (`scripts/cli.ts`, `trackOf`).
O estudo fica fora do repositório (delivery L21); a sua tabela de referência está abaixo, com a
unidade de cada linha. Lido no `main` em `8e9b32c69`.

## A página do fundador

**No fim desta etapa** você abre `https://teste.conexus.fun`, entra com a sua conta de teste e usa o
Conexus do `main` de hoje, com banco, lago e apps só de teste. A cada merge no `main` o Hub de teste
recebe a versão nova sozinho. O `hub.conexus.fun` continua na v0.24.137, e a Metal Nobre não vê nada
do teste. A conferência do firstmate e o seu uso de cada etapa passam a acontecer no Hub de teste; a
produção recebe uma versão só quando você mandar.

**O roteiro de uso.**

1. Abra o link de primeiro acesso que o firstmate manda (de `infra/first-person.sh` no Hub de teste),
   crie a senha e entre em `https://teste.conexus.fun`. A Central abre vazia: nenhuma empresa da
   produção está lá.
2. Abra a Central e o Estado do Hub: a versão aparece como `v0.24.138-<n>-g<commit>`, o commit do
   `main` que está no ar. No `hub.conexus.fun`, o Estado do Hub ainda diz `v0.24.137`.
3. Crie uma empresa de teste e um Projeto. O endereço do app aparece como
   `<nome>--<apelido>-test-hub.conexusapp.tech`.
4. Envie a versão de exemplo do app (Configurações) e abra o endereço: o app abre pelo Hub de teste.
   Um app da produção continua abrindo no endereço de sempre.
5. Ligue o lago da empresa de teste: as pilhas nascem na conta AWS de teste, nunca na de laboratório
   da produção.

**O que você faz, e quando.** Antes: cria a conta AWS de teste (você já disse que cria) e, com o
firstmate, dá a palavra para as ações de conta e DNS listadas em "O que o firstmate prepara". No
começo: aprova esta página. No fim: faz o roteiro e diz o que viu.

**O que o firstmate prepara, com a sua palavra** (ações de conta, DNS e segredo, nenhuma em
código):

- No Neon: um projeto novo e vazio para o Hub de teste, na organização do Hub, e uma organização
  "Conexus empresas teste", grátis, com chave própria, para os bancos das empresas de teste.
- No Cloudflare: um túnel com o nome público `teste.conexus.fun` (o registro DNS dele), a regra que
  tira o beacon do Web Analytics desse host, os namespaces `conexus-apps-teste` e
  `conexus-tools-teste`, o serviço VPC do Hub de teste e o app do Access na frente de
  `tools-test-hub.conexusapp.tech`.
- Na AWS de teste: os passos de `docs/how-to/aws-conta-de-laboratorio.md`, com o ambiente `teste`.
- No GitHub: o ambiente `teste`, que só aceita o `main`, com as cinco variáveis da AWS de teste.
- No servidor: `/etc/conexus-teste`, com chaves novas, nunca copiadas da produção.

**A visão.** "Cada etapa termina numa coisa que o fundador usa" continua valendo: o uso passa a ser no
Hub de teste, com o `main` de verdade, sem tocar a empresa que já usa a produção.

**Fica de fora, e por quê.**

- **Um Hub por pull request.** O CI e o `conexus-qa` já sobem um Hub real por pull request com dublês
  (`tests/e2e/live-hub.ts:37-39`). Um Hub de verdade por pull request pediria, a cada um, túnel,
  serviço VPC, namespaces, projeto Neon e uma conta AWS.
- **Cópia dos dados da produção.** O Hub, ao ligar, conserta os apps de cada empresa no banco Neon
  dela (`docs/how-to/hub-company-databases.md:48-52`); uma cópia encontraria as empresas reais.
- **A porta de teste do Construtor (`*--teste`) no Hub de teste.** Ela só serve ao Studio local
  (`config-studio` nunca liga numa instalação); o Construtor não tem tela no Hub.
- **Voltar atrás e Reiniciar no Hub de teste.** O Hub de teste anda só para frente: o próximo merge
  traz o conserto; rodar de novo a execução de um commit não muda nada (`infra/deploy.sh:176-179`).
- **Galho de versão da produção.** Você escolheu `6 b`; o que saiu com a `6 a` está abaixo.

**As suas decisões, já dadas** (2026-12-02, às seis perguntas do estudo; a 4 você mudou no mesmo
dia):

| # | A pergunta | A sua resposta | O que entra |
| --- | --- | --- | --- |
| 1 | Fazer o Hub de teste | "Sim" | Todo este cartão |
| 2 | O endereço | "teste.conexus.fun" | U4 |
| 3 | O endereço dos apps de teste | "sem domini novo, pode ser *-test-hub.conexusapp.tech para não gastar" | U5, U6 |
| 4 | A conta AWS | "É melhor eu criar uma conta AWS então né, se for eu crio agora para facilitar" | U2 |
| 5 | A regra L17 | "Okay" | U1 |
| 6 | Conserto urgente na produção | "b" | Nada: enquanto a produção estiver parada, só "Reiniciar o Hub" e "Voltar atrás" valem |

A sua resposta 3 se afasta da referência: o vibesdk põe cada instalação no seu próprio domínio
(`worker/index.ts:59`, "prod & staging via `CUSTOM_DOMAIN`"; `worker/utils/urls.ts:10-15`). Com o
sufixo no mesmo domínio, o custo vira código, cerca de 200 linhas na U5, e um apelido de empresa
deixa de poder terminar em `-test-hub`, na produção também.

**O que saiu com cada opção que você recusou.**

- Com a `4` antiga ("a mesma conta"): o prefixo de nome por ambiente em `infra/aws/lib/names.ts`,
  `place.ts`, `copy.ts` e `apps/server/src/platform/aws-names.ts`, e a prova de diff zero dele.
  Nenhuma linha deste cartão muda esses arquivos.
- Com a `6 a`: o galho `release/v0.24`, o gancho do runner aceitando esse galho
  (`infra/runner-job-started.sh:20-39`), a Publish nesse galho, o ambiente `production` aceitando o
  galho e "Voltar atrás" aceitando um commit dele (`rollback.yml:71-78`). Nenhuma unidade toca essas
  peças.
- Com a `3 a` (domínio novo) e a `3 b` (`*.teste.conexusapp.tech`, certificado pago): a zona nova e o
  Advanced Certificate Manager.
- Com a `2` alternativa (`teste.hub.conexus.fun`): nada, porque nenhuma linha a usava.

**A sua decisão nova nesta etapa.**

**A. A chave do Cloudflare do Hub de teste.** O Hub de teste publica os apps dele com uma chave do
Cloudflare. A Cloudflare não oferece chave presa a um namespace dos Workers for Platforms: a única
permissão que publica num namespace vale para a conta inteira (fórum da comunidade Cloudflare,
"Workers for Platforms: API token permission scoped to one dispatch namespace"; não achei isso na
documentação oficial). Então a chave do teste conseguiria, por um defeito de código, escrever no
namespace da produção. Exemplo: um defeito que ignorasse `HUB_APPS_NAMESPACE` publicaria um app de
teste em `conexus-apps`.

| Opção | O que é | Custo |
| --- | --- | --- |
| **a** (recomendo) | Mesma conta Cloudflare, chave nova só para o teste, revogável sozinha. A separação é a configuração (`HUB_APPS_NAMESPACE=conexus-apps-teste`, critério 6) | Zero |
| b | Uma segunda conta Cloudflare para o teste | Mais um plano pago dos Workers for Platforms, cerca de US$ 25 por mês (estimativa), e domínio próprio, que você recusou na 3 |

Veredito: nativo nas duas; a (b) é a separação por conta que a Cloudflare oferece. Recomendo (a),
porque você pediu para não gastar e porque o código do Hub lê o namespace de um lugar só
(`apps/server/src/platform/config.ts:183`).

As suas respostas a este cartão: (a preencher pelo firstmate com as suas palavras, a data e o
commit; o arquivo de aprovação leva a linha `Cartão curto "O Hub de teste"
(\`docs/steps/hub-de-teste.md\`) aprovado em AAAA-MM-DD (commit <sha>): "<suas palavras>"`).

## As unidades

| Grupo | Unidade | O que entrega | Pastas | Guia além do de código | Depende de |
| --- | --- | --- | --- | --- | --- |
| G1 | U1 | A L17 nova: a etapa roda em `teste.conexus.fun` e a produção publica só na ordem do fundador | `docs/guides`, `.agents/skills/conexus-scope`, `docs/approvals/metodo.md` | delivery | — |
| G2 | U2 | O papel da Release por ambiente: a conta AWS de teste confia só no ambiente `teste` | `infra/aws/lib`, `infra/aws/test`, `.github/workflows/aws-platform.yml`, `docs/how-to` | security | — |
| G2 | U3 | A versão do Hub de teste: o formato do `git describe` | `packages/hub-api/src`, `apps/server/src/hub/status`, `apps/server/migrations` | data | — |
| G2 | U4 | O Hub de teste no servidor, publicado a cada merge no `main` | `infra`, `.github/workflows`, `scripts`, `docs/how-to`, `docs/decisions` | security | U2, U3 |
| G3 | U5 | O sufixo `-test-hub` no endereço dos apps, no Hub, nas telas e no despachante | `packages/hub-api/src`, `apps/server/src`, `apps/web/src`, `apps/edge/src` | code | U4; e o merge de https://github.com/developmentconexus-ops/conexus/pull/1635 |
| G3 | U6 | A borda de teste: despachante, muro e exemplo no ambiente `teste` | `apps/edge`, `infra`, `.github/workflows`, `scripts` | security | U5 |

Três pull requests: G1 só de documentos de método (delivery L20), que pode entrar qualquer dia; G2;
e G3, que espera a pilha do acesso (https://github.com/developmentconexus-ops/conexus/pull/1618 até
https://github.com/developmentconexus-ops/conexus/pull/1635) porque a U5 cresce sete arquivos que
ela muda (`hosts.ts`, `app-access.ts`, `projects.ts`, `project-view.ts`, `companies.ts`,
`company-routes.ts`, `apps/edge/src/dispatch.ts`). Entre o G2 e o G3, o Hub de teste já funciona;
só os apps dele não abrem.

**Orçamento de código alterado.** U1: 0 (documentos). U2: ~20. U3: ~10 e a migração gerada. U4: ~160
(o workflow novo ~90). U5: ~200. U6: ~60. Total: ~450.

## Os critérios de aceite

| # | Unidade | Critério, observável de fora, com a recusa | Teste que o prova | Nível |
| --- | --- | --- | --- | --- |
| 1 | U1 | A L17 diz que a etapa roda em `teste.conexus.fun` e que publicar é só na ordem do fundador; o guia fica no teto (2.197 de 2.200 palavras) | `npm run docs` | must |
| 2 | U2 | A preparação sem parâmetro novo admite só `repo:<id>:environment:production`; com `GitHubEnvironment=teste` admite só `...:environment:teste` e recusa `production`; outro valor é recusado pelo CloudFormation (`AllowedValues`) | `infra/aws/test/preparation.test.ts`, os dois casos de `releaseAdmits` | must |
| 3 | U2 | `PlatformStack` e `LakeStack` saem iguais, byte a byte, ao `main` | `cdk synth` antes e depois, `diff` vazio, no corpo do pull request; `lake.test.ts` intocado | must |
| 4 | U2 | `aws-platform.yml` usa o ambiente da entrada, `production` quando a Publish chama sem entrada | `scripts/workflows.test.ts`, caso novo | must |
| 5 | U3 | A versão aceita `v0.24.138` e `v0.24.138-379-g8e9b32c`; recusa `v0.24`, `0.24.138-1-gabc1234`, `v0.24.138-teste`; o banco aceita e recusa as mesmas em `hub.starts` | `packages/hub-api/src/status.test.ts` (novo); `apps/server/src/hub/status/status.test.ts`, caso novo de gravação | must |
| 6 | U4 | Com `CONEXUS_ENV=teste`, o Compose lido tem o projeto `conexus-teste`, `HUB_PUBLIC_ORIGIN=https://teste.conexus.fun`, `HUB_APPS_NAMESPACE=conexus-apps-teste` e nenhum caminho em `/etc/conexus/`; sem a variável, sai igual ao do `main` | `scripts/deploy-compose.test.ts`, casos novos | must |
| 7 | U4 | `deploy.sh` com `CONEXUS_ENV=teste` confere os segredos em `/etc/conexus-teste/secrets` e recusa o que falta nomeando esse caminho; `CONEXUS_ENV=outro` recusa antes de qualquer chamada ao Docker | `scripts/deploy.test.ts`, casos novos | must |
| 8 | U4 | `first-person.sh` com `CONEXUS_ENV=teste` procura o Hub do projeto `conexus-teste`, nunca o da produção | `scripts/first-person.test.ts`, caso novo | must |
| 9 | U4 | `publish-teste.yml` roda no push ao `main` que não muda só documentos nem a nota; os trabalhos no runner do servidor usam o ambiente `teste` e `CONEXUS_ENV: teste`; a imagem vai para `conexus-hub-teste:<commit>`; nenhuma tag nem Release nasce | `scripts/workflows.test.ts`, os casos de 213 e 226 reescritos e um novo | must |
| 10 | U4 | A Publish da produção continua igual: mesma ordem de trabalhos, template da mesma máquina, ambiente `production` | `scripts/workflows.test.ts`, casos de hoje intocados nas asserções | must |
| 11 | U4 | No ar: `https://teste.conexus.fun/api/health` responde 200, o Estado do Hub mostra o commit do merge; `hub.conexus.fun` ainda mostra `v0.24.137` | o roteiro, passos 1 e 2, pelo firstmate | should |
| 12 | U5 | Com sufixo `-test-hub`, o endereço é `<rótulo>-test-hub.<domínio>` e o da Prévia `<rótulo>--previa-test-hub.<domínio>`; sem sufixo, o de hoje; o rótulo mais longo com a marca e o sufixo cabe em 63 caracteres | `packages/hub-api/src/address.test.ts`, casos novos; os de hoje intocados | must |
| 13 | U5 | Um apelido que termina em `-test-hub` é recusado como reservado, em toda instalação | `apps/server/src/hub/identity/nickname.test.ts`, caso novo | must |
| 14 | U5 | O despachante com `APPS_LABEL_SUFFIX=-test-hub` abre `a--bcd-test-hub.conexusapp.tech` e a Prévia; responde `APP_NOT_FOUND` a `a--bcd.conexusapp.tech`; o das ferramentas é `tools-test-hub.<domínio>` | `apps/edge/src/dispatcher.test.ts`, `tools.test.ts`, casos novos | must |
| 15 | U5 | As telas de empresa e de Projeto mostram o endereço com o sufixo que o Hub manda | `apps/web/src/hub/projects/new-project.test.tsx`, `identity/welcome.test.tsx`, `identity/company-general.test.tsx`, casos novos | must |
| 16 | U6 | `wrangler deploy --dry-run --env teste` liga `conexus-apps-teste` e `conexus-tools-teste` ao muro `conexus-outbound-teste`, a origem de teste e o serviço VPC de teste; sem `--env`, as ligações de hoje | `scripts/publish-edge.test.ts`, caso novo que lê os dois arquivos | must |
| 17 | U6 | `publish-edge.sh` com `CONEXUS_ENV=teste` lê os arquivos em `/etc/conexus-teste` e passa `--env teste` a toda chamada; o exemplo vai para `conexus-apps-teste` | `scripts/publish-edge.test.ts`, caso novo | must |
| 18 | U6 | No ar: um app do Hub de teste abre em `<nome>--<apelido>-test-hub.conexusapp.tech` pelo despachante de teste; um app da produção continua no despachante da produção | o roteiro, passos 3 e 4, pelo firstmate (teste de plataforma da linha 9 da tabela de referência) | should |

## A matriz de estados

Nenhuma tela nova. Duas telas mudam o que mostram, sem texto novo:

| Tela | O que muda | Código que mostra |
| --- | --- | --- |
| Estado do Hub | No Hub de teste, a versão no formato do `git describe` | `apps/web/src/hub/status/status-page.tsx:51` |
| Nome do Projeto, empresa nova, Geral da empresa | No Hub de teste, o endereço com `-test-hub` | `name-step.tsx:104`, `welcome-company.tsx:88`, `company-general.tsx:31` |

| Campo de contrato | Quem escreve | Quem lê |
| --- | --- | --- |
| `Version` (forma nova) | a imagem (`CONEXUS_VERSION`) | `hub.starts`, o Estado do Hub |
| `CompanyDetail.apps` (`AppsAddress`) | `companies.ts` | as três telas acima |
| `APPS_LABEL_SUFFIX` (borda) | `wrangler.jsonc` | `dispatch.ts`, `dispatcher.ts` |

## A tabela de falhas

| Gravação ou comando | Duas vezes ao mesmo tempo | Recusada no meio | Dependência fora | O que imprime | Critérios |
| --- | --- | --- | --- | --- | --- |
| `publish-teste.yml` num merge | o grupo `hub-teste` deixa uma rodando e a mais nova esperando; as do meio saem (nativo do GitHub) | um trabalho falha: o Hub de teste fica no que estava | GHCR, E2B ou AWS fora: vermelho antes do deploy | o trabalho vermelho | 9 |
| `deploy.sh` com `CONEXUS_ENV=teste` | o mesmo grupo | `migrate` falha: o Hub de teste fica; a imagem nova não sobe (como hoje) | banco de teste fora: `migrate` vermelho | `deploy: …` | 6, 7 |
| `cdk deploy PlatformStack` na conta de teste | o grupo `aws-platform-teste` | CloudFormation volta sozinho (como hoje) | AWS fora: vermelho antes do deploy | o evento do CloudFormation | 2, 4 |
| `wrangler deploy --env teste` | o mesmo grupo | um Worker já publicado fica; os outros ficam no anterior (como hoje, `publish.yml:226-227`) | Cloudflare fora: vermelho | `publishing: …` | 16, 17 |
| A migração do formato da versão | — | uma transação | — | — | 5 |
| `first-person.sh` no teste | dois links, um por chamada (como hoje) | — | banco fora: erro | o link, só no terminal | 8 |

## A tabela de referência

| # | Peça | Arquivo do `main` (`8e9b32c69`) | Referência | Veredito | Prova | Unidade, arquivo novo |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A regra de uso de cada etapa | `docs/guides/delivery.md:108-118` | Render: "A staging service tracks develop, a production service tracks main"; Railway: staging que não alcança a produção (links no estudo) | nativo (método) | `npm run docs` com o texto novo: 2.197 palavras, ok | U1 |
| 2 | A confiança da Release por ambiente | `infra/aws/lib/preparation.ts:144-160` | GitHub OIDC: o `sub` leva `environment:<nome>`; AWS SEC01-BP01, uma conta por ambiente | nativo | `cdk synth`: só `GitHubEnvironment` e o `Fn::Join` mudam na preparação; plataforma e lago iguais | U2 |
| 3 | O ambiente do trabalho da plataforma | `.github/workflows/aws-platform.yml:16-22` | GitHub: `environment` aceita expressão de `inputs` num workflow chamado | nativo | critério 4 | U2 |
| 4 | A versão de uma imagem do `main` | `packages/hub-api/src/status.ts:4-7`; `hub/status/tables.ts:15` | `git describe --tags --match 'v*'`; SemVer, versão de pré-lançamento | nativo | critério 5 | U3, migração nova |
| 5 | Dois projetos Compose num servidor | `infra/compose.yaml:1,40,45,58,61,131-162` | Compose: o `name:` do arquivo de cima vence; interpolação `${VAR:-padrão}` | nativo | `docker compose config` (Compose v5.5.0): a produção sai igual byte a byte; o teste, sem nenhum `/etc/conexus/` | U4, `infra/compose.teste.yaml`, `infra/environment.sh` |
| 6 | O deploy e a primeira pessoa do teste | `infra/deploy.sh:11,101-133`; `infra/first-person.sh:11` | os próprios scripts, com o projeto e a raiz de `environment.sh` | nativo | critérios 7, 8 | U4 |
| 7 | Publicar o teste a cada merge | `.github/workflows/publish.yml:5-8,73-142,197-218`; `infra/runner-job-started.sh:20-39` | GitHub environments com regra de galho; o gancho já aceita push do `main` | nativo | critério 9 | U4, `.github/workflows/publish-teste.yml`, `builder-template.yml` |
| 8 | O login do teste | `apps/server/src/hub/identity/auth.ts:189,207-208,241` | Better Auth 1.7.28: o `baseURL` é origem confiável sozinho (skill `better-auth-security-best-practices`); cookie `__Host-` preso ao host | nativo, nenhuma linha | critério 11 | — |
| 9 | O endereço dos apps de teste | `packages/hub-api/src/address.ts:3-14,128-136,175-177`; `apps/edge/src/dispatch.ts:236-244` | Cloudflare Routes: "`*` matches zero or more of any character", "the most specific route pattern wins"; Universal SSL cobre "first-level subdomains"; vibesdk usa rota com `*` sem ponto (`wrangler.jsonc:212`, `*build-preview.cloudflare.dev/*`); o `main` já faz o mesmo com `*--teste` (`apps/edge-teste/wrangler.jsonc:1-3,11`) | nativo; afasta-se do vibesdk, que usa um domínio por instalação (decisão 3 do fundador) | a especificidade de `*-test-hub.` contra `*.` não está escrita com este exemplo: fecha no teste de plataforma do critério 18 | U5 |
| 10 | O despachante e o muro do teste | `apps/edge/wrangler.jsonc`; `wrangler.outbound.jsonc`; `infra/publish-edge.sh:55-66` | Wrangler 4.151.1 environments: "a new Worker with the name `<top-level-name>-<environment-name>`"; ligações não herdam | nativo | `wrangler deploy --dry-run --env teste`: as ligações de teste; sem `--env`, as de hoje | U6 |
| 11 | O template do Construtor | `packages/agents/src/e2b/name.ts:13-20`; `build-template.ts:8-9` | E2B `name:tag`; a etiqueta já é o commit, "a build never replaces the template production runs" | nativo, sem etiqueta por ambiente | o mesmo commit dá o mesmo template | U4 (só a reutilização) |
| 12 | O banco do Mastra | `docs/how-to/hub-server.md:40-43` (decisão 0010) | `@mastra/pg` 1.38.0: um endereço por instalação | nativo, nenhuma linha | critério 11 | — |

**A medida do transplante.** Nada vem do repositório antigo.

**A dívida.** A Publish e o `publish-teste.yml` repetem o trabalho da imagem (checkout, login, build):
o dono da regra é o `hub.Dockerfile`, e as etiquetas e pacotes diferem.

## As decisões do firstmate

| # | Decisão reversível | Por quê, com a evidência | Como desfazer |
| --- | --- | --- | --- |
| 1 | Uma raiz `CONEXUS_ETC` no `compose.yaml`, e não um override segredo por segredo | Com override, o segredo esquecido fica no da produção em silêncio (prova 2 do estudo); com a raiz, `docker compose config` do teste não tem nenhum `/etc/conexus/` | Voltar os caminhos fixos |
| 2 | `CONEXUS_ENV` com padrão `production` | Publish, Reiniciar, Voltar atrás e `first-person.sh` não mudam; a recusa de valor desconhecido evita cair na produção por erro de digitação | Exigir a variável em todo chamador |
| 3 | O template da E2B por commit, sem etiqueta por ambiente | O nome já é o commit (`name.ts:16-20`); uma etiqueta móvel `teste` perderia a volta | Etiquetar no `publish-teste.yml` |
| 4 | O trabalho do template vira workflow chamado (`builder-template.yml`) pela Publish e pelo teste | Uma regra (a linha `HUB_E2B_TEMPLATE=`) num lugar só (C26); o teste exercita a cada merge a peça que a Publish usa | Voltar o trabalho para dentro da Publish |
| 5 | Muro próprio `conexus-outbound-teste` | Publicar o muro do `main` a cada merge mudaria o Worker da produção | Ligar o teste ao muro da produção |
| 6 | A versão no formato do `git describe` | O Estado do Hub de teste mostra o commit; um nome de versão fixo mentiria | Voltar o regex e a migração |
| 7 | A vaga de Dados | É a única livre no `main` (`second-card` ok); o cartão de dados em estudo espera num rascunho (delivery L5) enquanto este estiver em `docs/steps` | Trocar a linha `Trilho:` |

## U1 A regra L17 no Hub de teste

**Base e modelo.** `main`; Sonnet, documentos.

### As linhas da tabela

Linha 1.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `docs/guides/delivery.md` (L17) | Muda | `testing.md:64`, `hub-server.md:71`, `scripts/check-docs-stack.ts:6`, `scripts/release-note.ts:3` citam a L17; ficam, porque continuam certos |
| `.agents/skills/conexus-scope/SKILL.md:22` | Muda "on the cloud installation" | o passo 1 de todo cartão |
| `docs/approvals/metodo.md` | Cria a entrada | — |

Raio da decisão desfeita (o texto da L17 que veio da `E1` de 2026-11-22, decisão 0081):
`git grep -nE '\bE1\b|cloud installation' -- apps packages docs .agents`. Fora de
`docs/approvals`, só dois acertos falam desta regra: `delivery.md:108` e `conexus-scope/SKILL.md:22`,
os dois desta unidade. `decisions/0017-…:15`, `decisions/0081-…:47` e
`steps/publicar-pelo-merge-da-nota.md` ficam, porque contam o que valeu na época. Os outros `E1` são
decisões diferentes (acesso, desligamento, princípios das telas).

### As skills e a leitura

`conexus-scope`, para a frase do passo 1.

### A ordem do trabalho

1. **A L17.** Critério 1.
   - **Arquivos:** muda `docs/guides/delivery.md`.
   - **O que entra:** "After the merge, the step **must** run on `teste.conexus.fun`, checked there by
     firstmate item by item through the card's use script before the founder is told, then used by
     him through it. His words, date and address go in the card's approval file (L6), and only then
     **may** the next step start, but for the units of L1. Publishing, on his order only, is the merge
     of …". O resto da L17 fica.
   - **Pronto quando:** `npm run docs` passa com 2.197 palavras.
2. **A skill.** Em `conexus-scope/SKILL.md:22`, "on the cloud installation" vira "on the test
   installation"; o corpo fica no teto de 600.
3. **As palavras dele.** Em `docs/approvals/metodo.md`, a entrada "Mudança de método: a L17 vale no
   Hub de teste", com a data 2026-12-02, a pergunta 5 do estudo como estava escrita e a resposta
   "5. Okay", e a decisão `6 b` com as palavras "6. b".

### Como se prova

`npm run docs`; `npm run approval -- --base origin/main` diz que só há documentos.

### Parar se

O guia passar do teto com o texto acima: o texto volta ao firstmate, nunca se corta outra regra.

## U2 O papel da Release por ambiente

**Base e modelo.** `main`; Sonnet.

### As linhas da tabela

Linhas 2 e 3. `infra/aws/lib/preparation.ts:104-127` (a pilha), `:144-160` (`releaseRole`);
`infra/aws/test/preparation.test.ts:19-91`; `.github/workflows/aws-platform.yml:7-22`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `infra/aws/lib/preparation.ts` | Muda | `lib/app.ts:16`; aplicada à mão (`aws-conta-de-laboratorio.md` passo 1) |
| `infra/aws/test/preparation.test.ts` | Muda | — |
| `.github/workflows/aws-platform.yml` | Muda | `publish.yml:190-195`; o `publish-teste.yml` da U4 |
| `scripts/workflows.test.ts` | Muda | — |
| `docs/how-to/aws-conta-de-laboratorio.md` | Muda | — |

### Os contratos que a unidade cria

- Parâmetro `GitHubEnvironment` da `PreparationStack`: `String`, `AllowedValues: ['production',
  'teste']`, `Default: 'production'`. O `sub` passa a ser
  `repo:${repository}:environment:${environment}`.
- Entrada `environment` de `aws-platform.yml` (`workflow_call` e `workflow_dispatch`): `string`,
  padrão `production`; o trabalho usa `environment: ${{ inputs.environment }}` e o grupo
  `aws-platform-${{ inputs.environment }}`.

### As skills e a leitura

`aws-cdk`, `aws-iam` (`docs/reference/stack.md`, linhas de `aws-cdk-lib` e `aws-cdk`).

### A ordem do trabalho

1. **O parâmetro.** Critérios 2, 3.
   - **Referência a seguir:** o próprio `GitHubRepository` (`preparation.ts:107-110`).
   - **Testes:** em `preparation.test.ts`, a confiança passa a
     `repo:{GitHubRepository}:environment:{GitHubEnvironment}`; `releaseAdmits` troca
     `{GitHubEnvironment}` pelo valor do caso; casos: padrão admite `production` e recusa `teste`;
     `teste` admite `teste` e recusa `production`; `AllowedValues` é exatamente os dois.
   - **Mutações à mão:** trocar o padrão para `teste`: o caso do padrão fica vermelho; tirar
     `AllowedValues`: o caso dele fica vermelho.
   - **Pronto quando:** `cdk synth --quiet -o <pasta>` antes e depois; `diff` de `PlatformStack` e
     `LakeStack` vazio, e na preparação só o parâmetro e o `Fn::Join` (o protótipo deste cartão deu
     exatamente isso).
2. **A entrada do workflow.** Critério 4.
   - **Testes:** `workflows.test.ts`, caso novo: o trabalho usa `inputs.environment`, o padrão é
     `production`, e a Publish chama sem entrada.
   - **Mutações à mão:** padrão `teste`: o caso fica vermelho.
3. **O como-fazer.** Em `aws-conta-de-laboratorio.md`, o passo 1 ganha
   `--parameters GitHubEnvironment=teste` para a conta de teste, e o passo 5 o mesmo
   `gh variable set` com `--env teste`, e a regra de galho só `main` (sem `v*`).

### Como se prova

`node --test infra/aws/test/preparation.test.ts`; `node --test scripts/workflows.test.ts`; o `diff`
do `cdk synth`, colado no pull request.

### Parar se

`cdk synth` mudar algo além do parâmetro e do `sub`.

## U3 A versão do Hub de teste

**Base e modelo.** `main`; Sonnet.

### As linhas da tabela

Linha 4. `packages/hub-api/src/status.ts:4-7`; `apps/server/src/hub/status/tables.ts:7-16`;
`store.ts:8-12`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `packages/hub-api/src/status.ts` (`Version`) | Muda | `platform/config.ts:2,162`; `hub/status/status.ts:1`, `store.ts:1`; a tela `status-page.tsx` |
| `apps/server/src/hub/status/tables.ts` | Muda o `check` | — |
| `apps/server/migrations/` | Cria uma | `migrate` |

`infra/releases.sh`, `rollback.yml` e `scripts/release-note.ts` conferem a forma curta por conta
própria e ficam: só a produção os usa.

### Os contratos que a unidade cria

- `Version`: `^v\d+\.\d+\.\d+(-\d+-g[0-9a-f]{7,40})?$`, a saída de `git describe --tags --match
  'v*'` (C27, a entrada vem da imagem).
- `starts_version_format`: o mesmo padrão em SQL.

### As skills e a leitura

`drizzle`, `neon-postgres` (linhas de `stack.md` de `apps/server`); guia de dados, regra da migração.

### A ordem do trabalho

1. **O regex e o check.** Critério 5.
   - **Testes:** `status.test.ts` do hub-api (arquivo novo), aceitos e recusados do critério; `status.test.ts` do
     servidor, `insertStart` com a forma longa grava, e uma forma recusada pelo regex é recusada
     pelo banco também (o `check`, por SQL direto).
   - **Mutações à mão:** tirar o grupo opcional do regex: o caso da forma longa fica vermelho.
   - **Pronto quando:** `npm run generate -w apps/server` (`drizzle-kit generate`, D5) gera uma
     migração que só troca o `check`.

### Como se prova

Os dois testes acima; `migrate` contra o banco local.

### Parar se

A migração gerada mudar outra coisa além do `check`, ou o retrato do catálogo
(`platform/catalog.test.ts`) mudar: volta ao firstmate.

## U4 O Hub de teste no servidor

**Base e modelo.** `main` com U2 e U3; Opus (segurança da publicação, três scripts e dois
workflows).

### As linhas da tabela

Linhas 5, 6, 7, 11. `infra/compose.yaml`, `infra/deploy.sh:11,101-133`, `infra/first-person.sh:11-14`,
`.github/workflows/publish.yml:112-141` (o template), `infra/runner-job-started.sh`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `infra/compose.yaml` | Muda os 17 caminhos para `${CONEXUS_ETC:-/etc/conexus}` | `deploy.sh`, `first-person.sh`; testes `deploy-compose.test.ts`, `deploy-harness.ts` |
| `infra/compose.teste.yaml` | Cria | `environment.sh` |
| `infra/environment.sh` | Cria: o dono de `CONEXUS_ENV` | `deploy.sh`, `first-person.sh`, `publish-edge.sh` (U6) |
| `infra/deploy.sh`, `infra/first-person.sh` | Mudam | `publish.yml`, `restart.yml`, `rollback.yml`, `publish-teste.yml` |
| `.github/workflows/publish-teste.yml` | Cria | — |
| `.github/workflows/builder-template.yml` | Cria | `publish.yml` (o trabalho `template`), `publish-teste.yml` |
| `.github/workflows/publish.yml` | Muda só o trabalho `template` | — |
| `scripts/workflows.test.ts`, `deploy.test.ts`, `deploy-compose.test.ts`, `first-person.test.ts`, `deploy-harness.ts` | Mudam | — |
| `docs/how-to/hub-teste.md` | Cria (inglês, como `hub-server.md`; seção "Para o fundador" em português) | `hub-server.md` ganha o link |
| `docs/decisions/0085-the-test-installation.md` | Cria | `runner-job-started.sh:5` passa a citar 0085 ao lado de 0035 e 0081 |

Por comportamento (rota, papel, texto): nenhuma rota, papel ou texto de tela muda; `tests/e2e` não é
tocado.

### Os contratos que a unidade cria

- `infra/environment.sh`, lido com `source`: com `CONEXUS_ENV` vazio ou `production`, `CONEXUS_ETC=/etc/conexus` e
  `compose=(docker compose --file compose.yaml)`; com `teste`, `/etc/conexus-teste` e
  `--file compose.yaml --file compose.teste.yaml`; outro valor termina com
  `unknown CONEXUS_ENV: <valor>` e status 1. Exporta `CONEXUS_ETC`.
- `infra/compose.teste.yaml`: `name: conexus-teste` e, em `services.hub.environment`,
  `HUB_PUBLIC_ORIGIN: https://teste.conexus.fun`, `HUB_APPS_NAMESPACE: conexus-apps-teste`,
  `HUB_TOOLS_ORIGIN: https://tools-test-hub.conexusapp.tech`.
- `publish-teste.yml`: `on.push.branches: [main]`, `paths-ignore: [releases/note.md, 'docs/**',
  'knowledge/**']`; grupo `hub-teste`, `cancel-in-progress: false`; trabalhos `image` (máquina do
  GitHub, `fetch-depth: 0`, `CONEXUS_VERSION` de `git describe --tags --match 'v*'`, pacote
  `ghcr.io/developmentconexus-ops/conexus-hub-teste:<commit>`, guarda dez), `template` (chama
  `builder-template.yml`), `aws-platform` (chama `aws-platform.yml` com `environment: teste`),
  `deploy` (`[self-hosted, hub]`, `environment: teste`, `CONEXUS_ENV: teste`,
  `infra/deploy.sh "$REFERENCE" "$TEMPLATE"`). Nenhum `releases.sh record`.
- `builder-template.yml`: `workflow_call`, saída `template`; o corpo é o trabalho `template` de hoje
  (`publish.yml:117-141`), sem mudar uma linha dos passos.

### As skills e a leitura

`wrangler` não; Docker e cloudflared (`stack.md:141-142`); guia de segurança, S36 e S40.

### A ordem do trabalho

1. **A raiz e o ambiente.** Critérios 6, 7, 8.
   - **Referência a seguir:** o protótipo deste cartão (decisão 1 do firstmate).
   - **O que entra:** `environment.sh`; `deploy.sh` e `first-person.sh` trocam a linha `compose=(…)`
     por `source ./environment.sh`, e `deploy.sh:106,113,128` usam `$CONEXUS_ETC`.
   - **Testes:** `deploy-compose.test.ts`: `docker compose config --no-env-resolution` sem a variável
     é igual ao do `main` (a saída gravada no teste); com `teste`, nenhum `/etc/conexus/`, projeto e
     origem de teste. `deploy.test.ts`: segredo que falta com `teste` nomeia `/etc/conexus-teste`;
     valor desconhecido recusa antes do Docker. `first-person.test.ts`: o `ps` sai com os dois
     arquivos.
   - **Mutações à mão:** tirar `compose.teste.yaml` da lista de `teste`: o caso do projeto fica
     vermelho; trocar um caminho do `compose.yaml` de volta para `/etc/conexus/`: o caso de nenhum
     caminho da produção fica vermelho.
2. **O template chamado.** Critério 10. `builder-template.yml` com os passos de hoje; a Publish
   chama. Os casos de `workflows.test.ts:163-198` passam a ler os passos no arquivo novo, com as
   mesmas asserções.
3. **O workflow do teste.** Critério 9.
   - **Testes:** `workflows.test.ts:213`, "só o push da nota no main e o disparo manual chegam ao
     runner do servidor", vira: só `publish.yml` (a nota) e `publish-teste.yml` (o `main`, com o
     `paths-ignore` exato) fazem push chegar lá. `:226` vira: trabalho no runner usa `production`, e
     só os de `publish-teste.yml` usam `teste`, sempre com `CONEXUS_ENV: teste`. Caso novo: nenhum
     trabalho do `publish-teste.yml` tem `contents: write`, e a imagem vai para `conexus-hub-teste`.
   - **Mutações à mão:** tirar `CONEXUS_ENV` do `deploy`: o caso fica vermelho; trocar o pacote para
     `conexus-hub`: o caso fica vermelho (a guarda de dez apagaria versões da produção).
4. **O registro e o como-fazer.** `0085`: o Hub de teste, a cada merge, no mesmo runner, com o
   ambiente `teste`; o gancho não muda. `hub-teste.md`: o que o firstmate prepara (a lista da página
   do fundador) e a primeira pessoa com `CONEXUS_ENV=teste infra/first-person.sh`.

### Como se prova

`node --test scripts/deploy.test.ts scripts/deploy-compose.test.ts scripts/first-person.test.ts
scripts/workflows.test.ts`; `actionlint` nos três workflows. Depois do merge e da preparação, o
critério 11 pelo firstmate.

### Parar se

`docker compose config` da produção mudar uma linha; ou o pacote novo recusar a guarda de dez
(precisa de Admin no acesso de Actions do pacote, `hub-server.md:74`): o firstmate dá o acesso.

## U5 O sufixo dos apps de teste

**Base e modelo.** `main` depois do merge de
https://github.com/developmentconexus-ops/conexus/pull/1635, com G2; Opus (contrato entre hub-api,
servidor, telas e borda). Releia na base os sete arquivos que a pilha do acesso muda (lista nas
unidades).

### As linhas da tabela

Linha 9. `packages/hub-api/src/address.ts:23-38` (reservados), `:128-136` (`hostLabelOf`), `:175-177`
(`appHostOf`); `apps/server/src/platform/config.ts:39-44,121,171,251`; `platform/http.ts:55`;
`apps/edge/src/dispatch.ts:236-244`; `dispatcher.ts:80`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `packages/hub-api/src/address.ts` | Muda | todo `appHostOf` e `hostLabelOf` abaixo |
| `apps/server/src/platform/config.ts`, `test-database.ts` | Muda `appsDomain` para `apps: AppsAddress` | `main.ts:169-207` e cada leitor abaixo |
| `apps/server/src/hub/projects/` `hosts.ts`, `app-access.ts`, `project-view.ts`, `projects.ts`, `public.ts` | Muda | — |
| `apps/server/src/hub/apps/` `conference.ts`, `handoff.ts` | Muda | — |
| `apps/server/src/hub/identity/` `companies.ts`, `company-routes.ts`, `nickname.ts` | Muda | — |
| `apps/server/src/platform/http.ts` | Lê `apps.domain` (o CSP `https://*.<domínio>` cobre os dois) | — |
| `apps/server/src/platform/publish-test-app.ts` | Lê `apps.domain` | só o Studio |
| `packages/hub-api/src/companies.ts` (`CompanyDetail`) | Muda `appsDomain` para `apps` | `apps/web/src/hub/projects/name-step.tsx`, `identity/company-general.tsx`, `identity/welcome-company.tsx`, `apps/web/src/platform/fixtures.ts`, `apps/web/sweep-*.ts`, `layout-*.ts` |
| `apps/edge/src/dispatch.ts`, `dispatcher.ts`, `test-edge.ts`, `worker-configuration.d.ts` | Muda | `apps/edge/clone/worker.ts:70` |
| `tests/e2e/app-open.test.ts:175`, `app.test.ts` | Muda o `appsDomain:` de cada Hub de teste | `check:local` com os dois |

### Os contratos que a unidade cria

- Em `address.ts`: `TEST_HUB_SUFFIX = '-test-hub'`; `AppsLabelSuffix = z.enum(['', TEST_HUB_SUFFIX])`;
  `AppsAddress = z.object({ domain: AppsDomain, labelSuffix: AppsLabelSuffix })` (o `AppsDomain` passa
  do servidor para cá, um dono, C26).
- `appHostOf(input: { label: AppHost; apps: AppsAddress }): string` devolve
  `${label}${labelSuffix}.${domain}`.
- `hostLabelOf(input: { name; nickname; apps: AppsAddress })`: a sobra desconta também
  `labelSuffix.length`.
- `isReservedNickname`: também verdadeiro para quem termina em `TEST_HUB_SUFFIX`.
- Configuração: `HUB_APPS_LABEL_SUFFIX: AppsLabelSuffix.default('')`. Borda: `APPS_LABEL_SUFFIX`, o
  mesmo enum, lido por `onHostOf` (o rabo é `${APPS_LABEL_SUFFIX}.${APPS_DOMAIN}`) e pelo host das
  ferramentas (`${TOOLS_LABEL}${APPS_LABEL_SUFFIX}.${APPS_DOMAIN}`).
- `CompanyDetail.apps: AppsAddress` no lugar de `appsDomain`.

O nome novo do campo obriga cada leitor a mudar: o verificador de tipos acha todos (regra de migrar os
chamadores e apagar o antigo na mesma onda).

### As skills e a leitura

`typescript-best-practices`; `wrangler` e `workers-best-practices` para `apps/edge`; `shadcn` não
(nenhuma peça de `ui/` muda).

### A ordem do trabalho

1. **O endereço.** Critérios 12, 13. `address.ts` e os seus testes; o apelido reservado em
   `nickname.ts` e no teste dele. **Mutações à mão:** tirar o desconto do sufixo em `hostLabelOf`: o
   caso dos 63 caracteres fica vermelho.
2. **O Hub.** Critério 15. A configuração e cada leitor da tabela do raio; `CompanyDetail`; as três
   telas. Testes de hoje passam com a troca do nome do campo, sem mudar o que esperam.
3. **A borda.** Critério 14. `onHostOf` e o host das ferramentas; `Env` ganha `APPS_LABEL_SUFFIX`
   (por `wrangler types`, nunca à mão); o `wrangler.jsonc` de cima ganha `"APPS_LABEL_SUFFIX": ""`.
   **Mutações à mão:** ignorar o sufixo em `onHostOf`: o caso de `-test-hub` fica vermelho.

### Como se prova

Os testes de `address.test.ts`, `nickname.test.ts`, `dispatcher.test.ts`, `tools.test.ts`, das três
telas e `npm run check:local -- tests/e2e/app-open.test.ts tests/e2e/app.test.ts`.

### Parar se

Um leitor de `appsDomain` precisar de outra coisa além de `domain` ou do endereço inteiro; ou a pilha
do acesso tiver mudado `appHostOf`.

## U6 A borda de teste

**Base e modelo.** U5; Sonnet.

### As linhas da tabela

Linha 10. `apps/edge/wrangler.jsonc`, `wrangler.outbound.jsonc`, `infra/publish-edge.sh:35-66`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `apps/edge/wrangler.jsonc`, `wrangler.outbound.jsonc` | Muda: `env.teste` | `publish-edge.sh` |
| `infra/publish-edge.sh` | Muda: `source ./environment.sh`, os arquivos em `$CONEXUS_ETC`, `--env teste` | `publish.yml:228-242`, `rollback.yml`, `publish-teste.yml` |
| `infra/compose.teste.yaml` | Muda: `HUB_APPS_LABEL_SUFFIX: -test-hub` | — |
| `.github/workflows/publish-teste.yml` | Muda: trabalho `edge` depois do `deploy` | — |
| `scripts/publish-edge.test.ts`, `workflows.test.ts` | Mudam | — |

### Os contratos que a unidade cria

`env.teste` do despachante: rota `*-test-hub.conexusapp.tech/*`; `DISPATCHER` em
`conexus-apps-teste` e `TOOLS` em `conexus-tools-teste`, os dois com o muro `conexus-outbound-teste`;
`vpc_services` com o id do serviço VPC de teste; `secrets.required: ["APP_LOGIN_KEY"]`; `vars`:
`HUB_PUBLIC_ORIGIN: https://teste.conexus.fun`, `APPS_DOMAIN: conexusapp.tech`,
`APPS_LABEL_SUFFIX: -test-hub`, `TOOLS_ACCESS_AUD` do app do Access de teste. `env.teste` do muro:
vazio (o nome vira `conexus-outbound-teste`). Com `teste`, `publish-edge.sh` publica o exemplo com
`--dispatch-namespace conexus-apps-teste`.

### As skills e a leitura

`wrangler`, `workers-best-practices` (`stack.md:70`).

### A ordem do trabalho

1. **Os ambientes.** Critério 16. Os dois `env.teste`; o caso novo lê os arquivos e compara as
   ligações de cima com as de hoje e as de `teste` com as do contrato. **Mutações à mão:** apontar o
   muro do teste para `conexus-outbound`: o caso fica vermelho.
2. **O script.** Critério 17. **Mutações à mão:** tirar `--env teste` de uma chamada: o caso fica
   vermelho.
3. **O workflow.** O trabalho `edge` do `publish-teste.yml`, `environment: teste`,
   `CONEXUS_ENV: teste`; o caso de `workflows.test.ts` da U4 cobre.

### Como se prova

`node --test scripts/publish-edge.test.ts scripts/workflows.test.ts`;
`npx wrangler deploy --dry-run --env teste` em `apps/edge`. Depois do merge, o critério 18 pelo
firstmate: um app de teste abre, e `curl -sI` num host de app da produção mostra o despachante da
produção.

### Parar se

O id do serviço VPC de teste ou o AUD do Access não existirem ainda: o firstmate os cria antes; ou o
teste do critério 18 mostrar o despachante da produção num host `-test-hub`: a especificidade da rota
não vale como a documentação diz, e o cartão volta ao fundador.

## G2 O ponto de conferência

Depois da U4: `npm run check:local` com os testes de `scripts/` tocados e
`infra/aws/test/preparation.test.ts`; `actionlint`; o `diff` do `cdk synth` e o de
`docker compose config` da produção, vazios, no corpo do pull request.

## G3 O ponto de conferência

Depois da U6: `npm run check:local -- tests/e2e/app-open.test.ts tests/e2e/app.test.ts` e os testes
das pastas tocadas; `wrangler deploy --dry-run` com e sem `--env teste`.
