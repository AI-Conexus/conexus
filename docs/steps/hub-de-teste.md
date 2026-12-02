# O Hub de teste

Trilho: dados

Cartão curto, fora da ordem do roteiro, de plataforma (delivery L1: a plataforma não é trilha). Ocupa
a vaga de Dados só porque nenhuma etapa de Dados está em construção no `main` (`npm run second-card`:
"one card per track"); a marca existe para a verificação `second-card` (`scripts/cli.ts`, `trackOf`).
O estudo fica fora do repositório (delivery L21); a sua tabela de referência está abaixo, com a
unidade de cada linha. Lido no `main` em `8e9b32c69`.

## A página do fundador

**No fim desta etapa** você abre `https://teste.conexus.fun`, entra com a sua conta de teste e usa o
Conexus do `main` de hoje, com banco, lago e apps só de teste. A cada merge de código no `main` o Hub
de teste recebe a versão nova sozinho (um merge só de documentos não muda nada). O `hub.conexus.fun`
continua na v0.24.137, e quem usa a produção não vê nada do teste. A conferência do firstmate e o seu
uso de cada etapa passam a acontecer no Hub de teste; a produção recebe uma versão só quando você
mandar.

**O roteiro de uso.**

1. Abra o link de primeiro acesso que o firstmate manda (de `infra/first-person.sh` no Hub de teste),
   crie a senha e entre em `https://teste.conexus.fun`. A Central abre vazia: nenhuma empresa da
   produção está lá.
2. Abra a Central e o Estado do Hub: a versão aparece no formato `v0.24.138-3-g8e9b32c69`, que diz o
   commit do `main` que está no ar. No `hub.conexus.fun`, o Estado do Hub ainda diz `v0.24.137`.
3. Crie uma empresa de teste e um Projeto. O endereço do app aparece como
   `<nome>--<apelido>-test-hub.conexusapp.tech`.
4. Abra esse endereço: o app de exemplo do Conexus abre, servido pelo Hub de teste. Um app da
   produção continua abrindo no endereço de sempre.
5. Ligue o lago da empresa de teste: as pilhas nascem na conta AWS de teste, nunca na de laboratório
   da produção.

**O que você faz, e quando.** Antes: cria a conta AWS de teste (você já disse que cria) e dá a
palavra para as ações de conta, DNS e segredo de "O que o firstmate prepara". No começo: aprova esta
página e responde a A e a B abaixo. No fim: faz o roteiro e diz o que viu.

**O que o firstmate prepara, com a sua palavra.** Nenhuma destas ações é código; a lista completa,
segredo por segredo, fica em `docs/how-to/hub-teste.md` (U4).

- **Neon:** um projeto novo e vazio para o Hub de teste, na organização do Hub, com os três
  endereços de banco; e uma organização "Conexus empresas teste", grátis, com chave própria, para os
  bancos das empresas de teste.
- **Cloudflare:** um túnel com o nome público `teste.conexus.fun` (o registro DNS dele) e a regra
  que tira o beacon do Web Analytics desse host; os namespaces `conexus-apps-test-hub` e
  `conexus-tools-test-hub`; o serviço VPC do Hub de teste; o app do Access e o token de serviço de
  `tools-test-hub.conexusapp.tech`; um bucket R2 para as cópias Git; chaves novas do Cloudflare para
  o Hub e para a borda de teste, cada uma presa aos namespaces e Workers do teste (decisão A).
- **AWS de teste:** os passos de `docs/how-to/aws-conta-de-laboratorio.md`, com as trocas que o
  `hub-teste.md` diz para o ambiente `teste`.
- **GitHub:** o ambiente `teste`, que só aceita o `main`, com as cinco variáveis da AWS de teste; o
  acesso de Admin do pacote novo `conexus-hub-teste`.
- **E2B e e-mail:** uma chave E2B nova no mesmo time da E2B (o template do Construtor é desse time);
  o remetente do Hub de teste.
- **Servidor:** `/etc/conexus-teste`, com chaves novas, nunca copiadas da produção, e a medida de
  memória e disco com dois Hubs, antes do primeiro deploy.
- **Antes do G3:** um teste de rota numa rota de prova `*-prova-test-hub.conexusapp.tech/*`, que
  confirma que ela vence `*.conexusapp.tech/*` (a regra da Cloudflare, ainda sem este exemplo
  escrito).

**A visão.** "Cada etapa termina numa coisa que o fundador usa" continua valendo: o uso passa a ser no
Hub de teste, com o `main` de verdade, sem tocar a empresa que já usa a produção.

**Fica de fora, e por quê.**

- **Um Hub por pull request.** O CI e o `conexus-qa` já sobem um Hub real por pull request com
  dublês (`tests/e2e/live-hub.ts:37-39`). Um Hub de verdade por pull request pediria, a cada um,
  túnel, serviço VPC, namespaces, projeto Neon e uma conta AWS.
- **Cópia dos dados da produção.** O Hub, ao ligar, conserta os apps de cada empresa no banco Neon
  dela (`docs/how-to/hub-company-databases.md:44-52`); uma cópia encontraria as empresas reais.
- **A porta de teste do Construtor (`*--teste`) no Hub de teste.** Ela só serve ao Studio local; o
  Construtor não tem tela no Hub.
- **Os conectores OAuth no Hub de teste.** Começa sem nenhum (`hub_connector_apps` com `{}`); cada um
  entra quando o seu app OAuth tiver o retorno de `teste.conexus.fun`.
- **Voltar atrás e Reiniciar no Hub de teste.** O Hub de teste anda só para frente: o próximo merge
  traz o conserto, e uma execução antiga rodada de novo é recusada (critério 9).
- **Galho de versão da produção.** Você escolheu `6 b`; o que saiu com a `6 a` está abaixo.
- **Entre o G2 e o G3**, o Hub de teste funciona, mas o endereço dos apps aparece em `apps.invalid`,
  um domínio que nunca abre, para não apontar para um app da produção.

**As suas decisões, já dadas** (às seis perguntas do estudo, em 2026-12-01; o firstmate as anotou
como 2026-12-02, mas a sua troca da 4 chegou a este cartão às 13h17 UTC de 2026-12-01, e as seis
vieram antes; a 4 você mudou no mesmo dia):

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
deixa de poder ser `test-hub` ou terminar em `-test-hub`, na produção também (critério 13).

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

**As suas decisões novas nesta etapa.**

**A. As chaves do Cloudflare do teste.** O Hub de teste e a borda de teste usam três chaves do
Cloudflare: a que publica os apps, a que publica a borda e o token de serviço do Access. Desde
2026-11-23 a Cloudflare deixa uma chave valer só para namespaces escolhidos dos Workers for
Platforms e só para Workers escolhidos (documentação oficial, "Workers for Platforms roles and
permissions" e "Workers roles and permissions"). A página que você aprovou dizia o contrário, com
base num fórum de antes dessa data. Então a chave do teste fica presa ao que é do teste: um defeito
que ignorasse `HUB_APPS_NAMESPACE` e tentasse publicar um app de teste em `conexus-apps` seria
recusado pela própria Cloudflare (critério 21).

| Opção | O que é | Custo |
| --- | --- | --- |
| **a** (recomendo) | Mesma conta Cloudflare, três chaves novas só do teste, revogáveis sozinhas e presas aos namespaces e Workers do teste (a chave do R2 e o token do túnel já valem só para o seu bucket e o seu túnel). A configuração, num lugar só, é conferida por teste (critérios 6 e 19), e a Cloudflare recusa o resto (critério 21) | Zero |
| b | Uma segunda conta Cloudflare para o teste | Mais um plano pago dos Workers for Platforms, cerca de US$ 25 por mês (estimativa), e domínio próprio, que você recusou na 3 |

Veredito: nativo nas duas. Recomendo (a), porque você pediu para não gastar.

**B. O que roda no servidor a cada merge.** Hoje só o merge da nota (a sua ordem de publicar) faz
um trabalho rodar no servidor (`scripts/workflows.test.ts:213`, decisão 0081). Com o Hub de teste,
todo merge de código no `main` roda no mesmo servidor, pelo mesmo runner. Esse runner está no grupo
`docker`, que equivale a administrador da máquina (`infra/setup-runner-hook.sh:6`). Então o código de
cada merge, antes da sua ordem, consegue ler os segredos da produção em `/etc/conexus` e mexer nos
contêineres dela. Exemplo: um defeito num script novo de `infra/`, mesclado numa terça, apagaria o
contêiner da produção na terça, sem você ter mandado publicar.

| Opção | O que é | Custo |
| --- | --- | --- |
| **a** (recomendo) | Mesmo runner, com três guardas: todo script de `infra/` que um trabalho do teste chama exige o ambiente escrito (`CONEXUS_ENV`, sem padrão), um teste confere que cada trabalho escreve o ambiente certo, e o trabalho da borda de teste instala sem os scripts das dependências | Zero |
| b | Um segundo runner, com outro usuário e Docker sem administrador (Docker rootless), que não lê `/etc/conexus` | Zero em dinheiro; cerca de duas horas de trabalho no servidor, com a porta 22 aberta por você; a U4 ganha o rótulo `hub-teste` e o gancho desse runner |
| c | Uma segunda máquina para o teste | Mais um servidor por mês |

Veredito: nativo nas três. Recomendo (a): o código que roda é sempre um commit do `main`, que já
passou por revisão e CI, e as guardas fecham o erro de esquecer o ambiente, que é o defeito provável.
A (b) fecha também o defeito que ninguém previu.

As suas respostas a este cartão estão em `docs/approvals/hub-de-teste.md`.

## As unidades

| Grupo | Unidade | O que entrega | Pastas | Guia além do de código | Depende de |
| --- | --- | --- | --- | --- | --- |
| G1 | U1 | A L17 nova: a etapa roda em `teste.conexus.fun` e a produção publica só na ordem do fundador | `docs/guides`, `.agents/skills/conexus-scope`, `docs/approvals/metodo.md` | delivery | — |
| G2 | U2 | O papel da Release por ambiente: a conta AWS de teste confia só no ambiente `teste` | `infra/aws/lib`, `infra/aws/test`, `.github/workflows`, `scripts` | security | — |
| G2 | U3 | A versão do Hub de teste: o formato do `git describe` | `packages/hub-api/src`, `apps/server/src/hub/status`, `apps/server/migrations` | data | — |
| G2 | U4 | O Hub de teste no servidor, publicado a cada merge no `main` | `infra`, `.github/workflows`, `scripts`, `docs/how-to`, `docs/decisions`, `docs/index.md` | security | U2, U3 |
| G3 | U5 | O sufixo `-test-hub` no endereço dos apps, no Hub, nas telas e no despachante | `packages/hub-api/src`, `packages/agents/src/builder/tools`, `apps/server/src`, `apps/web`, `apps/edge/src`, `tests/e2e` | code | U4; o merge de https://github.com/developmentconexus-ops/conexus/pull/1635; o teste de rota |
| G3 | U6 | A borda de teste: despachante, muro e exemplo no ambiente `teste` | `apps/edge`, `infra`, `.github/workflows`, `scripts` | security | U5 |

Três pull requests: G1 só de documentos de método (delivery L20); G2; e G3, que espera a pilha do
acesso (https://github.com/developmentconexus-ops/conexus/pull/1618 até
https://github.com/developmentconexus-ops/conexus/pull/1635), porque a U5 cresce sete arquivos que ela
muda (`hosts.ts`, `app-access.ts`, `projects.ts`, `project-view.ts`, `companies.ts`,
`company-routes.ts`, `apps/edge/src/dispatch.ts`). O G1 pode entrar qualquer dia; a L17 nova só se
cumpre quando o critério 11 passar, e até lá nenhuma etapa fecha, como hoje com a produção parada.

**Orçamento de código alterado.** U1: 0 (documentos). U2: ~25. U3: ~10 e a migração gerada. U4: ~180
(o workflow novo ~90). U5: ~200. U6: ~70. Total: ~485.

## Os critérios de aceite

| # | Unidade | Critério, observável de fora, com a recusa | Teste que o prova | Nível |
| --- | --- | --- | --- | --- |
| 1 | U1 | A L17 diz que a etapa roda em `teste.conexus.fun` e que publicar é só na ordem do fundador; o guia fica no teto (2.159 de 2.200 palavras) | `npm run docs` para o teto; a leitura do G1 para o texto | must |
| 2 | U2 | A preparação sem parâmetro novo admite só `repo:<id>:environment:production`; com `GitHubEnvironment=teste` admite só `...:environment:teste` e recusa `production`; outro valor é recusado (`AllowedValues`) | `infra/aws/test/preparation.test.ts`, os casos novos de `releaseAdmits` | must |
| 3 | U2 | `PlatformStack` e `LakeStack` saem iguais, byte a byte, ao `main` | `cdk synth` antes e depois, `diff` vazio, no corpo do pull request; `lake.test.ts` intocado | must |
| 4 | U2 | `aws-platform.yml` usa o ambiente da entrada, `production` quando a Publish chama sem entrada; à mão, só `production` ou `teste` | `scripts/workflows.test.ts`, caso novo | must |
| 5 | U3 | A versão aceita `v0.24.138` e `v0.24.138-3-g8e9b32c69`; recusa `v0.24`, `0.24.138-1-gabc1234`, `v0.24.138-teste`; o banco aceita e recusa as mesmas em `hub.starts` | `packages/hub-api/src/status.test.ts` (novo); `apps/server/src/hub/status/status.test.ts`, caso novo de gravação | must |
| 6 | U4 | Com `CONEXUS_ENV=teste`, o Compose lido tem o projeto `conexus-teste`, `HUB_PUBLIC_ORIGIN=https://teste.conexus.fun`, `HUB_APPS_NAMESPACE=conexus-apps-test-hub`, `HUB_TOOLS_ORIGIN=https://tools-test-hub.conexusapp.tech` e nenhum caminho em `/etc/conexus/`; com `production`, os mesmos caminhos e valores do `main` | `scripts/deploy-compose.test.ts`, casos novos sobre o YAML interpolado | must |
| 7 | U4 | `deploy.sh` e `first-person.sh` sem `CONEXUS_ENV`, ou com outro valor, terminam com `unknown CONEXUS_ENV` antes de qualquer chamada ao Docker; rodados de `infra/deploy.sh` a partir da raiz do repositório, como os workflows chamam, acham o `environment.sh`; `deploy.sh` com `teste` confere os segredos em `/etc/conexus-teste/secrets` e recusa o que falta nomeando esse caminho | `scripts/deploy.test.ts`, `first-person.test.ts`, casos novos | must |
| 8 | U4 | `first-person.sh` com `teste` procura o Hub do projeto `conexus-teste`, nunca o da produção | `scripts/first-person.test.ts`, caso novo | must |
| 9 | U4 | `publish-teste.yml` roda no push ao `main` que não muda só documentos nem a nota; todo trabalho no runner do servidor tem `CONEXUS_ENV` igual ao seu ambiente (`production` ou `teste`), em todo workflow; a imagem vai para `conexus-hub-teste:<commit>`; nenhuma tag nem Release nasce; o deploy recusa um commit que já tem, depois dele no `main`, um commit de código (fora do `paths-ignore`) | `scripts/workflows.test.ts`, os casos de 213 e 226 reescritos e casos novos | must |
| 10 | U4 | A Publish da produção continua igual: a mesma ordem de trabalhos, o template numa máquina nova do GitHub com a chave da E2B só no passo do build, o ambiente `production` | `scripts/workflows.test.ts`, os casos de 109-124, 163-198 lidos também em `builder-template.yml` | must |
| 11 | U4 | No ar: `https://teste.conexus.fun/api/health` responde 200, e o Estado do Hub mostra o commit do merge; `hub.conexus.fun` ainda mostra `v0.24.137` (a Publish da v0.24.138 falhou antes do deploy, execução 46638165619, segundo o estudo) | o roteiro, passos 1 e 2, pelo firstmate | should |
| 12 | U5 | Com sufixo `-test-hub`, o endereço é `<rótulo>-test-hub.<domínio>` e o da Prévia `<rótulo>--previa-test-hub.<domínio>`; sem sufixo, o de hoje; com o nome mais longo, o primeiro rótulo do endereço da Prévia com o sufixo tem no máximo 63 caracteres; a leitura do host (`appHostOfHostname`) devolve o rótulo que `appHostOf` escreveu, com e sem sufixo, para o app e a Prévia, e com sufixo recusa um host da produção e um de outro domínio | `packages/hub-api/src/address.test.ts`, casos novos; os de hoje intocados nas asserções | must |
| 13 | U5 | Os apelidos `test-hub` e `acme-test-hub` são recusados como reservados, em toda instalação; `test-hub-acme` e `testhub` são aceitos | `apps/server/src/hub/identity/nickname.test.ts` e `packages/hub-api/src/address.test.ts`, casos novos | must |
| 14 | U5 | O despachante com `APPS_LABEL_SUFFIX=-test-hub` abre `pedidos--acme-test-hub.conexusapp.tech` e a Prévia dele; responde `APP_NOT_FOUND` a `pedidos--acme.conexusapp.tech`; o host das ferramentas é `tools-test-hub.<domínio>` | `apps/edge/src/dispatcher.test.ts`, `tools.test.ts`, casos novos | must |
| 15 | U5 | As telas de empresa e de Projeto mostram o endereço com o sufixo que o Hub manda | `apps/web/src/hub/projects/new-project.test.tsx`, `identity/welcome.test.tsx`, `identity/company-general.test.tsx`, casos novos | must |
| 16 | U6 | `wrangler deploy --dry-run --env teste` liga `conexus-apps-test-hub` e `conexus-tools-test-hub` ao muro `conexus-outbound-teste`, à origem de teste e ao serviço VPC de teste; sem `--env`, as ligações de hoje | `scripts/publish-edge.test.ts`, caso novo que roda o `--dry-run` das duas formas e lê as ligações | must |
| 17 | U6 | `publish-edge.sh` sem `CONEXUS_ENV`, ou com outro valor, termina com `unknown CONEXUS_ENV` antes de qualquer chamada ao Wrangler; com `teste`, lê os arquivos em `/etc/conexus-teste` e passa `--env teste` ao muro, ao `secret put` e ao despachante; o exemplo vai para `conexus-apps-test-hub` com o nome `conexus-example`, sem `--env` | `scripts/publish-edge.test.ts`, caso novo | must |
| 18 | U6 | No ar: um app do Hub de teste abre em `<nome>--<apelido>-test-hub.conexusapp.tech` pelo despachante de teste; um app da produção continua no despachante da produção | o roteiro, passos 3 e 4, pelo firstmate | should |
| 19 | U6 | Os valores que o Hub e a borda de teste dividem são os mesmos: a origem, o namespace, o sufixo igual a `TEST_HUB_SUFFIX`, a rota `*<sufixo>.<domínio>/*` e o host das ferramentas | `scripts/publish-edge.test.ts`, caso novo que lê `compose.teste.yaml` e o `env.teste` | must |
| 20 | U4 | No ar: com o lago ligado na empresa de teste, as pilhas dela aparecem na conta AWS de teste e nenhuma na conta de laboratório da produção | o roteiro, passo 5, pelo firstmate: `aws cloudformation list-stacks` nas duas contas, só de leitura e com a palavra do fundador | should |
| 21 | U4 | Na preparação: a chave dos apps do teste publica um app com arquivos estáticos em `conexus-apps-test-hub` e é recusada em `conexus-apps`; a chave da borda de teste publica `conexus-dispatcher-teste` e é recusada em `conexus-dispatcher` | `docs/how-to/hub-teste.md`, a conferência das chaves, pelo firstmate com a palavra do fundador | should |

## A matriz de estados

Nenhuma tela nova, nenhum texto novo. Duas telas mudam o que mostram no Hub de teste:

| Tela | O que muda | Código que mostra |
| --- | --- | --- |
| Estado do Hub | A versão no formato do `git describe` (em fonte mono; a 390 px, o QA confere a quebra) | `apps/web/src/hub/status/status-page.tsx:51` |
| Nome do Projeto, empresa nova, Geral da empresa | O endereço com `-test-hub` | `name-step.tsx:104`, `welcome-company.tsx:88`, `company-general.tsx:31` |

| Campo de contrato | Quem escreve | Quem lê |
| --- | --- | --- |
| `Version` (forma nova) | a imagem (`CONEXUS_VERSION`) | `hub.starts`, o Estado do Hub |
| `HUB_APPS_LABEL_SUFFIX` | `compose.teste.yaml` | `platform/config.ts` |
| `CompanyDetail.apps` (`AppsAddress`) | `companies.ts` | as três telas acima |
| `APPS_LABEL_SUFFIX` (borda) | `wrangler.jsonc` | `dispatch.ts`, `dispatcher.ts` |

## A tabela de falhas

| Gravação ou comando | Duas vezes ao mesmo tempo | Recusada no meio | Dependência fora | O que imprime | Critérios |
| --- | --- | --- | --- | --- | --- |
| `publish-teste.yml` num merge | o grupo `hub-teste` deixa uma rodando e a mais nova esperando; as do meio saem (nativo do GitHub) | um trabalho falha: o Hub de teste fica no que estava | GHCR, E2B ou AWS fora: vermelho antes do deploy | o trabalho vermelho | 9 |
| Imagem em `conexus-hub-teste` e a guarda de dez | o mesmo grupo | a guarda falha sem o acesso de Admin: vermelho depois do push | GHCR fora: vermelho | o passo | 9 |
| O template da E2B (`builder-template.yml`) | o mesmo commit dá o mesmo nome; E2B reusa as camadas | o build falha: vermelho antes do deploy (como hoje) | E2B fora: vermelho | a linha `HUB_E2B_TEMPLATE=` | 10 |
| `deploy.sh` com `teste` | um runner só faz um trabalho por vez | `migrate` falha: o Hub de teste fica (como hoje) | banco de teste fora: `migrate` vermelho | `deploy: …` | 6, 7 |
| `cdk deploy` e o envio da imagem da cópia e do modelo do lago na conta de teste | o grupo `aws-platform-teste` | o CloudFormation volta sozinho; um modelo já enviado responde 412, que conta como feito (como hoje) | AWS fora: vermelho antes do deploy | o evento do CloudFormation | 2, 4 |
| `wrangler secret put APP_LOGIN_KEY --env teste` e `wrangler deploy --env teste` | o grupo `hub-teste` | um Worker já publicado fica; os outros ficam no anterior (como hoje, `publish.yml:226-227`) | Cloudflare fora: vermelho | `publishing: …` | 16, 17 |
| A migração do formato da versão | — | uma transação | — | — | 5 |
| `first-person.sh` com `teste` | dois links, um por chamada (como hoje) | — | banco fora: erro | o link, só no terminal | 7, 8 |

## A tabela de referência

| # | Peça | Arquivo do `main` (`8e9b32c69`) | Referência | Veredito | Prova | Unidade, arquivo novo |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A regra de uso de cada etapa | `docs/guides/delivery.md:108-118` | Render: "A staging service tracks develop, a production service tracks main"; Railway: staging que não alcança a produção (links no estudo) | nativo (método) | `npm run docs` com o texto novo: 2.159 palavras, ok | U1 |
| 2 | A confiança da Release por ambiente | `infra/aws/lib/preparation.ts:143-174` | GitHub OIDC: o `sub` leva `environment:<nome>`; AWS SEC01-BP01, uma conta por ambiente | nativo | `cdk synth`: só `GitHubEnvironment` e o `Fn::Join` mudam na preparação; plataforma e lago iguais | U2 |
| 3 | O ambiente do trabalho da plataforma | `.github/workflows/aws-platform.yml:7-22` | GitHub: `environment` aceita expressão de `inputs` num workflow chamado | nativo | critério 4 | U2 |
| 4 | A versão de uma imagem do `main` | `packages/hub-api/src/status.ts:4-7`; `hub/status/tables.ts:15` | `git describe --tags --match 'v*'`; SemVer, versão de pré-lançamento | nativo | critério 5 | U3, migração nova |
| 5 | Dois projetos Compose num servidor | `infra/compose.yaml:1,40,45,52,58,61,130-162` | Compose: o `name:` do arquivo de cima vence; interpolação `${VAR:-padrão}` | nativo | `docker compose config --no-env-resolution` (Compose v5.5.0): a produção sai igual byte a byte; o teste sem nenhum `/etc/conexus/` | U4, `infra/compose.teste.yaml`, `infra/environment.sh` |
| 6 | O deploy e a primeira pessoa do teste | `infra/deploy.sh:10-11,101-133`; `infra/first-person.sh:10-11` | os próprios scripts, com o projeto e a raiz de `environment.sh` | nativo | critérios 7, 8 | U4 |
| 7 | Publicar o teste a cada merge | `.github/workflows/publish.yml:5-8,73-142,197-218`; `infra/runner-job-started.sh:20-39` | GitHub environments com regra de galho; workflow chamado com `secrets` declarados; o gancho já aceita push do `main` | nativo | critério 9 | U4, `.github/workflows/publish-teste.yml`, `builder-template.yml` |
| 8 | O login do teste | `apps/server/src/hub/identity/auth.ts:189,207-208,241` | Better Auth 1.7.28: o `baseURL` é origem confiável sozinho (skill `better-auth-security-best-practices`); cookie `__Host-` preso ao host | nativo, nenhuma linha | critério 11 | — |
| 9 | O endereço dos apps de teste | `packages/hub-api/src/address.ts:23-38,122-130,152-154`; `apps/edge/src/dispatch.ts:236-244`; `dispatcher.ts:80` | Cloudflare Routes: "`*` matches zero or more of any character", "the most specific route pattern wins"; Universal SSL cobre "first-level subdomains"; vibesdk usa rota com `*` sem ponto (`wrangler.jsonc:212`, `*build-preview.cloudflare.dev/*`); `apps/edge-teste/wrangler.jsonc:1-3,11` diz o mesmo de `*--teste`, sem prova no ar | nativo; afasta-se do vibesdk, que usa um domínio por instalação (decisão 3 do fundador) | a especificidade de `*-test-hub.` contra `*.` não está escrita com este exemplo: fecha no teste de rota antes do G3 (L28) | U5 |
| 10 | O despachante e o muro do teste | `apps/edge/wrangler.jsonc`; `wrangler.outbound.jsonc`; `example/wrangler.jsonc`; `infra/publish-edge.sh:35-66` | Wrangler 4.151.1 environments: "a new Worker with the name `<top-level-name>-<environment-name>`"; ligações não herdam | nativo | `wrangler deploy --dry-run --env teste`: as ligações de teste; sem `--env`, as de hoje | U6 |
| 11 | O template do Construtor | `packages/agents/src/e2b/name.ts:13-20`; `build-template.ts:8-10` | E2B `name:tag`; a etiqueta já é o commit, "a build never replaces the template production runs" | nativo, sem etiqueta por ambiente | o mesmo commit dá o mesmo template | U4 (só a reutilização) |
| 12 | O banco do Mastra | `docs/how-to/hub-server.md:40-43` (decisão 0010) | `@mastra/pg` 1.38.0: um endereço por instalação | nativo, nenhuma linha | critério 11 | — |

**A medida do transplante.** Nada vem do repositório antigo.

**A dívida.** A Publish e o `publish-teste.yml` repetem o trabalho da imagem (checkout, login, build):
o dono da regra é o `hub.Dockerfile`, e as etiquetas e pacotes diferem.

## As decisões do firstmate

| # | Decisão reversível | Por quê, com a evidência | Como desfazer |
| --- | --- | --- | --- |
| 1 | Uma raiz `CONEXUS_ETC` no `compose.yaml`, e não um override segredo por segredo | Com override, o segredo esquecido fica no da produção em silêncio (prova 2 do estudo); com a raiz, `docker compose config` do teste não tem nenhum `/etc/conexus/` (protótipo deste cartão) | Voltar os caminhos fixos |
| 2 | `CONEXUS_ENV` obrigatório, sem padrão, em `deploy.sh`, `first-person.sh` e `publish-edge.sh` | Um padrão `production` faria um esquecimento no teste cair na produção (leitores do cartão); a Publish, Reiniciar e Voltar atrás ganham uma linha cada | Pôr o padrão |
| 3 | O template da E2B por commit, sem etiqueta por ambiente | O nome já é o commit (`name.ts:16-20`); uma etiqueta móvel `teste` perderia a volta | Etiquetar no `publish-teste.yml` |
| 4 | O trabalho do template vira workflow chamado (`builder-template.yml`) pela Publish e pelo teste | Uma regra (a linha `HUB_E2B_TEMPLATE=`) num lugar só (C26); o teste exercita a cada merge a peça que a Publish usa | Voltar o trabalho para dentro da Publish |
| 5 | Muro próprio `conexus-outbound-teste` | Publicar o muro do `main` a cada merge mudaria o Worker da produção | Ligar o teste ao muro da produção |
| 6 | A versão no formato do `git describe` | O Estado do Hub de teste mostra o commit; um nome de versão fixo mentiria | Voltar o regex e a migração |
| 7 | `apps.invalid` como domínio dos apps entre o G2 e o G3 | Com `conexusapp.tech` sem sufixo, um app de teste mostraria o endereço de um app da produção de mesmo nome e apelido | Tirar a linha do `compose.teste.yaml` |
| 8 | A vaga de Dados | É a única livre no `main` (`second-card` ok); o cartão de dados em estudo espera num rascunho (delivery L5) enquanto este estiver em `docs/steps` | Trocar a linha `Trilho:` |

## U1 A regra L17 no Hub de teste

**Base e modelo.** `main`; Sonnet, documentos.

### As linhas da tabela

Linha 1.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `docs/guides/delivery.md` (L17) | Muda | `testing.md:64`, `hub-server.md:71`, `scripts/check-docs-stack.ts:6`, `scripts/release-note.ts:3` citam a L17; ficam, porque continuam certos |
| `.agents/skills/conexus-scope/SKILL.md:22` | Muda "on the cloud installation" | o passo 1 de todo cartão |
| `.agents/skills/conexus-review/SKILL.md:27` | Muda "the published step" para "the step on the test installation" | o passo 4 da revisão |
| `docs/approvals/metodo.md` | Cria a entrada | — |

Raio da decisão desfeita (o texto da L17 que veio da `E1` de 2026-11-22, decisão 0081):
`git grep -nE '\bE1\b|cloud installation' -- apps packages docs .agents`. Fora de
`docs/approvals`, só dois acertos falam desta regra: `delivery.md:108` e `conexus-scope/SKILL.md:22`,
os dois desta unidade. `decisions/0017-…:15`, `decisions/0081-…:47` e
`steps/publicar-pelo-merge-da-nota.md` ficam, porque contam o que valeu na época. Os outros `E1` são
decisões diferentes (acesso, desligamento, princípios das telas).

### As skills e a leitura

`conexus-scope` e `conexus-review`, para as duas frases.

### A ordem do trabalho

1. **A L17.** Critério 1.
   - **Arquivos:** muda `docs/guides/delivery.md`.
   - **O que entra:** as quatro primeiras frases da L17 passam a ser: "After the merge, the step
     **must** run on `teste.conexus.fun`, checked there by firstmate item by item through the card's
     use script before the founder is told, then used by him through it. His words, date and address
     go in the card's approval record (L6), and only then **may** the next step start, but for the units
     of L1. Publishing, on his order only, is the merge of a pull request that changes only
     releases/note.md, whose first line names the version; Publish then creates the tag and the
     Release with the note on the merge commit and puts it live, in one run." O resto da L17 fica
     como está.
   - **Pronto quando:** `npm run docs` passa com 2.159 palavras.
2. **As skills.** Critério 1. Em `conexus-scope/SKILL.md:22`, "on the cloud installation" vira "on
   the test installation"; em `conexus-review/SKILL.md:27`, a troca do raio. Os corpos ficam no teto
   de 600.
3. **As palavras dele.** Critério 1. Em `docs/approvals/metodo.md`, a entrada "Mudança de método: a
   L17 vale no Hub de teste", com a data que o firstmate confirmar, a pergunta 5 do estudo como estava
   escrita e a resposta "5. Okay", e a decisão `6 b` com as palavras "6. b".

### Como se prova

`npm run docs`; `npm run approval -- --base origin/main` diz que só há documentos.

### Parar se

O guia ou uma skill passar do teto com o texto acima: o texto volta ao firstmate, nunca se corta outra
regra.

## U2 O papel da Release por ambiente

**Base e modelo.** `main`; Sonnet.

### As linhas da tabela

Linhas 2 e 3. `infra/aws/lib/preparation.ts:104-127` (a pilha), `:143-174` (`releaseRole`);
`infra/aws/test/preparation.test.ts:19-91`; `.github/workflows/aws-platform.yml:7-22`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `infra/aws/lib/preparation.ts` | Muda | `lib/app.ts:16`; aplicada à mão (`aws-conta-de-laboratorio.md`, passo 1) |
| `infra/aws/test/preparation.test.ts` | Muda | — |
| `.github/workflows/aws-platform.yml` | Muda | `publish.yml:190-195`; o `publish-teste.yml` da U4 |
| `scripts/workflows.test.ts` | Muda | — |

O como-fazer da conta de laboratório está no teto (799 de 800 palavras) e não muda: as trocas para a
conta de teste vão no `hub-teste.md` da U4.

### Os contratos que a unidade cria

- Parâmetro `GitHubEnvironment` da `PreparationStack`: `String`, `AllowedValues: ['production',
  'teste']`, `Default: 'production'`. O `sub` passa a ser
  `repo:${repository}:environment:${environment}`.
- Entradas de `aws-platform.yml`: em `workflow_call`, `environment` `string` com padrão `production`;
  em `workflow_dispatch`, `type: choice` com `production` e `teste`. O trabalho usa
  `environment: ${{ inputs.environment || 'production' }}` e o grupo
  `aws-platform-${{ inputs.environment || 'production' }}`.

### As skills e a leitura

`aws-cdk`, `aws-iam` (`docs/reference/stack.md`, linhas de `aws-cdk-lib` e `aws-cdk`).

### A ordem do trabalho

1. **O parâmetro.** Critérios 2, 3.
   - **Referência a seguir:** o próprio `GitHubRepository` (`preparation.ts:107-110`).
   - **Testes:** em `preparation.test.ts`, a confiança passa a
     `repo:{GitHubRepository}:environment:{GitHubEnvironment}`; `releaseAdmits` recebe o valor do
     parâmetro; casos: o padrão admite `production` e recusa `teste`; `teste` admite `teste` e recusa
     `production`; `AllowedValues` é exatamente os dois.
   - **Mutações à mão:** trocar o padrão para `teste`: o caso do padrão fica vermelho; tirar
     `AllowedValues`: o caso dele fica vermelho.
   - **Pronto quando:** `cdk synth --quiet -o <pasta>` antes e depois; `diff` de `PlatformStack` e
     `LakeStack` vazio, e na preparação só o parâmetro e o `Fn::Join` (o protótipo deste cartão deu
     exatamente isso).
2. **A entrada do workflow.** Critério 4.
   - **Testes:** `workflows.test.ts`, caso novo: o trabalho usa a entrada, o padrão é `production`,
     a Publish chama sem entrada, e à mão só há as duas escolhas.
   - **Mutações à mão:** padrão `teste`: o caso fica vermelho.

### Como se prova

`node --test infra/aws/test/preparation.test.ts`; `node --test scripts/workflows.test.ts`; o `diff`
do `cdk synth`, colado no pull request. Reaplicar a preparação da produção sem o parâmetro novo deixa
o `sub` resolvido igual, e o CloudFormation não muda o papel.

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
| `packages/hub-api/src/status.test.ts` | Cria | — |
| `apps/server/src/hub/status/tables.ts` | Muda o `check` | — |
| `apps/server/migrations/` | Cria uma | `migrate` |

`infra/releases.sh:15`, `scripts/release-note.ts:13`, `scripts/check-docs-method.ts:59` e
`rollback.yml` conferem a forma curta por conta própria e ficam: só a produção os usa. As migrações
antigas guardam o `check` antigo no retrato delas, como sempre.

### Os contratos que a unidade cria

- `Version`: `^v\d+\.\d+\.\d+(-\d+-g[0-9a-f]{7,40})?$`, a saída de `git describe --tags --match
  'v*'` (C27: a entrada vem da imagem, conferida na configuração).
- `starts_version_format`: o mesmo padrão em SQL, com `[0-9]` como o de hoje. Na produção, a
  migração só afrouxa o `check`.

### As skills e a leitura

`drizzle`, `neon-postgres` (linhas de `stack.md` de `apps/server`); guia de dados, D5.

### A ordem do trabalho

1. **O regex e o check.** Critério 5.
   - **Testes:** `status.test.ts` do hub-api, os aceitos e recusados do critério; `status.test.ts` do
     servidor, `insertStart` com a forma longa grava, e uma forma recusada pelo regex é recusada
     pelo banco também (o `check`, por SQL direto).
   - **Mutações à mão:** tirar o grupo opcional do regex: o caso da forma longa fica vermelho; tirar
     do `check`: o caso do banco fica vermelho.
   - **Pronto quando:** `npm run generate -w apps/server` (`drizzle-kit generate`, D5) gera uma
     migração que só troca o `check`.

### Como se prova

Os dois testes acima; `migrate` contra o banco local.

### Parar se

A migração gerada mudar outra coisa além do `check`, ou o retrato do catálogo
(`platform/catalog.test.ts`) mudar: volta ao firstmate.

A leitura de Agentes e Apps (L27) sobre `packages/hub-api` e a migração é a revisão desta unidade.

## U4 O Hub de teste no servidor

**Base e modelo.** `main` com U2 e U3; Opus (segurança da publicação, dois scripts e cinco
workflows).

### As linhas da tabela

Linhas 5, 6, 7, 11. `infra/compose.yaml`, `infra/deploy.sh:10-11,101-133`, `infra/first-person.sh:10-14`,
`.github/workflows/publish.yml:112-141,197-242`, `restart.yml:18-29`, `rollback.yml`,
`infra/runner-job-started.sh`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `infra/compose.yaml` | Muda os 17 caminhos para `${CONEXUS_ETC:-/etc/conexus}` | `deploy.sh`, `first-person.sh` |
| `infra/compose.teste.yaml` | Cria | `environment.sh` |
| `infra/environment.sh` | Cria: o dono de `CONEXUS_ENV` | `deploy.sh`, `first-person.sh`, `publish-edge.sh` (U6) |
| `infra/deploy.sh`, `infra/first-person.sh` | Mudam | `publish.yml`, `restart.yml`, `rollback.yml`, `publish-teste.yml`; o firstmate à mão |
| `.github/workflows/publish.yml`, `restart.yml`, `rollback.yml` | Mudam: `CONEXUS_ENV: production` em cada passo que chama um script de `infra/`; na Publish, o trabalho `template` chama `builder-template.yml` | — |
| `.github/workflows/publish-teste.yml`, `builder-template.yml` | Criam | — |
| `scripts/workflows.test.ts`, `deploy.test.ts`, `deploy-compose.test.ts`, `first-person.test.ts`, `deploy-harness.ts` | Mudam | — |
| `docs/how-to/hub-teste.md` | Cria (inglês; a seção "Para o fundador" em português) | `docs/index.md` |
| `docs/how-to/hub-server.md:67` | Muda: `CONEXUS_ENV=production infra/first-person.sh` (fica com 799 palavras) | — |
| `docs/decisions/0085-the-test-installation.md` | Cria | — |
| `infra/runner-job-started.sh:5` | Muda o comentário: cita 0085 ao lado de 0035 e 0081 | — |
| `docs/index.md` | Muda: `[test](how-to/hub-teste.md)` e `[0085](…) test`; "Builder folder and Studio" vira "Builder, Studio" para caber em 500 | — |

Por comportamento: nenhuma rota, papel ou texto de tela muda; `tests/e2e` não é tocado.
`infra/setup-server.sh:16` cria só `/etc/conexus` e fica: o `hub-teste.md` diz como criar
`/etc/conexus-teste` (dono, modos), como o `hub-server.md` faz com os segredos.

### Os contratos que a unidade cria

- `infra/environment.sh`, lido por `deploy.sh` e `first-person.sh` com `source ./environment.sh`,
  depois do `cd "$(dirname "$0")"` que eles já fazem (`deploy.sh:10`, `first-person.sh:10`), e por
  `publish-edge.sh`, que roda da raiz da cópia sem `cd`, com `source "$(dirname "$0")/environment.sh"`:
  `production` dá
  `CONEXUS_ETC=/etc/conexus` e `compose=(docker compose --file compose.yaml)`; `teste` dá
  `/etc/conexus-teste` e `--file compose.yaml --file compose.teste.yaml`; vazio ou outro valor
  termina com `unknown CONEXUS_ENV: <valor>; set production or teste` e status 1. Exporta
  `CONEXUS_ETC`. Os caminhos de `--file` são relativos a `infra/`.
- `infra/compose.teste.yaml`: `name: conexus-teste` e, em `services.hub.environment`,
  `HUB_PUBLIC_ORIGIN: https://teste.conexus.fun`, `HUB_APPS_NAMESPACE: conexus-apps-test-hub`,
  `HUB_TOOLS_ORIGIN: https://tools-test-hub.conexusapp.tech`, `HUB_APPS_DOMAIN: apps.invalid` (até
  a U6).
- `publish-teste.yml`: `on.push.branches: [main]` com `paths-ignore: [releases/note.md, 'docs/**',
  'knowledge/**', '.agents/**', '*.md']`; grupo `hub-teste`, `cancel-in-progress: false`; trabalhos
  `image` (máquina do GitHub, `fetch-depth: 0`, `CONEXUS_VERSION` de `git describe --tags --match
  'v*'`, pacote `ghcr.io/developmentconexus-ops/conexus-hub-teste:<commit>`, guarda dez desse
  pacote), `template` (chama `builder-template.yml`, passando `secrets: E2B_API_KEY`), `aws-platform`
  (chama `aws-platform.yml` com `environment: teste`), `deploy` (`[self-hosted, hub]`,
  `environment: teste`, `CONEXUS_ENV: teste`; checkout com `fetch-depth: 0`, como `rollback.yml:64-67`;
  o primeiro passo roda `git fetch --no-tags origin +refs/heads/main:refs/remotes/origin/main`, depois
  `newer="$(git log --format=%H "$GITHUB_SHA..origin/main" -- . <as exclusões do paths-ignore>)"` (a
  atribuição para o passo se o `git log` falhar) e recusa quando `newer` não está vazio; cada entrada
  vira `':(exclude)<entrada>'`, e o `*.md` vira `':(exclude,glob)*.md'`, só da raiz, como o GitHub lê;
  depois
  `infra/deploy.sh "$REFERENCE" "$TEMPLATE"`). Um merge só de documentos não move o Hub de teste nem
  barra o deploy em curso. Nenhum
  `releases.sh record`, nenhum `contents: write`.
- `builder-template.yml`: `on.workflow_call` com `secrets.E2B_API_KEY` obrigatório e
  `outputs.template.value: ${{ jobs.template.outputs.template }}`; o trabalho é o `template` de hoje
  (`publish.yml:117-141`), passos iguais.

### As skills e a leitura

Docker e cloudflared (`stack.md:141-142`); guia de segurança, S36 e S40.

### A ordem do trabalho

1. **A raiz e o ambiente.** Critérios 6, 7, 8.
   - **Referência a seguir:** o protótipo deste cartão (decisão 1 do firstmate).
   - **O que entra:** `environment.sh`; `deploy.sh` e `first-person.sh` trocam a linha `compose=(…)`
     pelo `source`, e `deploy.sh:106,113,128` usam `$CONEXUS_ETC`; `CONEXUS_ENV: production` nos
     passos da Publish, de Reiniciar e de Voltar atrás.
   - **Testes:** `deploy-compose.test.ts`: as asserções de caminho fixo (`'/etc/conexus/secrets/…'`)
     passam a ler o YAML interpolado com cada ambiente; com `production`, os caminhos e valores de
     hoje; com `teste`, nenhum `/etc/conexus/` e os valores do critério 6. `deploy.test.ts`,
     `first-person.test.ts`: sem a variável e com valor desconhecido, recusa antes do Docker; segredo
     que falta com `teste` nomeia `/etc/conexus-teste`; um caso roda `bash infra/deploy.sh` com a raiz
     do repositório como pasta atual, como `publish.yml:218` chama (o `deploy-harness.ts:23` chama por
     caminho absoluto e não veria um `source` errado).
   - **Mutações à mão:** tirar `compose.teste.yaml` da lista de `teste`: o caso do projeto fica
     vermelho; trocar um caminho do `compose.yaml` de volta para `/etc/conexus/`: o caso de nenhum
     caminho da produção fica vermelho; pôr um padrão `production` no `environment.sh`: o caso sem a
     variável fica vermelho.
2. **O template chamado.** Critério 10. `builder-template.yml`; a Publish chama com
   `secrets: E2B_API_KEY: ${{ secrets.E2B_API_KEY }}`. Os casos de `workflows.test.ts:109-116`
   (máquina nova), `:118-124` (a contagem de checkouts), `:173-182` (o template depois da imagem) e
   `:184` (a chave só no passo do build) passam a ler também `builder-template.yml`, com as mesmas
   regras.
3. **O workflow do teste.** Critério 9.
   - **Testes:** `workflows.test.ts:213` vira: só `publish.yml` (a nota) e `publish-teste.yml` (o
     `main`, com o `paths-ignore` exato) fazem um push chegar ao runner do servidor. `:226` vira: todo
     trabalho no runner tem `environment` `production` ou `teste`, só os de `publish-teste.yml` usam
     `teste`, e todo passo que chama `infra/*.sh` ou `tooling/infra/*.sh` (`rollback.yml:86`) tem `CONEXUS_ENV`
     igual ao ambiente do trabalho.
     Casos novos: nenhum trabalho do `publish-teste.yml` tem `contents: write`; a imagem e a guarda
     de dez usam `conexus-hub-teste`; as exclusões da conferência do deploy são as do `paths-ignore`, com o `*.md` mapeado para
     `':(exclude,glob)*.md'`; o checkout do deploy tem `fetch-depth: 0`; o `git log` é atribuído antes
     do teste do vazio.
   - **Mutações à mão:** tirar `CONEXUS_ENV` do `deploy`: vermelho; trocar o pacote para
     `conexus-hub`: vermelho (a guarda de dez apagaria versões da produção); tirar uma exclusão da
     conferência: vermelho.
4. **O registro e o como-fazer.** Critérios 11, 20 e 21. `0085` (até 350 palavras): o Hub de teste a cada
   merge, no mesmo runner, com o ambiente `teste`, a decisão B do fundador e o que o token do
   GitHub com `packages: write` alcança (os pacotes do repositório inteiro, guardado pelo teste do
   pacote). `hub-teste.md` (até 800 palavras): uma tabela com cada segredo de `compose.yaml`, cada
   linha de `hub.env` e de onde vem no teste; as trocas dos passos 1, 3 e 5 de
   `aws-conta-de-laboratorio.md` para a conta de teste (`GitHubEnvironment=teste`, a chave em
   `/etc/conexus-teste/secrets/hub_aws_credentials`, `--env teste`, regra de galho só `main`); a
   primeira pessoa com `CONEXUS_ENV=teste infra/first-person.sh`; e as chaves do Cloudflare do teste
   com o papel e o escopo de cada uma (decisão A): a do Hub, Workers Namespace Editor só em
   `conexus-apps-test-hub`; a da borda, Editor só nos Workers `conexus-dispatcher-teste` e
   `conexus-outbound-teste`, Workers Namespace Editor só em `conexus-apps-test-hub`, e
   `Workers Routes Write` da zona só no primeiro deploy, que cria a rota. Um Worker novo pede `Admin`
   da conta, então o primeiro deploy da borda de teste é do firstmate, antes de a chave presa existir.
   A conferência do critério 21 fecha a lista. Dos passos da conta de laboratório,
   valem para a conta nova o 1, o 2 (só `us-east-2`), o 3 e o 5; o 4 e o 6 trocam peças que só a conta
   antiga tinha e ficam de fora.

### Como se prova

`node --test scripts/deploy.test.ts scripts/deploy-compose.test.ts scripts/first-person.test.ts
scripts/workflows.test.ts`; `actionlint` nos workflows; `npm run docs`. Depois do merge e da
preparação, o critério 11 pelo firstmate.

### Parar se

Um caminho ou valor do Compose da produção mudar; o `hub-teste.md` passar de 800 palavras; ou a
guarda de dez do pacote novo pedir o acesso de Admin (`hub-server.md:74`): o firstmate dá o acesso.
Se o fundador escolher a B (b), a U4 volta ao cartão com o runner `hub-teste`. Se a medida do
servidor mostrar que dois Hubs não cabem na memória ou no disco, a U4 não sobe e volta ao fundador.
Se a chave presa a `conexus-apps-test-hub` não conseguir enviar os arquivos estáticos de um app
(`apps/server/src/platform/cloudflare.ts:157`, `/workers/assets/upload`), ela fica com a permissão
da conta, como na página aprovada antes desta emenda, e o firstmate avisa o fundador.

## U5 O sufixo dos apps de teste

**Base e modelo.** `main` depois do merge de
https://github.com/developmentconexus-ops/conexus/pull/1635, com G2; Opus (contrato entre hub-api,
servidor, telas e borda). Releia na base os sete arquivos que a pilha do acesso muda. Começa só depois
do teste de rota.

### As linhas da tabela

Linha 9. `packages/hub-api/src/address.ts:23-38` (reservados), `:122-130` (`hostLabelOf`),
`:152-154` (`appHostOf`); `apps/server/src/platform/config.ts:39-44,121,171,251`;
`platform/http.ts:55`; `apps/edge/src/dispatch.ts:236-244`; `dispatcher.ts:80`; `tools.ts:20`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `packages/hub-api/src/address.ts`, `companies.ts` (`CompanyDetail`), `index.ts` | Muda | todo `appHostOf` e `hostLabelOf` abaixo |
| `apps/server/src/platform/config.ts`, `test-database.ts`, `main.ts:169,183,192,207` | Muda `appsDomain` para `apps: AppsAddress` | cada leitor abaixo, e os testes `hub/apps/conference.test.ts`, `hub/identity/companies.test.ts`, `hub/projects/app-invitations*.test.ts`, `projects.test.ts`, `preview-address.test.ts`, `platform/config.test.ts` |
| `apps/server/src/hub/projects/` `hosts.ts`, `app-access.ts`, `project-view.ts`, `projects.ts`, `public.ts` | Muda | — |
| `apps/server/src/hub/apps/` `conference.ts`, `handoff.ts` | Muda | — |
| `apps/server/src/hub/identity/` `companies.ts`, `company-routes.ts`, `nickname.ts` | Muda | — |
| `apps/server/src/platform/http.ts`, `publish-test-app.ts` | Leem `apps.domain` (o CSP `https://*.<domínio>` cobre os dois) | — |
| `packages/agents/src/builder/tools/publish.test.ts:7,16,83` | Muda (a assinatura de `hostLabelOf`) | — |
| `apps/web/src/hub/projects/name-step.tsx`, `identity/company-general.tsx`, `identity/welcome-company.tsx`, `identity/enter-company.ts`, `apps/web/src/platform/fixtures.ts`, `apps/web/sweep-*.ts`, `apps/web/layout-*.ts` | Muda | — |
| `apps/edge/src/dispatch.ts`, `dispatcher.ts`, `tools.ts`, `test-edge.ts`, `worker-configuration.d.ts`, `wrangler.jsonc` (`"APPS_LABEL_SUFFIX": ""`), `clone/worker.ts:68-86` (o objeto `satisfies Env`) | Muda | — |
| `tests/e2e/app-open.test.ts:17,175`, `preview-host.test.ts:18`, `live-hub.ts:100`, `app.test.ts:48`, `apps-edge.ts:306`, `apps-journey.ts:86-87`, `versions.test.ts:60` | Muda o `appsDomain:` ou o ambiente da borda de cada Hub de teste; `apps-journey.ts:86-87` lê o rótulo com `appHostOfHostname` e `versions.test.ts:60` monta o endereço com `appHostOf`, em vez de juntar ou tirar `.${TEST_APPS_DOMAIN}` à mão | `check:local` com os cinco testes que abrem um app: `app-open`, `preview-host`, `app`, `refusals` e `versions` (os dois últimos importam `apps-journey.ts` e `apps-edge.ts`). Os outros dez que importam `live-hub.ts` só veem o campo renomeado, que o verificador de tipos prova; o CI os roda |

### Os contratos que a unidade cria

- Em `address.ts`: `TEST_HUB_SUFFIX = '-test-hub'`; `AppsLabelSuffix = z.enum(['', TEST_HUB_SUFFIX])`;
  `AppsAddress = z.object({ domain: AppsDomain, labelSuffix: AppsLabelSuffix })` (o `AppsDomain` passa
  do servidor para cá, um dono, C26).
- `hostTailOf(apps: AppsAddress): string` devolve `${labelSuffix}.${domain}`, o que vem depois do
  rótulo em todo host sob o domínio dos apps.
- `appHostOf(input: { label: AppHost; apps: AppsAddress }): string` devolve
  `${label}${hostTailOf(apps)}`.
- `appHostOfHostname(hostname: string, apps: AppsAddress): AppHost | undefined`, o inverso de
  `appHostOf`, ao lado de `testAppOfHost` (`address.ts:142-148`, a mesma forma): o host que não
  termina em `hostTailOf(apps)`, ou cujo resto não é um `AppHost`, dá `undefined`.
- `hostLabelOf(input: { name; nickname; apps: AppsAddress })`: a sobra desconta também
  `labelSuffix.length`.
- `isReservedNickname`: verdadeiro também quando `` `-${nickname}` `` termina em `TEST_HUB_SUFFIX`
  (cobre `test-hub` e `acme-test-hub`).
- Configuração: `HUB_APPS_LABEL_SUFFIX: AppsLabelSuffix.default('')`. Borda: `APPS_LABEL_SUFFIX`,
  lido uma vez com `AppsLabelSuffix.parse` (C27) num `AppsAddress`; `onHostOf` passa a ser
  `appHostOfHostname(url.hostname, apps)`, e o host das ferramentas
  `${TOOLS_LABEL}${hostTailOf(apps)}`. Nenhum arquivo fora de `address.ts` junta o sufixo e o
  domínio, nem os tira de um host (C26).
- `CompanyDetail.apps: AppsAddress` no lugar de `appsDomain`.
- O arquivo modelo é `address.ts`: C23 (`HostLabel` marcado), C26 (uma regra do endereço, a escrita
  e a leitura) e C21 (não há estado) se cumprem.

O nome novo do campo obriga cada leitor a mudar: o verificador de tipos acha todos (migrar os
chamadores e apagar o antigo na mesma onda).

### As skills e a leitura

`typescript-best-practices`; `wrangler` e `workers-best-practices` para `apps/edge`; nenhuma peça de
`ui/` muda.

### A ordem do trabalho

1. **O endereço.** Critérios 12, 13. `address.ts` e os seus testes; o apelido reservado em
   `nickname.ts` e no teste dele. **Mutações à mão:** tirar o desconto do sufixo em `hostLabelOf`: o
   caso dos 63 caracteres fica vermelho; trocar a conferência do apelido por `endsWith('-test-hub')`:
   o caso `test-hub` fica vermelho; em `appHostOfHostname`, tirar o sufixo do rabo (a forma do
   `onHostOf` de hoje): a ida e volta com sufixo e a recusa do host da produção ficam vermelhas;
   tirar a conferência `endsWith`: a recusa de um host de outro domínio com rabo do mesmo tamanho
   fica vermelha; em `appHostOf`, tirar o sufixo: a ida e volta com sufixo fica vermelha.
2. **O Hub.** Critério 15. A configuração e cada leitor do raio; `CompanyDetail`; as três telas. Os
   testes de hoje passam com a troca do nome do campo, sem mudar o que esperam.
3. **A borda.** Critério 14. `onHostOf` chama `appHostOfHostname`, e o host das ferramentas usa
   `hostTailOf`; `Env` ganha `APPS_LABEL_SUFFIX`
   por `wrangler types`, nunca à mão. **Mutações à mão:** ignorar o sufixo em `onHostOf`: o caso de
   `-test-hub` fica vermelho.

### Como se prova

`address.test.ts`, `nickname.test.ts`, `dispatcher.test.ts`, `tools.test.ts`, os testes das três telas
e `npm run check:local -- tests/e2e/app-open.test.ts tests/e2e/preview-host.test.ts
tests/e2e/app.test.ts tests/e2e/refusals.test.ts tests/e2e/versions.test.ts`.

### Parar se

Um leitor de `appsDomain` precisar de outra coisa além de `domain` ou do endereço inteiro; a pilha do
acesso ter mudado `appHostOf`; a consulta só de leitura do firstmate achar um apelido da produção
que seja `test-hub` ou termine em `-test-hub` (volta ao fundador); ou a mesma consulta no banco do
Hub de teste, antes do G3, achar um apelido assim ou um `host_label` com mais de 46 caracteres (63
menos `--previa` e o sufixo), que o G2 deixou nascer sem o desconto: volta ao firstmate, porque o
apelido não muda depois de escolhido (`nickname.ts`, `COMPANY_NICKNAME_SET`).

A leitura de Agentes e Apps (L27) sobre `packages/hub-api` é a revisão desta unidade.

## U6 A borda de teste

**Base e modelo.** U5; Sonnet.

### As linhas da tabela

Linha 10. `apps/edge/wrangler.jsonc`, `wrangler.outbound.jsonc`, `example/wrangler.jsonc`,
`infra/publish-edge.sh:35-66`.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |
| `apps/edge/wrangler.jsonc`, `wrangler.outbound.jsonc` | Muda: `env.teste` | `publish-edge.sh` |
| `apps/edge/worker-configuration.d.ts` | Muda: gerado por `wrangler types` (`apps/edge/package.json:7`, `--check`) | — |
| `apps/edge/example/wrangler.jsonc` | Fica: o exemplo vai sem `--env`, com o nome `conexus-example` que o despachante procura (`dispatch.ts:33,190`) | `publish-edge.sh` |
| `infra/publish-edge.sh` | Muda: o `source` de `environment.sh`, os arquivos em `$CONEXUS_ETC`, `--env teste` no muro, no `secret put` e no despachante | `publish.yml:228-242`, `rollback.yml`, `publish-teste.yml` |
| `infra/compose.teste.yaml` | Muda: sai `HUB_APPS_DOMAIN: apps.invalid`, entra `HUB_APPS_LABEL_SUFFIX: -test-hub` | — |
| `.github/workflows/publish-teste.yml` | Muda: trabalho `edge` depois do `deploy` | — |
| `scripts/publish-edge.test.ts`, `workflows.test.ts` | Mudam | — |

### Os contratos que a unidade cria

`env.teste` do despachante: rota `*-test-hub.conexusapp.tech/*`; `DISPATCHER` em
`conexus-apps-test-hub` e `TOOLS` em `conexus-tools-test-hub`, os dois com o muro `conexus-outbound-teste`;
`vpc_services` com o id do serviço VPC de teste; `secrets.required: ["APP_LOGIN_KEY"]`; `vars`:
`HUB_PUBLIC_ORIGIN: https://teste.conexus.fun`, `APPS_DOMAIN: conexusapp.tech`,
`APPS_LABEL_SUFFIX: -test-hub`, `TOOLS_ACCESS_AUD` do app do Access de teste. `env.teste` do muro:
vazio (o nome vira `conexus-outbound-teste`). Com `teste`, o exemplo vai com
`--dispatch-namespace conexus-apps-test-hub` e sem `--env`. O trabalho `edge` do `publish-teste.yml`:
`environment: teste`, `CONEXUS_ENV: teste` e a ação de instalação com `ignore-scripts: 'true'`
(`.github/actions/install/action.yml:4-5,15`).

### As skills e a leitura

`wrangler`, `workers-best-practices` (`stack.md:70`).

### A ordem do trabalho

1. **Os ambientes.** Critérios 16, 19. Os dois `env.teste`; o caso novo roda o `--dry-run` com e sem
   `--env teste` e compara as ligações; o caso dos valores divididos lê `compose.teste.yaml` e o
   `env.teste` e importa `TEST_HUB_SUFFIX` do hub-api. **Mutações à mão:** apontar o muro do teste
   para `conexus-outbound`: vermelho; mudar a origem só num dos dois arquivos: vermelho.
2. **O script.** Critério 17. O `source` de `environment.sh`; sem a variável, recusa antes do
   Wrangler. **Mutações à mão:** tirar `--env teste` do `secret put`: vermelho; pôr `--env teste` no
   exemplo: vermelho; pôr um padrão no `environment.sh`: vermelho.
3. **O workflow.** Critério 9. O trabalho `edge`; os casos da U4 já cobrem o ambiente e o
   `CONEXUS_ENV`; caso novo: o `edge` do teste instala com `ignore-scripts`.

### Como se prova

`node --test scripts/publish-edge.test.ts scripts/workflows.test.ts`;
`npx wrangler deploy --dry-run --env teste` em `apps/edge`. Depois do merge, o critério 18 pelo
firstmate: um app de teste abre, e `curl -sI` num host de app da produção mostra o despachante da
produção.

### Parar se

O id do serviço VPC de teste ou o AUD do Access não existirem ainda: o firstmate os cria antes; o
`wrangler` não rodar com `ignore-scripts`; ou o critério 18 mostrar o despachante da produção num host
`-test-hub`: a rota não vale como a documentação diz, e o cartão volta ao fundador.

## G2 O ponto de conferência

Depois da U4: `npm run check:local` com os testes de `scripts/` tocados e
`infra/aws/test/preparation.test.ts`; `actionlint`; o `diff` do `cdk synth` e o do YAML do Compose
da produção, vazios, no corpo do pull request.

## G3 O ponto de conferência

Depois da U6: `npm run check:local -- tests/e2e/app-open.test.ts tests/e2e/preview-host.test.ts
tests/e2e/app.test.ts tests/e2e/refusals.test.ts tests/e2e/versions.test.ts` e os testes das pastas
tocadas; `wrangler deploy --dry-run` com e sem
`--env teste`.
