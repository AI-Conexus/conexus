# Mudanças do método

Em 2026-10-31, sobre as correções do método que a auditoria do mesmo dia propôs: "Sim, menos sobre o prompt do builder não vou mexer nisso agora". Entram o passo do nativo no conserto, o conserto que acrescenta uma peça virar unidade de cartão curto, a página do fundador só com células abertas pelo autor do estudo, a atualização da prateleira e do `stack.md` a cada troca do pin do Mastra, o registro da palavra do fundador sobre os eventos `om_*_failed`, a investigação de teste instável em vazamento, recusa ou isolamento e a QA curta num conserto que muda tela. O prompt do Builder fica como está.

Em 2026-10-31, sobre os eventos `om_*_failed` do Mastra, que chegam ao navegador como o Mastra os manda e carregam o texto cru do fornecedor, contra a regra C51 do guia de código: "Pra mim tem que deixar o nativo mesmo". É o conflito que a regra C75 manda registrar para o fechamento; fica na lista de fechamento do pull request que o registra, e o teste de `conversation.test.ts` passa a dizer no nome o que confere.

Em 2026-11-08, ao estudo do caminho de uma escrita da 24.5, à pergunta `D3` (as regras novas): "okay". À pergunta 1 do mesmo estudo: "Não é só a gente fazer a correção, é a gente analisar se a correção é mudar alguma arquitetura, fluxos, folder structure, alguma regra ... não vai ser um patch nem uma gambiarra." À `D6` (a frase de uma recusa): "se a gente for querer traduzir cada erro para cada conector, para cada erro, a gente teria que montar uma frase. Eu não sei se faz sentido ... ao invés de voltar ao erro original." Lido pelo firstmate: entra a decisão 0062, que emenda a 0056 (a escrita declara `uncertain`, `mark` e `idOf`), e, entre duas etapas do trilho da fronteira (L20), duas regras: no guia de código, a falha que o modelo lê leva a resposta inteira do fornecedor, como erro da ferramenta, sem frase por conector ou por erro; no guia de testes, o dublê de um conector responde com corpos gravados do serviço real, com valores inventados (https://github.com/AI-Conexus/conexus/pull/858). A 24.5 em construção leva esse comportamento pelo seu cartão.

Em 2026-11-08, ao estudo do kit de conectores contra as referências, às perguntas 2 (o `fixed` na 0062) e 3 (a 0062 com as três funções `uncertain`, `mark` e `idOf`): "2 sim / 3 sim". Antes de responder: "eu só quero entender se a gente realmente está utilizando tudo nativo, implementando conforme os repositórios ... Se tiver, então eu aprovo sim." Lido pelo firstmate: a 0062 passa a levar os campos `fixed` de uma operação (a issue 860) e ganha no "Reabre quando" o fornecedor que aceita uma chave contra repetição.

## Mudança de método: um pull request por grupo de unidades

Em 2026-11-09, como mudança de método (L20), o fundador disse: "eu queria fazer é mudar a nossa regra de toda o 1C1PR, 1CI, né? Eu acho que seria no mínimo um conjunto de 3 etapas, tipo 1, o 2, o 3. Aí sim poderia subir um PR e aí rodar CI e tudo. Lógico que o nosso teste, né? A gente faz testes, né? Tipo, do 1, a gente teria fazer e testar e validar. Mas eu falo realmente subir e utilizar o CI, sabe? Para ser mais rápido, mais efetivo." E, aprovando o formato que o firstmate propôs (o cartão segue como pull request só de documentos, aprovado antes de qualquer código; o build vai num pull request por etapa, ou por grupo de unidades quando a etapa é grande; um commit por unidade, cada uma construída, testada e validada antes do seu commit; o revisor Opus lê commit a commit; o CI roda uma vez, no fim; o merge guarda os commits): "Sim, por exemplo U1, U2 e U3 seriam um PR por exemplo". Muda a L9, a L13 e as skills `conexus-build`, `conexus-review` e o cartão leve do padrão.

## Mudança de método: o trilho do Assistente

Em 2026-11-10, como mudança de método (L20), sobre o Assistente: "Então, eu só quero deixar ela funcional para o pessoal, enquanto a gente foca no builder, igual a gente está fazendo." À pergunta se o Assistente ganha uma trilha própria na regra de entrega para construir ao lado do Builder (A) ou espera a frente do Builder (B): "A". A opção A: o Assistente vira um quarto trilho, `assistente`, ao lado da fronteira, do padrão e do desenho, com uma etapa em construção e o marcador `Trilho: assistente` no cartão (L1, L5). Muda a L1 e a L5, em https://github.com/AI-Conexus/conexus/pull/955.

## Mudança de método: o estudo lê o código das referências

Em 2026-11-11, como mudança de método (L20), depois de ver que o estudo do Assistente não abriu o código do Mastra Code e do Factory para a parte de arquivos: "Então, mas por que que você não abriu o código deles? Nosso study não tem isso de realmente utilizar e ver os repositórios de referências por dentro, ver como que eles fazem o código. Isso sempre foi uma premissa que eu achei que a gente estava seguindo. Quero que você verifique, tanto no study quanto no scope, para quando ir para o builder já ir muito bem informado de como vai ser feito. E lendo as skills nativas de acordo com o nosso stack." Antes, no mesmo dia: "vamos fazer igualzinho o Master Code faz, o Factor faz. Tem que ser igual, não é igual, né? Mas utilizar bem como referência e ver como eles fazem o código e utilizam o seu curso nativos do Master." Muda as skills `conexus-study`, `conexus-scope` e `conexus-review`: toda linha construída tem o rastro do código da referência mais próxima (`arquivo:linha`, lido), o cartão cita as linhas que cada unidade segue e as skills que o builder carrega, e a revisão devolve a falta como Bloqueia.

## Mudança de método: o quadro de desenho do diagrama

Em 2026-11-11, como mudança de método (L20), depois do estudo do diagrama sob a CSP do Hub (a recusa do `<style>` e dos atributos `style` que o `mermaid` põe na página, e as opções D, A, E e F), o fundador escolheu o quadro de desenho isolado: "D". O Hub passa a aceitar `'self'` em `frame-src`, só para o quadro de desenho da conversa, servido com a sua própria política; a página do Hub mantém `style-src 'self'`. Muda a S24 (`docs/guides/security.md`).

## Mudança de método: a revisão compara tudo o que foi construído com as referências

Em 2026-11-11, como mudança de método (L20), depois de uma decisão de paginação do Sync tomada sem abrir o código das referências (Airbyte e Nango encerram a leitura numa página vazia; o erro foi escolha nossa): "Quero que ela, não sei na nossa skill, mas ela tem que ler tudo que a gente implementou. comparar e comparar com as referências, verificar se a gente não criou lógica paralela, não utilizou nada que não precisava, não, e se a gente seguiu realmente as práticas da engenharia de software e as referências. As referências são porque foram times de engenharia, então a gente tem que seguir." Muda a skill `conexus-review`: o passo 5 lê todo arquivo do diff, abre o código da referência no rastro de cada peça construída e compara a lógica, procura lógica paralela, o que não era preciso e a prática de engenharia, e o veredito ganha a seção "Comparação com as referências"; divergência que o cartão não registra é Bloqueia.

Palavras do fundador movidas das regras dos guias para este registro (L20, L21), em 2026-11-13: code C79, "não vai ser um patch nem uma gambiarra" (2026-11-08), ao `D3` do estudo, "okay", ao `D6`, "voltar ao erro original", e, em 2026-11-09, aos `D1` a `D5` da resposta de escrita, "Aprovo"; delivery L1, "1. Sim" (2026-10-27), "1. Sim" (2026-10-30), "A" e "a" (2026-11-02), "A" (2026-11-10); delivery L20, "2. Sim" (2026-10-30); design V5, "Aprovo" (2026-11-01) e, nas duas exceções, "B" (2026-11-02); design V30, "3. Okay" e "4. Sim" (2026-10-20), "1. A 2.quebra de linha diva sumir 3. B" (2026-10-25), "D. D1" (2026-10-26).

Quatro decisões de método da auditoria dos guias, em pull request só de documentos (L20), em 2026-11-13: (1) uma mudança pequena que usa uma peça nativa já em uso, sem contrato, tabela, migração, tela nova nem segurança, e que cabe numa PR, dispensa o cartão, com a linha da tabela de referência registrada na PR e conferida pelo revisor; (2) uma regra contradita por uma biblioteca instalada ou por uma referência na versão fixada se corrige já, em PR só de documentos, sem esperar o fechamento, as palavras do fundador saem dos guias para este registro e o teto do guia de entrega sobe para 2.200 palavras; (3) o estilo da casa vale para o código copiado do Mastra Code ou do Factory, com a lista de adaptação em `bring.md`; (4) prompts vazados, Kiro, Mitra e G4 OS são fontes não oficiais, que mostram um formato e nunca um comportamento: "1. Sim 2. Sim 3. Sim 4. Sim"

Três correções de documento da auditoria dos guias, nesta mesma pull request só de documentos (L20), em 2026-11-13: (4.1) `docs/reference/stack.md` cita o Mastra 1.82 (`mastra-1.82`) e não o fork, com as linhas reabertas na estante; onde a linha não existe mais, "—"; (4.2) `docs/architecture.md`, a decisão `[0031]` vira `[0056]`; (4.3) a frase do plano da Neon sai de data D27 para a decisão 0009: "Aprovadio"

Três mudanças de CI, em pull request de método (L20) que entra com o rótulo `emergência`, em 2026-11-13. Palavra do fundador, ao perguntar por que o desenvolvimento está lento: "eu quero que você faça uma análise ... qual que está sendo o nosso gargalo, só para a gente se organizar e estruturar e começar a parecer que as coisas estão andando"; sobre a lista de 13 decisões de método (o firstmate leu a lista a ele): "Aprovado". Os itens 1 a 3 da lista dizem: (1) pull requests só de documentos pulam os testes (filtro de caminho, como o Mastra); (2) o próximo cartão não fica vermelho enquanto o pull request está em rascunho; (3) o construtor roda a verificação estática local antes de empurrar. O que o firstmate decidiu ao construir, sem palavra do fundador: o filtro conta como documento só `docs/`, `.agents/` e `AGENTS`, `CLAUDE`, `README` e `PRODUCT` na raiz; o rótulo fica como era (todo rótulo reroda o CI); `npm run check` é o nome da verificação local.

Decisões de método da análise do gargalo, à lista de treze decisões, em pull request só de documentos (L20), em 2026-11-13: (4) as mudanças de método saem num pull request só de documentos por semana, além dos fechamentos (delivery L20); (6) quem constrói lê só as linhas da sua unidade nas tabelas do topo do cartão (`conexus-build`, `conexus-scope`); (8) o cartão tem teto de 2.500 palavras por unidade, sem contar a página do fundador, e o cartão da Ontologia perde o que nenhum builder lê (delivery L24, L21); (9) a revisão de cada pull request fica, e a revisão da etapa lê só a tabela de referência inteira e as costuras entre os pull requests, sem reler diff aprovado (delivery L9, `conexus-review`); (10) o fechamento vai no último pull request da etapa, em todo trilho, e a revisão de saúde do CI passa a ser semanal (delivery L19, L27, `docs/how-to/ci-health.md`); (11) o modelo do cartão leva "ao apagar" em toda chave estrangeira, um critério com teste nomeado para cada invariante dito em prosa e a pergunta 9 do leitor (`card.md`); (12) o firstmate decide o técnico reversível em todo trilho, com a evidência e o jeito de desfazer, e o fundador fica com produto, gasto, segurança, permissões de tabela, uso ao vivo, palavra de merge e as decisões dele (delivery L6, code C75): "Aprovado". À página do fundador no cartão, sem teto: "Deixa livre por enquanto"

A frase do fundador de 2026-10-16, "Só na C que a parte tecnica eu quero sim saber e decidir", fica substituída pela decisão 12 acima, de 2026-11-13: o técnico reversível é do firstmate em todo trilho.

Palavras do fundador movidas do modelo do cartão para este registro (L21), em 2026-11-13: a linha de cada gravação na tabela de falhas, "A-A" (2026-10-15).

## Mudança de método: o Stryker deixa de rodar por unidade

Em 2026-11-13, como mudança de método (L20), sobre o Stryker em toda revisão de unidade, o fundador disse: "avalia sua real necessidade, motivo e quais dados comprovados que vale a pena continuar ou, por exemplo apenas no final da etapa. Porque a cada U demora muito". À recomendação (parar a mutação automática do Stryker por unidade e no fechamento da etapa; manter as mutações à mão das linhas-chave na revisão e na construção; deixar o Stryker só como ferramenta manual opcional): "Aprovo recomendação". A evidência: em 95 relatórios nenhum sobrevivente do Stryker era defeito de produção, as execuções levam de 40 a 60 minutos ou mais, e nenhuma referência roda mutação por pull request. Mudam o T27, o passo 4 da skill `conexus-review`, o passo 6 da skill `conexus-build` e `scripts/quality.ts` (a mutação só com `--mutate`; `--fast` segue aceito).

## Mudança de método: toda referência com prova da situação

Em 2026-11-13, como decisão dele no meio da etapa (L6) e mudança de método (L20), sobre as referências dos estudos, depois de pegar o discover de banco (JDBC) do Airbyte citado como se valesse para todo tipo de conector e os limites da saúde da Ontologia (nova prova a cada 24 h, alerta depois de 3 falhas, acesso perdido à parte) tirados dos horários de sincronização do Airbyte, das checagens de saúde de dados da Palantir e da renovação de token da Nango, que são outras situações, o fundador disse: "Olha, eu acho que essas suas referências em como você está buscando está muito superficial, tá bom? Porque muitas vezes você me trouxe recomendações, porque, por exemplo, eu estava falando de conector e você viu em alguma referência alguma outra coisa que nem era especificamente de conector, era uma coisa muito específica e trouxe falando que essa referência faz. Então, isso é meio que me desvia da solução óptima. Porque muitas vezes fala, não, a referência faz, mas ela faz em outra situação, nada a ver. Então, cara, eu não quero mais isso, eu quero que você me traga baseado em provas. Provas de onde você trouxe realmente é isso, entendeu? Igual, essa saúde da ontologia, cara, é uma coisa muito difícil da gente implementar se a gente não tiver realmente provas e como uma referência realmente faz. Só a gente implementa um jeito que não é real, que vai dar mais dor de cabeça. Enfim, eu quero todas, isso pode atualizar a nossa metodologia ou como a gente faz essa pesquisa, se for uma skill de pesquisa de referências, se quiser criar, mas ela, cara, ela não pode, ela tem que ser 100%. Ou realmente tem, ou não tem. Ou se tiver de uma diferença, por exemplo, de um caso específico, ela traz isso, não me dá esse mislead." Mudam a skill `conexus-study` (passos 2, 7 e 8; em `references/sources.md`, a situação de cada referência com o rótulo "mesma situação", "situação diferente: <a diferença>" ou "não faz", e a passagem de verificação por um leitor que não escreveu o estudo; em `references/report.md`, a tabela de referência, a linha da passagem e a lista de cobertura) e o passo 5 da skill `conexus-review`, que só aponta para ela. Os estudos já feitos não são reescritos.

Mudança de método do CI, em dois pull requests (L20) que entram com o rótulo `emergência`, em 2026-11-14. O fundador, sobre o estudo do CI (itens A, C e F da seção 5): "PRA HOJE, qUERO NOSSO CI nível empresas com time de egneharia, nivel repositórios Open sOURCE. Bem implementado, feito. sEM REDUNDANCIA E implementação flaky. Seguindo padrão da industria em CI Pipeline. A.Sim C Sim f. Verificar e vericvixar criticamnente com /pstack:poteto-mode redesign from zero se realmente é necessário isso". O primeiro pull request separa o sinal de processo (o segundo cartão, a aprovação e o congelamento do método saem do `check` para o check `processo`, e só olham os trilhos que o pull request toca), não cancela a execução do `main` e dá nome ao arquivo do shard que falha em `raw-output`. O segundo põe uma segunda rodada só dos testes que falharam, marcada e registrada, fora dos testes de vazamento, recusa e isolamento (T4), e encurta o caminho crítico quando isso fica simples. O firstmate decidiu ao construir, sem palavra do fundador: o trilho de um pull request vem dos cartões que ele muda e dos arquivos de produto (L1); o item F, das linhas de remoção, e o B, dos testes de relógio real, ficam de fora.

Mudança de método do CI, em um pull request (L20) que entra com o rótulo `emergência`, em 2026-11-14. O fundador, sobre o estudo das linhas de remoção (nenhuma das referências roda uma porta de provas de remoção como a nossa; a mais próxima, o LibreChat, roda o Stryker só como aviso, sobre uma lista fixa de arquivos): "TIRA Tudo, tem alguma emporesa que tem isso?". Saem a regra das provas de remoção do guia de testes, o comando `npm run removals`, os trabalhos `removals-plan` e `removals` do CI e o rótulo `all-removals`, e as menções a ela nos guias, na skill `conexus-build` e em `docs/reference/boundaries.md`. A lista da T4 (`scripts/rerun-never.json`) fica exatamente como está; só o teste que a cruzava com `scripts/removals.json` sai. As mutações à mão na revisão (T27) ficam.

Mudança de método (L20): decisão 0032 removida. Em 2026-11-14 o fundador: "Remove essa decisão 32 de que toda hora fala que eu tenho que avisar se a empresa se os dados for sair do Brasil. Eu já sei, toda hora você ficar utilizando isso, pode excluir." Saem o arquivo `0032-data-leaving-brazil-told.md`, das decisões, sua linha em `docs/index.md`, a frase do aviso por escrito e as marcas "[0032]" na tabela de `docs/architecture.md` e as duas menções em `docs/decisions/agents/0068-mastra-tracing-in-its-own-database.md`. A tabela do que cruza para cada fornecedor fica, porque onde o dado vai é um fato.

Mudança de método (L20) e do roteiro, em 2026-11-14. O fundador, ao parecer do conselheiro de produto: "1A. Duas trilhas", "2A. Catálogo primeiro, Ontologia por cima", "3B. Identidade da empresa mais direção por app", "4A. Build semanal fixo"; à lista de cortes, "Aceito todos"; à cadência, "Nao precisa por agora". Sobre a direção, no mesmo dia: "a gente tem que estar muito bem alinhado para não ficar surgindo dúvidas [...] e nosso foco ser em desenvolver, não em ficar buscando outras alternativas de sair do roadmap. Mas para isso tem que ser muito bem definido e escolhido nossa direção." A L1 passa a dividir o trabalho em duas trilhas, Dados e Agentes e Apps, com um estudo aberto no máximo por trilha e a Plataforma em manutenção; cada trilha ganha uma página em `docs/steps/trilhas/`; o roteiro lista os marcos `D1` a `D6` e `A1` a `A6`, o que brilha primeiro, o que não se faz e a direção. A verificação `processo` ainda lê as marcas dos quatro trilhos antigos (L5) até um pull request próprio ensiná-la as duas trilhas.

Mudança do roteiro e da trilha Dados (L20), na noite de 2026-11-14 para 15. O fundador, sobre as recomendações do escopo da camada de dados: "Aprovado" (E1a a E5a). Sobre as perguntas da spec: "P1 OKAY" e "P2 Okay". À P3, sobre manter a Nango: "talvez faça sentido manter todos esses conectores se for ter toda a ideia que a gente viu de como ela funciona com contexto [...] Então a gente tem que definir isso para a gente saber como a gente vai avançar", e escolheu a opção de uma fonte só, o nosso kit, com a Nango fora do código e só como referência de padrão (o rótulo da opção é um nome aposentado por L24). A decisão [0069](../../docs/decisions/connectors/0069-connectors-one-source-the-kit.md) substitui a H5. Saem do roteiro e da página da trilha a Nango, as duas fontes e a conta grátis do critério do `D1`; entra a spec das partes 1 a 4 em `docs/steps/trilhas/dados-spec/`.

## Mudança de método: o cartão com a ficha de cada unidade

Em 2026-11-15, como mudança de método (L20), à pergunta sobre qual padrão o documento de etapa segue (A: um cartão só, escrito pela skill `conexus-scope`, com o passo a passo de cada unidade na ficha que a spec de três arquivos trouxe; B: a spec de três arquivos vira o método, com o que lhe falta; C: deixar como está), o fundador disse: "A". Mudam o modelo do cartão (`conexus-scope/references/card.md`: as unidades agrupadas por pull request, a ficha de cada passo da ordem do trabalho com os critérios que ele prova, as decisões do firstmate e o ponto de conferência de cada grupo), o passo 7a da skill `conexus-scope` e o passo 1 da skill `conexus-build`. A pasta `docs/steps/trilhas/dados-spec/` sai quando o próximo cartão da trilha Dados a substituir.

## Mudança de método: o ritmo de entrega e as referências como guia

Em 2026-11-15, como mudança de método (L20), às escolhas `D1` a `D4` do estudo do ritmo de entrega, nas quatro linhas dele:

```text
D1 B
D2 A
D3 B
D4 A estamos plano open source, mas temosq ue sempre otimizar
```

A `D1` B faz a revisão Opus começar quando o pull request abre, ao lado do CI (L9); o merge continua exigindo CI verde e revisão aprovada no mesmo commit (L13). A `D2` A divide este registro em `docs/approvals/`, um arquivo com o nome do arquivo de cada cartão (L6, L24 e `scripts/check-approval.ts`). A `D3` B deixa a versão ir ao ar sem esperar o `main` quando a última rodada verde do pull request testou o topo do `main` no merge; se o `main` andou, espera o `main` verde (L17). A `D4` A não muda nada no repositório.

Em 2026-11-15, sobre as referências: "tudo que a gente está fazendo, na parte que foi escrita o scope, o card e tudo, tem que estar muito ligado a essas referências. Se a gente for implementar uma coisa que está destoando delas, tem que virar decisão e tem que investigar o porquê." e "Não é autonomia de resolver sozinho. Você pode trazer para mim, mas você tem que já vir pesquisado nas referências. Elas sempre vão ser nosso guia, especialmente agora que a gente está começando a implementação. E o que você achar que a gente ainda não coletou de informação, seja na engenharia reversa, seja com validação, a gente pode entrar nas plataformas e estudar, se faltar, e fazer testes nelas." São a L28 e as linhas que as skills `conexus-study`, `conexus-scope` e `conexus-review` ganham.

Em 2026-11-15, sobre mudança de método: "se ela tá aí, ela tinha que estar nas skills, ela tinha que estar na nossa metodologia, em algum lugar registrado e tirar tudo que é legacy relacionado." Por isso as skills mudam com o guia, e o arquivo único do registro sai sem nada de compatibilidade.

Com três cartões em construção, o pull request entra pela exceção da L20, com o rótulo `emergência`. Em 2026-11-15, perguntado pelo firstmate se autorizava o rótulo de emergência neste pull request, o fundador respondeu: "2. Sim". O firstmate aplicou o rótulo.

## Mudança de método: o portão antes de subir e a medida dos testes instáveis

Em 2026-11-17, como mudança de método (L20), às duas perguntas do estudo do CI saudável (seção 6 e 9), o fundador respondeu: "A. O portão antes de subir: a" e "B. Os testes instáveis: a". Antes, sobre o CI: "Aceito sim e do CI temos sempre problemas com CI, testes mal feito e está sendo um gargalo faz muito tempo."

A resposta A faz o `npm run check` e o `npm run test:scripts` rodarem num hook `pre-push` (`.githooks/`, ligado pelo `core.hooksPath` que o `npm install` grava), e a skill `conexus-build` cita o hook no passo 7 e proíbe o `--no-verify`. A resposta B mantém a segunda rodada (T4) e a cobra: a medida "runs salvos pela segunda rodada" entra em `docs/how-to/ci-health.md` com a meta abaixo de 2% (hoje 12%), o protocolo do instável entra em `references/bug.md`, e a T20 passa a ter uma regra GritQL (`scripts/test-waits.grit`) que recusa a espera fixa nova em teste. O firstmate decidiu ao construir, sem palavra do fundador: o teste da lista T4 também roda no `npm run check`; as esperas de hoje ficam numa lista do `biome.json` que só diminui; a segunda rodada do `test:unit` do web é de uma tentativa só na CI, e os arquivos da lista T4 ficam sem ela.

Com cartões em construção, o pull request entra pela exceção da L20, com o rótulo `emergência`. Em 2026-11-17, perguntado pelo firstmate se autorizava o rótulo de emergência neste pull request, o fundador respondeu: "1. Aplica". O firstmate aplicou o rótulo.

## Mudança de método: o portão antes de subir sai do hook

O hook `pre-push` da seção anterior sai por inteiro (`.githooks/`, o instalador, o script `prepare` e a frase do passo 7 da skill `conexus-build`): ele rodava o `npm run test:scripts` herdando o `GIT_DIR` de quem empurra, e os testes escreveram no repositório de verdade. O que o hook rodava a CI já roda (`.github/workflows/ci.yml`), e o `test-run` passa a rodar os testes sem as variáveis `GIT_*` que nomeiam um repositório.

Com cartões em construção, o pull request entra pela exceção da L20, com o rótulo `emergência`. Em 2026-11-17, perguntado pelo firstmate se liberava o rótulo de emergência para o pull request que remove o hook, o fundador respondeu: "1. Sim". O firstmate aplicou o rótulo.

## Mudança de método: o PR entre o Registro e o Lago 1

Em 2026-11-22, à noite, ao firstmate perguntar se preparava o PR de método enquanto ele dormia, o fundador respondeu: "3. A" (preparar à noite; ele aprova o texto de manhã). Ao ler o texto, na manhã de 2026-11-22, à ordem de merge proposta (os fechamentos do Registro e da Fundação, depois este pull request, depois os cartões): "Aprovo". Entram, num pull request só de documentos (L20):

- web W32: o Registro de dados só para Dono e Administrador, logo depois de Papéis. É a emenda de 2026-11-21 do cartão Registro e conformidade (`"D1 a D2 a"` e "Aprovo"), que a W32 esperava por este PR.
- security S24: o cookie do app com uma forma por endereço, a partir da etapa A Prévia em endereço próprio (até lá, um endereço e a forma por `Sec-Fetch-Dest`): `SameSite=Lax` no endereço publicado e `SameSite=None; Partitioned` no endereço `--previa`, nunca escolhida por cabeçalho. Vêm do PR 1211 ("1. Okay 2 A", 2026-11-21), que deixou o texto para este PR, e das respostas ao estudo da Prévia ("2.a 3.b 4a 5a", 2026-11-21).
- security S31: a chave da AWS, e o certificado da conta oficial por `credential_process` [0075], entram pelo arquivo de credenciais do SDK, com o caminho em `AWS_SHARED_CREDENTIALS_FILE` (estudo do Lago 1, seção 4.3, item 7).
- code C75 e a referência `sources.md` da skill `conexus-study`: cada linha da tabela de referência responde duas perguntas, a unidade de lá é a de cá e a pessoa de lá é a de cá, e só diz "mesma situação" com as duas respondidas sim (item 10 da lista técnica do redesenho do Registro, 2026-11-21).
- testing T14 e T29: a AWS entra na lista de T14; o adaptador da AWS é testado com respostas gravadas pela prova do firstmate na conta de laboratório, que entram pelo `requestHandler` do SDK; os testes do Hub e o QA usam a porta de memória com estado, como a do Neon; `aws-sdk-client-mock` e `moto` ficam de fora (estudo do Lago 1, seção 4.3, itens 4 e 5, e linhas 20 e 21 da tabela, que pediam esta mudança de método).
- data D25, reescrita pelo motivo, como a decisão 0076 manda (fundador, 2026-11-20: "Okay" à D25 reescrita sem exceção): o dono único acaba quando quem o segura morre, pela linha de posse com prazo ou pela garantia do sistema de fora, como a rodada aberta da cópia fechada pela fila e a pilha do lago, única pelo nome e criada com o `ClientRequestToken` do CloudFormation (estudo do Lago 1, seção 4.3, item 8).
- skill `conexus-build`, referência nova `brief.md`: o brief de construção do braço B do experimento G3 (objetivo e pronto no topo, `criteria.json`, `npm run check` antes de cada commit, paradas nomeadas, abrir a referência antes de usar). Em 2026-11-17 o fundador disse "Okay" ao desenho do experimento, e a mudança entrava no método "só se o B ganhar, e com a palavra dele". As duas revisões cegas de 2026-11-21 levariam o B.

A L17 nova, publicar pelo merge da nota, não entra aqui: à decisão E do cartão publicar-pelo-merge-da-nota, o fundador respondeu, em 2026-11-22, "1. E1", e ela entra com a construção do release pelo merge.

O pull request esperou o fechamento do Registro e da Fundação do front-end, porque o `method-freeze` recusa mudar guia ou skill com um cartão deles em `docs/steps/`; os dois fecharam no https://github.com/AI-Conexus/conexus/pull/1238.

## Mudança de método: a visão e as decisões do fundador antes do `main`

Em 2026-11-23, como mudança de método (L20), depois da `VISION.md` (https://github.com/AI-Conexus/conexus/pull/1274), entram, num pull request só de documentos, duas mudanças pedidas pelo fundador ao firstmate:

- A leitura da visão, como recomendou a avaliação do `vision` (seções 4 e 6.1, item 3): o `conexus-review` lê a `VISION.md` e dá, por seção que o diff toca, alinha, deve ser recusada pela linha citada, ou não toca (passo 8 e a seção `## Visão` do veredito); a L12 põe a mudança que a visão recusa entre as Bloqueia; o `conexus-scope` cita na página do fundador as linhas que a etapa serve (`references/card.md`); a L24 dá à `VISION.md` o teto de 1.600 palavras, que o `check-docs` confere; o `AGENTS.md` aponta para ela. Contra a recusa falsa (risco 1 da seção 6.3), só as linhas da visão contam, nunca a ordem ou os cortes do roteiro, e a leitura que o texto não traz vai ao fundador como mudança do texto, nunca num segundo arquivo de regras.
- A lição do Lago 2. Em 2026-11-23, o fundador: "isso do Lago 2 ficou muito genérico [...] não dá para a gente querer implementar o Lago querendo continuar o que a gente tem atualmente [...] tem que ser desfeito para entrar o novo jeito". O estudo e o cartão partiram do código de hoje: o modelo Vendas entrou porque o kit já o oferecia, contra a `D1`, a `D4` e a `K2` de 2026-11-19. O `conexus-study` passa a ler a visão e as decisões do fundador sobre o assunto antes do `main`; uma peça do `main` só fica no desenho citando a decisão ou a referência que a justifica, senão sai; o `conexus-review` confere isso no passo 5.
- As três propostas da seção 1.8 do estudo do conector no estilo novo, pedidas pelo firstmate ao mesmo pull request: toda decisão do fundador de uma trilha entra no mesmo dia na página da trilha ou em `fora-de-uma-etapa.md` (L6); a tabela de referência ganha, antes de "Hoje no main", a coluna "O que o fundador já decidiu" (`references/report.md`); e a passada de verificação ganha a terceira pergunta, se há uma decisão do fundador ou uma linha de referência na mesma situação que a linha ignora (`references/sources.md`).

Para caber nos tetos (L24), saem repetições cujo dono é outro arquivo: o formato da comparação (dono, `compare.md`), a frase de custo da Bloqueia (L12), o quando da revisão (L9), as fontes do Mastra (`sources.md`) e a frase da L26 que repetia o L13 e o L14.

## Mudança de método: o conhecimento por assunto

Em 2026-11-23, o fundador pediu: "a gente tem que organizar melhor tudo que a gente vem estudando e definindo, senão vai ficar espalhado [...] se organize tudo primeiro, somente depois você me chama pra gente decidir". O estudo `conexus-conhecimento-organizar` achou a biblioteca `data/estudos/` (aprovada em 2026-11-16) parada desde 2026-11-20, com 210 dos 307 estudos citados fora da máquina e a regra de consultá-la fora da skill `conexus-study`. Às cinco recomendações dele, o fundador respondeu, em 2026-11-23: "Aprovado suas decisoes sobre organizacao". Entram, no pull request https://github.com/AI-Conexus/conexus/pull/1278, só de documentos:

- A. A L21 guarda também a linha de cada estudo fechado no seu assunto de [`docs/conhecimento/`](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/conhecimento/README.md).
- B. A skill `conexus-study` recebe a página do assunto, reusada antes de pesquisar, e produz a linha dela; o relatório diz o que reusou.
- E. A L24 dá às páginas de `docs/conhecimento/` o teto de 3.000 palavras, conferido pelo `check-docs`.

- C (b). Os relatórios moram no repositório privado `conexus-estudos`, que o fundador criou em 2026-11-23 ("Repositorio agora foi"), cada um, então, em `estudos/<pasta>/` (o padrão de 2026-12-03 trocou esse desenho, ver o fim deste registro); a L21 o nomeia, e a mudança dos relatórios para lá é de outro pull request.

- D. À proposta dos estudos antigos (o estudo `conexus-estudos-210`), o fundador respondeu, em 2026-11-23: "1. Aprovo". Nenhum relatório volta. As quatro linhas que só esses estudos guardavam entram nas páginas de conhecimento: em [operação e servidor](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/conhecimento/operacao-e-servidor.md), a leitura do banco do Hub a cada turno (`conexus-hub-egress`) e a saída de cerca de 460 MB por dia; em [agentes e harness](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/conhecimento/agentes-e-harness.md), a rodada de uma automação que chega ao modelo como se a pessoa tivesse digitado (`conexus-automation-run-study`); em [conectores](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/conhecimento/conectores.md), as duas portas de escrita de pedido do Sankhya e o que a TOP faz (`conexus-e245-write-path-study`, `conexus-e245-live-order-study`). A biblioteca antiga `data/estudos/` fica aposentada; ela está em `conexus-estudos`, em `historico/biblioteca-antiga`.

Para caber nos tetos (L24), saem frases cujo dono é outro: "within the founder's decisions" na abertura do guia de entrega (a última frase da abertura já o diz), "a merge needs both green" na L15 (a L14 o diz), "sends its findings to firstmate" vira "sends firstmate its findings" na L19 e, na skill `conexus-study`, "Entry sheets, decisions and today's code are input to test" (o passo 5 e a regra do estudo o dizem).

## Mudança de método: Python na extração

Em 2026-11-24, à lista dos passos da parte 1 do Lago 2, que inclui a mudança de método que o cartão `a-primeira-copia-chega-ao-lago` pede antes da U4 e da U5 (decisão 0074), o fundador respondeu: "Sim segue com todos". Entra, só de documentos e configuração (L20), sem código de `apps/extraction/`:

- O `docs/reference/stack.md` ganha as linhas do `meltano` 4.4.1, do `singer-sdk` 0.54.9, do `pyiceberg` 0.12.0, do `pyarrow` 26.0.1 e do `uv`, e as quatro dos clientes novos da AWS (`client-ecs`, `client-sqs`, `client-ssm` e `client-athena`, 3.1175.0, a versão que o `main` fixa para o `client-cloudformation`), todas marcadas "ahead of a-primeira-copia-chega-ao-lago". Também entram as do `ruff`, do `mypy` e do `pytest`, que o job de Python precisa e cujas versões o `uv.lock` fixa na U5.
- O `check-docs` lê `apps/extraction/pyproject.toml` com o `smol-toml` (que já vinha pelo `knip` e agora é declarado na raiz, com a sua linha no `stack.md`): `[project]` (`dependencies` e `optional-dependencies`), `[dependency-groups]` e `[build-system]`. Cada dependência pede uma linha e uma forma que ele não sabe ler, ou o `tool.uv.dev-dependencies`, é recusada (`stack-python-unread`). Uma linha marcada "ahead of <cartão>" vale enquanto `docs/steps/<cartão>.md` existe; quando o cartão sai no fechamento (L17), a marca é recusada (`stack-row-ahead-stale`) e o fechamento a apaga.
- A CI ganha o job `extraction`: sem `apps/extraction/pyproject.toml` ele termina em sucesso com os passos pulados; com ele, `uv sync --locked` em Python 3.13, `ruff`, `mypy` e `pytest`.
- O `npm run deps` ganha as regras `adapter-reads-only-the-kit-index` e `adapter-names-no-connector` (decisão 0071), com o caso plantado do critério 20 em `scripts/rules.test.ts`: um import de `packages/connectors/src/sankhya/` e um nome de conector no adaptador. Um nome só em texto, sem import, a regra não vê. A `aws-sdk-only-in-the-aws-adapter` passa a listar também os clientes `ecs`, `sqs`, `ssm` e `athena`. Costura para a U3 e a U4: a regra do índice vale para todo `apps/extraction/`, testes incluídos, e o plano da U4 lê `kernel/tables-fixture.ts` no `tap.test.ts`; a U3 exporta a lista pelo índice do kit, ou a U4 muda o teste.
- A T26 ganha uma frase para as formas do Singer e do Meltano.

Nada sai: o `main` ainda não tinha Python.

## Mudança de método: a direção B no guia de design e a trilha Redesenho

Em 2026-11-26, às quatro decisões da página do cartão R1 do redesenho, o fundador respondeu: "A A-b / B. B-a / C. Recomendado / D. Sim". No mesmo dia, depois de aprovar a página do cartão ("Aprovo"), foi perguntado: opção 1, autorizar mudar também a V23 (o botão principal em tinta, que trava o botão em ipê), a V55 ("no lugar da tinta") e a introdução do guia ("regiões planas separadas por filete") no mesmo pull request, e ele aplicar o rótulo `emergência`; opção 2, abrir o pull request como está, com a V23 para depois; opção 3, esperar as trilhas ficarem livres. Respondeu: "1". Entram, só de documentos (L20):

- **B-a.** A V5, a V19, a V22 e a V28 do guia de design passam a dizer a direção B em grafite: o ipê aceso no botão principal, na chave e na caixa ligadas, no progresso, no enviar e no selo "Novo"; a borda como sombra e a folha encaixada com canto de 16 px; os raios 10, 14, 16 e 22; o foco em tinta no claro e em ipê no escuro. Os valores no `DESIGN.md` e no código são de uma unidade da R1.
- **1.** A V23 passa a dizer o botão principal em ipê com a tinta escura; a V55, a confirmação em vermelho no lugar desse botão; a introdução do guia troca a Pauta pela direção B em grafite. No aro de foco da V28, a tinta e o ipê valem para botões, abas e links; o campo de texto segue com a borda e o halo em ipê, como no protótipo.
- **D.** A L1 do guia de entrega nomeia a terceira trilha, Redesenho, só do Hub (casca e peças), com uma etapa em construção por vez.

Para caber no teto de palavras (L24), a frase da L1 sobre as unidades da etapa irmã fica mais curta, sem mudar a regra.

Depois, no mesmo dia: "Isso é SV23B55, são decisões antigas, né? A gente tem que trabalhar com agora, porque a gente está fazendo todo o redesign baseado no mobbing, baseado nas nossas skills, baseado nas referências, em todo o nosso estudo e planejamento. A gente não precisa ficar preso a essas decisões antigas se não fizerem sentido, entendeu?" Lido pelo firstmate: regra antiga que contradiz o que o redesenho decidiu é reescrita, sem perguntar uma por uma. Entram no mesmo pull request:

- No guia de design, o lugar atual da barra sem o tique (V5), o título de 30 px (V13), a gaveta do celular com a barra inteira (V56) e o movimento (V26).
- A [folha de movimento](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/reference/movimento.md) com a escala curta e as duas molas (decisões "2. Recomendado" do estudo e "A A-b" do cartão).
- O [Impeccable](../../docs/reference/impeccable.md) com a fase visual aberta (decisão "3. Sim" do estudo).
- O [PRODUCT.md](../../PRODUCT.md) com os dois perfis por igual, os nomes em português, o alvo e o anti-alvo (decisão 7 do estudo).

O `docs/guides/web.md` fica para a R2 e o `DESIGN.md` para a U3 da R1.

## Mudança de método: a checagem local cabe na máquina

Em 2026-11-26, como mudança de método (L20), à pergunta Q2 do estudo do ciclo das features (`conexus-ciclo-features-analise`), sobre a checagem local que o earlyoom matava, o fundador respondeu: "Q2 Okay". A opção que ele aprovou: "Uma checagem nova: as leves inteiras (documentos, dependências, knip, supressões, cartão), o Biome e os tipos só no que mudou, e os testes da unidade. O resto fica na CI." Entram o comando `npm run check:local` (`scripts/check-local.ts`), a L29 no guia de entrega, o passo 7 da skill `conexus-build` com a referência `brief.md`, as menções da skill `conexus-connector` e do how-to `add-a-subject`, e a entrada em `docs/reference/boundaries.md`. O `npm run check` fica no `package.json` porque documentos já aprovados o citam, entre eles o cartão em construção `rede-e-navegador-sob-pedido` e as tarefas da trilha de Dados (L20).

O firstmate decidiu, sem palavra do fundador: um passo morto por sinal deixa a checagem vermelha (proposta 3 do estudo). Depois da revisão do pull request, decidiu também: o typecheck inclui os pacotes que declaram diretamente um pacote mudado; um passo morto por SIGKILL ou SIGTERM, os sinais da guarda de memória, roda de novo sozinho e, morto de novo, o construtor empurra, nomeia o passo no pull request e a CI decide (L29). Para desfazer as duas, basta reverter o commit que as traz. Decidido na construção, também sem a palavra dele: a checagem roda sobre o commit, com a árvore limpa, antes de empurrar, porque o `biome check --changed` tira a lista de arquivos dos commits e lê o conteúdo do disco, onde uma correção sem commit esconde um erro commitado; o `npm run quality` sai do passo 6, porque a checagem nova o roda; a lista dos testes sem segunda rodada (`npm run rerun-list`, proposta 4) entra nas checagens leves.

Palavras do fundador movidas das regras do guia de entrega para este registro (L21), no mesmo pull request, para a L29 caber no teto (L24): delivery L9, "Concordo" (2026-10-16), "nao podemos adicionar gargalo" (2026-10-21), "2. A" e "3. A" (2026-10-25) e uma decisão de 2026-11-15; delivery L13, "3. A" (2026-10-25) e "2. Sim" (2026-10-27); delivery L17, uma decisão de 2026-11-15; delivery L20, "Concordo" (2026-10-16); delivery L21, uma decisão de 2026-10-12; delivery L27, "3. Sim" e "4. Sim" (2026-10-30); delivery L28, uma decisão de 2026-11-15.

## Mudança de método: a casca da R2 no guia de web

Em 2026-11-26, ao quadro das decisões do cartão R2 do redesenho, "a casca nova", o fundador respondeu: "A a B b C Será que nã ovale para início deixar essa segunda coluna, por exemplo? Para facilitar ou alguma coisa como new chat e etc, aqui preciso que estude o mobbin, redesign e impeccable e as referencias que vimos. F a G a D a" (como escrito). A decisão D era a das regras escritas dos guias, e a D-a, a recomendada: os guias mudam antes de construir, num pull request só de documentos. No mesmo dia, ao quadro da decisão C refeita com o estudo que ele pediu: "Ca" (como escrito). À pergunta sobre "Nova conversa" e "Recentes" fora da barra do Hub, que o quadro dava como "em toda tela": "A", ficam só na barra do Hub. E à página do cartão: "Aprovo a R2". Entram, só de documentos (L20):

- **B-b, C-a e "A".** A W30 do guia de web troca o trilho de ícones com a coluna ao lado por uma barra só: "Nova conversa" no alto, Início e Conversas, os três grupos com título ("Dados e contexto", "Agentes" e "Apps"), "Recentes" no fim, e Avisos, Configurações e a conta no pé, com a empresa sob o nome da pessoa. Nenhuma lista fica ao lado: Conversas é uma página, e as camadas de Dados e as páginas de Conhecimento vão para dentro da página. A barra do projeto, a das Configurações e a da Central não trazem "Nova conversa" nem "Recentes". Quem vê o quê passa a ser dito como na W34 e no critério 5 do cartão: Agentes e Automações só para quem os gerencia; a frase antiga dizia "Agentes and Dados for an owner, administrator or developer", e a barra mostra Dados a todo papel.
- **F-a.** A W31 diz a barra do projeto com "← Todos os projetos" no alto e o estado do app sob o nome; as oito seções e os grupos ficam.
- **D-a.** Entra a W36: os lugares do Hub são declarados num arquivo só, e a barra, a gaveta e a paleta de comando leem dele por um filtro só de permissão.
- A V34 do guia de design troca os 20 px do trilho pelos 18 px da barra.

No mesmo dia, às duas perguntas que o pull request deixou para ele, a primeira sobre quando ele entra (no fechamento da R1 ou antes) e a segunda sobre o ícone da barra (18 ou 16 px), o fundador respondeu: "1. B / 2. A". Lido pelo firstmate como: (1) o pull request entra antes do fechamento da R1, com o rótulo `emergência`, que o próprio fundador aplica; (2) o ícone da barra fica em 18 px, o valor que a peça já desenha (`apps/web/src/ui/sidebar.tsx`), e a V34 fica como este pull request a escreveu.

Palavras do fundador movidas das regras do guia de web para este registro (L21), no mesmo pull request, para a W36 caber no teto (L24): web W30, `V1` sobre o grupo Agentes e "Opção 1" sobre o lugar de Automações e do sino (2026-11-02), "2. Aprovo" (2026-11-04, etapa 24.3.4) e a decisão de 2026-11-15 sobre a árvore de Dados e de Conhecimento ao lado do trilho, que a R2 leva para dentro da página; web W32, "1. A" (2026-10-20), "Opcao C", "1. Sim 2. Antes", "Aprovado" (2026-10-27) e "O1" (2026-10-28, Integrações fora das Configurações); web W34, "1 A" (2026-11-01) e "3.A" (2026-11-02), sobre o que o membro não vê, e "Vamos revisar a regra W34 então, se referencias fazem assim não teriamso que mudar" e depois "1. Aprovo" (2026-11-07).

O [mapa das áreas](https://github.com/AI-Conexus/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/explanation/mapa.md) passa a dizer a barra nas seções 1, 3, 4, 5.3 e 7. O `DESIGN.md`, o `docs/reference/screens.md` e o `docs/reference/telas.md` ficam para as unidades da R2.

## Mudança de método: a skill de construção guia e guarda, sem roteiro

Em 2026-11-29, sobre o estudo da skill `conexus-build` (custo e valor de cada regra, com o achado de que a espera da suíte e os passes `deslop` e `no-comments` não achavam defeito), o fundador escolheu a opção A, aprovar a reescrita como proposta: "Se sim A". Ao rótulo `emergência` neste pull request, por haver etapa em construção: "Pode por emergencia". Sobre o que a skill deve ser: "ela tem que guiar o que o modelo tem que fazer, não falar passo a passo o que tem que ser feito ... e os guardrails, o que não fazer ... o que vai realmente falar o que ele tem que fazer é o planejamento ... a skill direciona para boas práticas de implementação de software e do repositório". Sobre o que sai: "baseado em fatos e evidências para corrigir sem deixar entrar código mal feito". A `SKILL.md` passa de passos numerados a objetivo, antes do código, como trabalhar, guardas, paradas e relatório; saem `deslop`, `no-comments` e o `npm run quality` por unidade, ficam as mutações à mão (T27) dentro do laço de teste e o `check:local` uma vez antes do push. `references/brief.md` perde o `criteria.json` e a regra de re-citar a referência. `references/bug.md` recebe a frase do A→B→A e das falhas de layout, que saiu da skill. Entra por pull request só de documentos (L20), com o rótulo `emergência`, aplicado por ordem dele.

## Mudança de método: a skill de estudo guia e guarda, com o nativo na frente

Em 2026-11-29, depois de um estudo ter mantido um invólucro de autenticação escrito à mão porque os endpoints nativos do Better Auth "conflitariam" com as regras de acesso por linha, sem rodar nada (um protótipo de uma hora fechou o conflito em cerca de 25 linhas e tiraria cerca de 3.800), o fundador disse: "voce viu que estudo falou isso que endpoints nativos confilta com regras de acesso voce tem quie deixar claro que nativo > decisão feita sem base e antiga e decisão sempre ser critico, analise a skill de estudo deve estar ruim e mal orientada igual mudamos a debuild". A skill `conexus-study` passa de passos numerados a objetivo, peso, regra do estudo, como trabalhar, guardas, paradas e fechamento, como a `conexus-build` no #1520: o recurso nativo da biblioteca instalada e a referência principal (Mastra Code e Factory; airbyte-platform no lago) pesam mais que decisão sem base ou só antiga, a do fundador e a do firstmate incluídas; quem diz que o nativo não serve prova rodando um protótipo, ou a afirmação cai; o objetivo é o menor número de linhas que segue correto, contado antes e depois. A coluna "O que o fundador já decidiu" deixa de abrir a tabela de referência e vira "Decidido antes, e se resiste", depois da prova; entra a coluna "Linhas, hoje e depois". `references/sources.md` e `references/report.md` encolhem; `references/proof.md` e `references/lens.md` mudam uma frase. Sai o nome `npm run record`, que não existe mais. Entra por pull request só de documentos (L20), com o rótulo `emergência`, aplicado pelo firstmate. O firstmate decidiu ao escrever, sem palavra do fundador, a redação e as colunas.

## Mudança de método: a remoção do harness antigo toca três guias, uma referência e a porta do `mastra/`

Em 2026-11-29, o fundador decidiu apagar de uma vez o harness antigo, código e testes, em vez de adaptá-lo (a primeira unidade do roteiro do harness novo), e autorizou o rótulo `emergência` no pull request que faz isso, com cartões em construção (L20). A remoção deixou caminhos mortos em `docs/guides/code.md` (a prova de uma regra de dados), `docs/guides/security.md` (S5, o `.grit` do Construtor), `docs/guides/testing.md` (T26, o script de gravação) e em `.agents/skills/conexus-connector/references/live.md` (três nomes de arquivo apagados); cada um perdeu só o nome do arquivo, sem mudar a regra. Na C4 entra uma frase: a pasta `apps/server/src/mastra/` tem a porta em `index.ts`, e não em `public.ts`, decisão do fundador de 2026-11-29. O firstmate decidiu ao escrever, sem palavra do fundador, a redação da exceção.

## Mudança de método: a triagem das regras, a L20 sem rótulo e a base de conhecimento

Em 2026-11-30, pedindo a triagem: "a gente podia fazer toda uma triagem e revisão das todas as nossas regras, guias, sabe, esses documentos de desenvolvimento, porque muita coisa mudou ... fica para trás muitas regras, até documentos antigos que eu queria deixar agora mais alinhados." Às cinco decisões da triagem, o fundador respondeu: "`D1 D2 A D3 A D4 Sim D5 A`" (como escrito), lido pelo firstmate como `D1` A, `D2` A, `D3` A, `D4` Sim e `D5` A. Ao cartão da base de conhecimento (`knowledge/`), à decisão da sua palavra no pull request de método: "`2. Aprovo D1A`", o texto como o cartão o escreveu. Entram, só de documentos e da checagem do método:

- **`D1` A.** O cartão de uma etapa mora em `docs/steps/`, como a L5 já diz, e entra no pull request do cartão; a checagem da aprovação que já existe passa a guardar a construção. Nenhuma regra muda; o modelo do cartão padrão deixa de dizer que `check-method-freeze` lê o trilho pelo nome.
- **`D2` A.** A L20 reescrita: uma mudança de skill ou guia entra em qualquer dia, com etapa em construção ou não, num pull request só de documentos, que não toca arquivo de produto (L1), com a palavra do fundador, a data e o texto, neste registro; sai o rótulo `emergência`. `scripts/check-method-freeze.ts` passa a recusar a mudança ao lado de arquivo de produto (`method-change-with-product`) e a que não muda este registro (`method-change-without-word`); o CI deixa de passar os rótulos e de rodar de novo ao rotular.
- **`D4` Sim.** As correções de fato da triagem: C6 e W1, W4 sem as pastas `agents/` que não existem; C33 cita a S48, que fica com a frase do fundador de 2026-11-29; W24 cita a C37 e fica com a prova; D1 diz o que mora no banco do Hub hoje (contas de modelo e domínios de rede, no esquema `builder`); D27, W34 e a referência de rodadas da `conexus-eval` passam ao Mastra 1.86.0, conferidos na versão instalada; S42 deixa de prometer uma lista permitida de telemetria, porque nada sai do servidor (0068); as skills `conexus-build` e `conexus-eval` deixam o nome `npm run record`, a `conexus-study` nomeia Meltano, Nekt e Databricks ao lado do airbyte-platform, a `conexus-scope` passa o cartão ao `interrogate` com Opus e Sonnet e a `conexus-qa` nomeia Claude em Opus ou Sonnet.
- **"`2. Aprovo D1A`".** O G1 do cartão da base de conhecimento: a L21, a L23 e a L24 com `knowledge/`, a linha do `AGENTS.md`, o índice, a skill `conexus-knowledge`, uma linha na `conexus-build` e na `conexus-review`, `knowledge/README.md` e o passo 12 de `docs/how-to/add-a-subject.md`.

O firstmate decidiu ao escrever, sem palavra do fundador: o fechamento de uma etapa (L19), que apaga o cartão, segue mudando skill e guia ao lado do código, sem este registro, como antes; "só de documentos" quer dizer sem arquivo de produto (L1), para que um pull request de método leve a sua própria checagem; a C4 só muda no pull request que leva o Construtor para `packages/agents`, como a triagem propôs; a T26 fica como está, e o gravador do Mastra com a checagem da versão da gravação vão para a fila do método, porque pedem código. `D3` e `D5` entram em pull requests próprios.

## Mudança de método: a skill de conectores deixa o teste do verificador antigo

Em 2026-11-30, de manhã, à decisão sobre a checagem `processo` do pull request que tira o verificador antigo de `@conexus/app` (https://github.com/AI-Conexus/conexus/pull/1580), parada porque ele mudava duas referências da skill `conexus-connector` ao lado do código, o fundador respondeu: "3- A". A opção A: separar a edição da skill num pull request só de documentos, com a palavra do fundador neste registro (L20). Em `references/add.md`, o comando do `check:local` deixa de nomear `packages/app/src/check/connectors.test.ts`. Em `references/live.md` sai a frase que mandava nomear esse teste porque uma mudança de tipo podia quebrar o build de declarações do SDK; o teste e o build de declarações saem com o verificador. Este pull request entra antes do que apaga o verificador, que sem ele fica vermelho no `check-docs` (`path-missing`).

## Mudança de método: as skills de revisão e de estudo recuperam dois sentidos cortados pelo teto

Em 2026-11-30, de manhã, à proposta de devolver o sentido de dois cortes que o pull request https://github.com/AI-Conexus/conexus/pull/1577 fez pelo teto de 600 palavras, o fundador respondeu: "5. Pode fazer". Em `conexus-review` volta "read QA's report if posted", porque o QA só roda em etapa com tela (T25). Em `conexus-study` volta "an hour or so" para o protótipo. Para as duas ficarem no teto sem mudar outro sentido, saem "Then" da revisão e, do estudo, "would" e um "the".

## Mudança de método: o aviso da página de `knowledge/` que ficou para trás

Em 2026-11-30, sobre como manter a documentação em dia, o fundador disse: "vamos ter que adicionar alguma regra ou algo assim porque cada PR se mudar algo teria que atualizar o documento né? Vale a penas ver como vamos ter isso, como mastra faz isso". À proposta de um aviso, e não de um bloqueio, no pull request quando o diff toca um arquivo listado no campo `code` de uma página de `knowledge/` e a página não muda, o fundador respondeu: "Faz sim". Entra a checagem: com `--base`, o `npm run docs` emite um aviso do GitHub Actions por página nessa situação, nomeia a página e os arquivos e não reprova; o passo do CI passa a base no pull request. Nenhuma skill nem guia muda: a L21 e a skill `conexus-build` já mandam atualizar a página. Entra num pull request próprio (L20). O firstmate decidiu ao escrever, sem palavra do fundador, a forma do aviso e a frase dele.


## Mudança de método: quem é dono do texto que o modelo lê, e provas que podem falhar

Em 2026-11-30, depois da análise de causa raiz dos achados da revisão do kit de apps (https://github.com/AI-Conexus/conexus/pull/1586), à pergunta se aprovava um pull request só de método com os ajustes nas skills `conexus-study` e `conexus-scope`, o fundador respondeu: "2. Pode fazer ajuste na skill". Entram, só de documentos (L20):

- No estudo (`references/report.md`), um passo que toca texto lido pelo modelo (instruções do agente, instruções de modo, descrições de ferramenta e skills) dá a cada regra uma linha com o dono de hoje e o de depois, e critica as decisões anteriores sobre esse texto contra a composição do Mastra Code.
- No modelo do cartão, a unidade que toca esse texto leva "O que cada skill diz" com uma tabela de regra e dono único.
- No raio, um arquivo que perde regras para outro dono diz o que sai, nunca a troca linha a linha.
- Toda linha de configuração que o cartão manda adicionar ganha uma mutação à mão.
- Um modo de falha silencioso da tabela de falhas tem um critério que o observa pela API que o expõe.

Para o modelo do cartão caber no teto (L24), saem frases que o próprio modelo, a skill `conexus-scope` ou o guia de entrega já dizem: quem aprova a página do fundador, a seção da unidade como spec, o fechamento que apaga o cartão, "duas ou três unidades por pull request", o arquivo fora das pastas (L7), o critério conferido de fora com a recusa, o que sai antes do que entra e o passo que cita os seus critérios.

## Mudança de método: o ramo atualizado antes do merge

Em 2026-11-30, depois que dois pull requests verdes, https://github.com/AI-Conexus/conexus/pull/1586 e https://github.com/AI-Conexus/conexus/pull/1592, quebraram o `main` porque a CI dos dois rodou sobre a mesma base, à pergunta se ligava no ruleset do `main` a regra "Require branches to be up to date before merging", mudando a L14, o fundador respondeu: "A". A opção A: ligar a regra. Entra, só de documentos (L20), a L14 reescrita: sai a frase que dizia que o GitHub não protege o `main`, e entra o que o ruleset exige, conferido em 2026-11-30 em `repos/developmentconexus-ops/conexus/rules/branches/main`: `ci` e `processo` verdes, o ramo atualizado com o `main` (`strict_required_status_checks_policy: true`) e o bloqueio de apagar o ramo e de push que não é fast-forward. O ruleset não exige pull request nem limita quem faz o merge; essas duas regras continuam na L14. O firstmate decidiu ao escrever, sem palavra do fundador, a redação.

## Mudança de método: as regras de estudo, revisão e conserto entram nas skills

Em 2026-11-30, depois da auditoria do método feita pelo firstmate, à proposta 2 (as regras que viviam só no lançador do firstmate passam para as skills do repositório, num pull request, porque um agente que não passa pelo lançador erra de novo), o fundador respondeu: "2. Okay". À proposta 3 (um Fechamento sem escolha de desenho pode ser consertado pela causa e pelo plano do próprio revisor; Bloqueia, achado com escolha de desenho e CI vermelho seguem com análise de causa raiz separada): "3. Okay". As regras vêm destas palavras dele, do mesmo dia: "a gente não pode passar coisa que não é nativa, remendo. ... para a revisão também tem que vir nativo, tem que ser crítica."; "Mas ja tem o estudo dele feito encontre não sei proque voce não se lembra sempre utilizamos ele como referencia." (sobre o estudo do Mitra); "faz muito tempo antes de realmente a gente ter desenvolvido toda essa estrutura" (sobre conferir de novo as decisões antigas); "para sempre o fix da review tem que ter isso de root cause identificar a razao e ai sim corrigir baseado em referencias não em patch."

Muda, só de documentos (L20): em `conexus-study`, as referências fixas do Construtor e dos apps gerados, a decisão ou o relatório anterior conferido de novo no `main` de hoje, a AI do Mastra em toda peça de Mastra e o pstack `architect` com dois desenhos distintos; em `conexus-scope`, o pstack `interrogate` antes de o cartão ser apresentado; em `conexus-review`, a peça não nativa sem prova rodada como Bloqueia e a linha de conserto de cada achado; em `conexus-build`, o builder que não decide o conserto de um achado.

Para caber no teto (L24), saem o exemplo do invólucro de autenticação no estudo, "before any build" no passo 8 do cartão, duas frases da abertura e do objetivo do build que outras linhas já dizem, "Do it inside the test loop" e, da revisão, a frase sobre as passadas seguintes, que vai para o passo 10; a pergunta dos dois achados no mesmo mecanismo passa para `references/compare.md`. O firstmate decidiu ao escrever, sem palavra do fundador, a redação e os cortes.

Em 2026-11-30, aos dois textos do guia que contradiziam estas regras (a L12 só punha entre as Bloqueia a peça feita à mão sobre API não documentada; a L27 e o `pattern-card.md` dispensavam o leitor separado do cartão), à proposta de alinhá-los no mesmo pull request, o fundador respondeu: "Aprovo". Muda: na L12, toda peça não nativa sem uma execução que prove que o nativo não basta também é Bloqueia; da L27 e do `pattern-card.md` sai a dispensa do leitor separado, porque o cartão sempre passa pelo `interrogate`.

Em 2026-11-30, à revisão que pediu mudanças neste pull request, seguiram as mesmas palavras dele, sem palavra nova: a análise de causa raiz ganha dono e conteúdo em `conexus-review/references/compare.md`; a regra do remendo sem execução passa a morar só em C75, citada pela L12 e pelo passo 5; o estudo do Mitra é apontado na estante de referências, como o fundador perguntou ("Ele está no conexus-os (repo antigo legacy que nme é pra ver) ou conexu-study/refs?"). O firstmate decidiu ao escrever, sem palavra do fundador, a redação.

## Mudança de método: vários cartões em construção ao mesmo tempo

Em 2026-12-01, depois que o pull request da pilha de acesso foi recusado pela checagem `second-card` (um cartão em construção por trilha, L5), com o projeto agora gerenciado no quadro do GitHub Projects (https://github.com/users/leandrotcawork/projects/1), em que cada cartão é uma issue pai e vários correm em paralelo, o fundador disse: "Porque só um cartão aberto em construção agora com nosso fluxo é melhor tirar isso". Muda, só de documentos e de verificação (L20): a L5 deixa o limite de um cartão por trilha e passa a dizer que os cartões em paralelo são geridos no quadro; sai a checagem `second-card` do `processo`, e a linha `Trilho:` do cartão novo passa a ser conferida pela `approval`. Depois, à pergunta se a palavra vale também para no máximo um estudo aberto por trilha e para a etapa irmã só construir depois que a anterior entra, com a recomendação de tirar os dois limites e deixar a ordem só onde há dependência real, escrita no cartão e na posição da trilha: "Sim". A L1 perde os dois limites e passa a dizer que a etapa que depende de outra espera por ela.

## Mudança de método: o fluxo ideal de desenvolvimento

Em 2026-12-01, como mudança de método (L20), o fundador desenhou com o firstmate o fluxo de desenvolvimento, etapa por etapa, depois de dizer: "Para a gente ter um fluxo bem feito e o contexto ainda mais o de implementação ser bem direncionado. Mas todos, vamos pegar um fluxo aqui eu e você do inicio até o fim e ir etapa por etapa e eu e vcê vendo o que é ideal e o que queremos depois escopamos o como". Suas respostas, na ordem:

- Etapa 1, o pedido vira card: "1. Pode ser os dois 2. Okay 3. Não é todo card, depende".
- Etapa 2, o estudo, em seis partes, sem o Sonnet separado, com o cartão conferindo as partes 2 e 3: "Confirmo". Antes: "3. Só quando o mastra tem interface", sobre a IA do Mastra.
- Etapa 3, o cartão com seis coisas por unidade, vivendo no card do GitHub com as unidades como sub-issues e sem pull request, e a revisão independente por um Sonnet: "1. Sim 2. b 3. Sim, mas um sonnet".
- Etapa 4, a implementação: "1. Mas imagina 8 unidades talvez poderiamos ter 1 worker para cada 2 ou três unidades, podemos testar 2. Sim 3. Aqui eu ja fico assim, porque o worker escrever o teste e código depois, não é bom, pode estdar em desenvolvimento com IA e outra coisa que queria é o worker usar task list ou coisas assim para rastrear as tasks que tem que fazer dentro do sua implementação, para manter o foco."
- Etapa 5, a revisão: "1. Sim 2. Boa pergunte, quero analisar pesquisando e sendo cost effective 3. Só o corrigido E outro é skill de revisão, para entender como a gente revisar, ainda mais a questão de redundancia, da lib de nativo e de etc. Entendeu?"
- Etapa 6, a prova: "1. Sim, será que vale usar agent_browser da vercel? Para o QA? 2. PR, por isso não queria um PR por unidade se não demora muito e gasta demais, ainda mais CI 3. Reais".
- Etapa 7, o merge e a publicação (o PR entra sozinho, dentro de um card aprovado, com a revisão Opus aprovada, a CI verde e a prova do agente; publicar sempre com a palavra dele; sem a fila de merge do GitHub, porque o repositório é de conta pessoal; o firstmate atualiza o PR, espera a CI e faz o merge dentro do card aprovado): "1. b 2. Sim 3. Sim sua fila"; a fila saiu depois (ver abaixo).
- Etapa 8, o uso e o fechamento: "1. Aqui eu já prefiro ter a unidade inteira implementada, se não fica muito chato e demora 2. Concordo".

Aos cinco itens que ficaram em aberto no fluxo (o teste antes do código, quem corrige, o navegador da prova, o "o que aprendemos" e a lista de tarefas), em 2026-12-01: "1. Pode ser 2. Okay 3. Okay 4. Okay 5. Okay".

Depois, ao pedir que o pacote de contexto viesse no lançador, o harness pela configuração, as quatro contradições do método corrigidas, as skills em três camadas e o `poteto-mode` fora do worker: "Pode seguir" e "Concordo". Ao lançar os itens 2, 3, 4 e 6 do setup, com o Hub de teste como primeiro card no fluxo novo e a prova no Hub local até lá: "Pode e hub. A". Sobre o merge automático dentro do card aprovado, com revisão Opus aprovada, CI verde e prova do agente: "Pode sim ligar a fila de merge e o merge automático."; o repositório é de conta pessoal e não tem fila de merge, então o firstmate faz o merge pelo seu script, com a palavra dele de 2026-12-01 sobre a opção sem fila ("Sim posso salvar?").

Muda, só de documentos (L20), nesta pull request:

- Guias de entrega: a L5 faz do card uma issue do quadro, com o cartão no corpo e uma sub-issue por unidade, e sem pull request de cartão; a L6 grava a aprovação como comentário no card, e o card aprovado antes do quadro segue valendo pelo seu arquivo de aprovação; a L9 põe a revisão Opus no commit exato de cada pull request, uma segunda revisão só do que foi corrigido e um agente com navegador que prova cada pull request das unidades de um card; a L13 deixa o script de merge do firstmate fazer o merge, dentro do card aprovado, de um pull request com a revisão Opus aprovada no commit, CI verde num commit em dia com `main` e a prova do agente, sem fila de merge (conta pessoal); a L14 segue só com o firstmate no merge; a L17 e a L21 passam a falar do registro de aprovação, que é o comentário ou o arquivo; a L19 fecha o card com o "o que aprendemos"; a L24 conta o cartão do GitHub no teto por unidade.
- As skills de estudo, cartão, construção, revisão e prova seguem o fluxo; o modelo do cartão é o único dono dos seis títulos da unidade (`### O que a pessoa vê`, `### O raio da mudança`, `### A peça nativa`, `### O teste, como comportamento`, `### A dependência`, `### O que fica de fora`), e o lançador do firstmate confere os seus títulos contra esse modelo, num teste. Ficam como estão, para a unidade U1 do cartão do Hub de teste (aprovado como o cartão antigo e ainda válido), as frases "on the cloud installation" do `conexus-scope` e "the published step" do `conexus-review`.
- A prova usa o `agent-browser` (fundador, 2026-12-01, "3. Okay"), e cai para o `playwright-core` quando ele não sobe.
- A revisão roda os testes novos sobre a base em todo pull request (fundador, 2026-12-01, "1. Pode ser"), como na `factory-review` do Mastra 1.86.

## Mudança de método: a L17 vale no Hub de teste

Em 2026-12-01, no estudo do Hub de teste (cartão #1641, `docs/steps/hub-de-teste.md`), à pergunta 5: "**A regra L17.** Ela manda publicar cada etapa \"on the cloud installation\" e você usar antes da próxima. Com a produção parada na v0.24.137, nenhuma etapa nova consegue cumprir a regra. Proposta: a conferência do Firstmate e o seu uso acontecem no Hub de teste; a produção recebe uma versão quando você mandar. É mudança de método e precisa das suas palavras em `docs/approvals/metodo.md` (L20).", o fundador respondeu: "5. Okay". À pergunta 6 (conserto urgente na produção: a, criar o caminho de galho de versão; ou b, aceitar que, enquanto a produção estiver parada, só "Reiniciar o Hub" e "Voltar atrás" valem): "6. b".

Muda, só de documentos (L20): a L17 manda a etapa rodar em `teste.conexus.fun`, conferida ali pelo firstmate e usada pelo fundador, e a publicação na produção só na ordem dele; `conexus-scope` (passo 2) e `conexus-review` (passo 6) trocam "the cloud installation" e "the published step" por "the test installation" e "the step on `teste.conexus.fun`". Nada de galho de versão da produção.

O texto do cartão para o passo 6 do `conexus-review`, "the step on the test installation", tinha 602 palavras e passava do teto de 600 de `npm run docs`. O fundador escolheu, em 2026-12-02, a redação "the step on `teste.conexus.fun`" (600 palavras) com "1.aprovado", como emenda do texto do cartão.

## Mudança de método: teto do SKILL.md em 1.000 palavras

Em 2026-12-02, no cartão #1739, o fundador respondeu a duas propostas vindas do Hub de teste: "1. Sim 2. Sim". A 1 sobe o teto do corpo de cada `SKILL.md` de 600 para 1.000 palavras e manda o firstmate escolher a redação, e contar no relatório, quando um texto aprovado passa de um teto por poucas palavras. A 2 mandava o `conexus-scope` pôr, no raio de cada unidade, todo teste que lê um arquivo mudado, e o cartão medir o limite de palavras de cada arquivo que reescreve.

A 2 saiu deste PR, as duas metades. O firstmate perguntou: "Tirar do PR do método a regra da lista de testes (desfaz o seu 2. Sim). O PR fica só com o limite de 1.000 palavras." O fundador respondeu "A. Sim" (2026-12-02). O firstmate perguntou então: "O seu 2. Sim aprovou duas coisas juntas: o cartão lista todos os testes que leem o arquivo alterado, e o cartão mede o limite de palavras de cada arquivo que reescreve. O seu A. Sim tirou a primeira; a segunda saiu junto, porque a verificação de documentos já recusa um arquivo acima do limite. Confirma que as duas saem? Com o seu sim, eu também ajusto o card #1739 para dizer só limite de 1.000 palavras". O fundador respondeu "Sim" (2026-12-02).

Muda, só de documentos (L20): `scripts/check-docs.ts` e a tabela da L24 e a L6, com o teste do teto do `SKILL.md` em `scripts/check-docs.test.ts`.

## Mudança de método: a re-revisão e a causa raiz no achado

Em 2026-12-02, ao estudo de base prática do laço de revisão (cartão #1741), à proposta de que a causa raiz seja escrita pelo revisor no próprio achado e saia a sessão separada de análise, o fundador respondeu: "B. Okay". À proposta de que a re-revisão siga a forma da Mastra Factory (reconciliar cada achado anterior, ler o que o push trouxe e dar uma passada nova no PR inteiro; a 3ª rodada que ainda pede mudanças volta a ele; aprovar com comentários menores fecha sem nova rodada): "C. Aprovado".

Muda, só de documentos (L20): a "segunda revisão" do `conexus-review` vira o procedimento `references/rereview.md`, lido só quando o pull request já tem veredito; a L9 e a L11 dizem que a cabeça nova é re-revisada, que a 3ª rodada que ainda pede mudanças devolve o card ao fundador qualquer que seja a causa, e que a aprovação com Fechamentos abertos fecha a revisão, sem nova rodada: vão para a lista de fechamento (L12) e se fazem no último PR da etapa (L19); os do próprio último PR viram uma issue `next-card`. O firstmate decidiu ao escrever, sem palavra do fundador, esta última parte e tirar a marca de menor (todo Fechamento de L12 já é menor); em `compare.md`, o revisor escreve no achado a causa, a referência e a direção do conserto, sem sessão separada, e `conexus-build` executa essa linha. Sai "o autor conta no corpo".

O teto de `docs/guides/delivery.md` passou de 2.200 para 2.300 palavras (`scripts/check-docs.ts` e a tabela da L24), porque a `main` já o levou a 2.178 e a L9 e a L11 deste método somam o resto. O firstmate perguntou: "Posso subir o limite do guia de entrega para 2.300 palavras neste PR?" O fundador respondeu: "Aprovo, pode sim" (2026-12-02).

## Mudança de método: o conhecimento sai das regras, as decisões ganham estado, as frases do fundador vão para o registro

Em 2026-12-02, ao cartão #1743 (a documentação do `docs/`), o fundador respondeu: "A. Sim, mas ai verificar onde vai ficar esse conhecimento se necessário B. Sim C. Okay D. Okay". À estrutura e aos oito pull requests do cartão: "Aprovo, pode sim". Este é o primeiro, só de documentos de método (L20).

Muda: a L21 tira "its line in `docs/conhecimento/`" e diz que o site publica só o que `PUBLISHED` de `site/docusaurus.config.mjs` nomeia, e que o resto de `docs/` se lê no GitHub; a L24 pede `Status:` na linha 3 de todo registro de decisão, com `Accepted`, `Proposed`, `Superseded by [NNNN]` ou `Accepted (<escopo>); Proposed (<escopo>)`, sem contar a linha no teto; sai do `check-docs` o teto de `docs/conhecimento/`; as skills `conexus-knowledge` e `conexus-build` dizem que a página de `knowledge/` se atualiza "in this pull request or the next one", citando a L21; sai de `conexus-connector` a linha em `docs/conhecimento/conectores.md`.

Palavras do fundador movidas das regras dos guias `design` e `web` para este registro (L20, L21), em 2026-12-02. Cada regra ficou sem a data e sem a frase; as datas abaixo são as do fundador.

design, visão geral (direção B, grafite): "Aprovo" (2026-11-01); "Fecha" (2026-11-26) e, nesta visão geral, "1".
design V3: "1. Sim" (2026-10-28), à proposta B, Janela, da tela da Prévia; "só a logo mesmo, igual eu te mandei" e "a logo do Mercado Livre é só a logo, sem escrita" (2026-10-29).
design V5: "B. B-a" (2026-11-26); no item atual, como a direção B o desenha: "Fecha".
design V13: "Aprovo" (2026-11-01); no título de 30px da direção B: "Fecha" (2026-11-26).
design V16: "Aprovo" (2026-11-01).
design V18: "é coisa básica" (2026-10-20).
design V56: "Aprovo" (2026-11-01); reescrita para a barra lateral agrupada do redesenho em 2026-11-26 (aprovações de método).
design V58 e V59: "Aprovo" (2026-11-01).
design V19 e V22: "B. B-a" (2026-11-26); na V22, o raio de 36px do aparelho da Prévia: "1. Sim" (2026-10-28).
design V23: "Aprovo" (2026-11-01); na ação primária: "1" (2026-11-26).
design V55: "B" (2026-10-14); "1" (2026-11-26).
design V57: "2. Aprovado" (2026-10-28), à proposta B; no ícone do tema claro, que era cinza escuro: "Dourado" (2026-10-28).
design V60: "Aprovo" (2026-11-01), a ordem da fileira; "1. AOkay" (2026-11-03), na caixa do Builder; em "Sem ferramentas": "2. A".
design V61: "Aprovo" (2026-11-01).
design V62: "A b" (2026-11-17), nas duas trilhas.
design V26: "2. Recomendado" (2026-11-26), a escala curta medida no G4 OS, e "A A-b", as molas.
design V28: "B. B-a" (2026-11-26); no campo de texto, "1. B" (2026-10-20); no elemento que o programa foca: "Pode tirar esse contorno, muito feio." (2026-10-27).
design V32: "Aprovado" (2026-10-27).
design V34: "Aprovo" (2026-11-01); 18px desde 2026-11-26 (aprovações de método).
design V39: "14.2 e pra vir correcao de tudo" (2026-10-22).
web W1: "prefiro em ingles" (2026-10-14).
web W15, a sessão que expira: "A" (2026-10-14).
web, seção 6 (arquitetura da informação): "Aprovado tudo" (2026-10-19), à página de revisão da estrutura de telas.
web W30: 2026-11-02, 2026-11-04 e 2026-11-26 (aprovações de método), na barra lateral; web W31: R2 e A1 (2026-10-30), nos grupos e no Sobre.
web W32 e W34: "2. Aprovo" (2026-11-04), na etapa 24.3.4, em Pessoas e em Automações, Agentes e Cópias; web W34: "2. A" (2026-10-20), na página não encontrada (code C48).
web W35: "A" (2026-10-27), manter a issue e testar de novo.

## Mudança de método: `docs/conhecimento/` sai, com cada linha no seu dono

Em 2026-12-02, ao cartão #1743, sobre a pasta `docs/conhecimento/`, o fundador respondeu: "A. Sim, mas ai verificar onde vai ficar esse conhecimento se necessário". Este é o terceiro dos oito pull requests, só de documentos de método (L20), e muda três referências de skill.

Muda: a pasta `docs/conhecimento/` sai. As dez linhas que ainda servem vão para o dono da regra: `docs/reference/stack.md` (cinco), `docs/reference/boundaries.md` (o OAuth do kit, uma entrada nova), `conexus-connector/references/kit.md`, `gaps.md` e `live.md`. As dezesseis perguntas abertas vão para issues do quadro. O texto das páginas fica no histórico do git, em `643e6a5d5`.

## Mudança de método: `docs/product/` e o checklist na skill de revisão

Em 2026-12-02, ao cartão #1743, o fundador aprovou a estrutura e os oito pull requests em ordem: "Aprovo, pode sim". Este é o sexto, só de documentos de método (L20), e muda um guia e uma skill.

Muda: as seis páginas da camada de produto (conceito, mapa, jornadas, telas, catálogo e movimento) ficam juntas em `docs/product/`, e `docs/explanation/` deixa de existir. O checklist de revisão passa de `docs/reference/checklist.md` para `.agents/skills/conexus-review/references/checklist.md`, ao lado da skill que o usa. A V26 do guia de design aponta a folha de movimento no lugar novo. Os endereços antigos de Produto no site redirecionam com 301 por `site/static/_redirects`, e `site/redirects.test.mjs` prova que cada destino existe.

## Mudança de método: os cartões de antes do quadro saem, com as cinco recusas `card-*`

Em 2026-12-02, ao cartão #1743, o fundador aprovou a estrutura e os oito pull requests em ordem: "Aprovo, pode sim". Este é o sétimo.

Sobre as cinco recusas `card-*` de `check-docs-method.ts` (`card-without-references`, `card-rest-row`, `card-row-verdict`, `card-remendo-version`, `card-remendo-decision`), vindas de "1. Sim" (2026-10-21) e "1. A" (2026-10-25): o firstmate perguntou se o PR 7 as apaga, com a conferência da tabela de referência de um cartão passando à revisão independente. O fundador: "Sim".

Sobre as páginas de `docs/steps/trilhas/`: "Não é pra ser tratado o milestone da trilha de dados, não faz sentido isso. É pra gente ter tratado igual tá no GitHub. A gente tem as diversas trilhas que podem ir se executando paralela e tipo assim, até o milestone, isso da trilha de dados, isso da trilha de, por exemplo, de agente tem que estar pronta. É assim que é pra funcionar. Porque elas não são produtos separados. Então eu acho que a sua solução tá ruim. Pra mim é só apagar o que tem no nosso de documento e pronto." As três páginas (Dados, Agentes e Apps, Redesenho) saem sem casa nova, e o texto fica no histórico do git, em `643e6a5d505e26689c2f80193b15f9395d829804`.

Muda: `docs/steps/`, os cinco arquivos de aprovação dos cartões de antes do quadro e a verificação `approval` saem, com o código que só servia a eles (`ahead of <cartão>` do `stack.md`, o ramo do fechamento de cartão do `method-freeze` e os dois passos de aprovação do `processo`). O roteiro diz que uma trilha é o campo Trilha do quadro, que as trilhas andam em paralelo e que um marco é o ponto em que a parte de cada trilha para ele tem de estar pronta.

## Mudança de método: o processo sai de `docs/`, para `.agents/references/`

Em 2026-12-02, ao cartão #1743, o fundador aprovou a estrutura e os oito pull requests em ordem: "Aprovo, pode sim". Este é o oitavo. À recusa `rule-sentence-twice` de `check-docs-method.ts`, que o firstmate propôs manter com o filtro alargado às regras movidas, uma linha: "Okay".

Muda: as regras L1 a L20 e L27 a L29 saem de `docs/guides/delivery.md` para `.agents/references/delivery.md`, e este registro sai de `docs/approvals/metodo.md` para `.agents/references/metodo.md`; `docs/approvals/` deixa de existir. O guia fica com a L21, a L23, a L24 e a L26. O `method-freeze` guarda `.agents/` e `docs/guides/`, e lê a palavra neste arquivo. A L5 diz que as trilhas são o campo Trilha do quadro, andam em paralelo, e que um marco é o ponto em que a parte de cada trilha para ele tem de estar pronta; a L6 manda a decisão do fundador de uma trilha como comentário no card do pedido e já não guarda um arquivo de aprovação; a L15 guarda só o portão da L20; a L11 manda os Fechamentos do último pull request para uma issue `next-card`. Os tetos: 590 palavras no guia e 1.710 no arquivo novo, a soma que o fundador mantém (2.300).

## Mudança de método: o padrão do `conexus-estudos`

Em 2026-12-03, o fundador aprovou o novo padrão do repositório privado `conexus-estudos`, com as respostas "1. Arquiva / 2. Aceito / 3. Sim / 4. Sim / 5. Sim / 6. Sim"; a 6 aprova este pull request de método (L20).

Muda: o padrão de 2026-12-03 trocou o desenho `estudos/<pasta>/`. Os relatórios moram em `marcos/`, `cards/<n>-<nome>/`, `assuntos/<assunto>/`, `arquivo/` e `referencias/`; cada nota é `<data>-<nome>.md` com cabeçalho YAML (`tipo`, `data`, `assunto`, `card`, `marco`, `estado`, `aliases`); as notas de um cartão ficam soltas na pasta dele; não há `report.md`; o índice do README é gerado por `indice.py`; `mapa-antigo.tsv` mapeia cada caminho antigo. Só as frases sobre onde moram os relatórios mudam (L21 do guia de entrega); as frases de 2026-11-23 acima ficam como história.

## Mudança de método: a porta do agente

Em 2026-12-03, ao cartão #1652, o fundador respondeu "Aprovo as tres mudanças", "Aprvad" (a estrutura em quatro abas) e "1. Okay", e aprovou o cartão com "Aprovo o cartão #1652". Muda uma skill: a `conexus-knowledge` diz que o `knowledge/llms.txt` é agrupado por módulo, com as decisões e a lista "Not documented yet", e que um assunto dessa lista não tem página: lê-se o código dele.

## Mudança de método: as decisões por módulo

Em 2026-12-03, ao cartão #1652, o fundador aprovou a estrutura ("Aprvad"), em que "Decisões = docs/decisions/ agrupadas por módulo" e "o site espelha as pastas, uma para uma", e aprovou o cartão com "Aprovo o cartão #1652". Muda um guia: a tabela de tetos da L24 do guia de entrega passa de `docs/decisions/*.md` para `docs/decisions/<module>/*.md`. As decisões mudam de pasta sem mudar de nome nem de número, e os endereços antigos no site respondem 301. A L21 passa a nomear `site/published.json`, onde a lista do que o site publica agora mora (a unidade U1 do mesmo cartão a tirou de `docusaurus.config.mjs`). Uma decisão fora de uma pasta de módulo de `site/modules.json` passa a ser recusada (`decision-outside-module`), e a skill `conexus-study` manda escrever em `docs/decisions/<module>/`.

## Mudança de método: como achar uma regra, uma decisão ou um guia

Em 2026-12-03, o fundador aprovou a recomendação do estudo do card #1798 com as palavras "Sim aprovo": a skill `conexus-knowledge` ganha a seção sobre como achar uma regra, uma decisão ou um guia (L20), e a ferramenta de busca espera o primeiro agente sem o repositório (o Assistente do Hub), na forma nativa da Mastra (a busca BM25 da Workspace).

Muda: a skill `conexus-knowledge` ganha a seção "Find a rule, a decision or a guide", com três buscas prontas (regra por identificador, regra por assunto, decisão pelo título), e a descrição passa a citar regra, decisão e guia. Nenhum código.

## Mudança de método: as descrições de conectores viram páginas

Em 2026-12-03, ao cartão #1652, o fundador decidiu que as descrições `kit.md` e `live.md` viram a página de conectores e a skill aponta para ela (decisão (c) do cartão), e aprovou o cartão com "Aprovo o cartão #1652".

Muda: as referências `kit.md` e `live.md` da skill `conexus-connector` saem da skill e viram `knowledge/connectors/kit.md` e `live.md`, ao lado de `knowledge/connectors/overview.md`. A skill e as referências `add.md`, `checklist.md` e `gaps.md` ligam para as páginas. O que era regra em `live.md` (a aprovação de uma ferramenta de escrita, decidida pelo fundador em 2026-11-30, e o que o Hub nunca guarda) fica na `SKILL.md`. Nenhum código.

## Mudança de método: o método diz pnpm

Em 2026-12-03, ao cartão #1797, o fundador aprovou a decisão A (o método passa a dizer pnpm, num pull request de método, L20) com as palavras "1. Aprovo 2. A sim as skills / Aprovo o cartão #1797 e a decisão A".

Muda: as skills, a referência de entrega e os guias de código, segurança e testes trocam os comandos `npm` pelos `pnpm` do repositório (sem o `--` antes dos argumentos do script) e o `package-lock.json` por `pnpm-lock.yaml`. Nenhuma regra muda. As entradas anteriores deste registro ficam como estão.

## Mudança de método: o roteiro de uso vira plano de teste do Playwright

Em 2026-12-04, sobre o uso: "1. Sim pode mudar o modelo do cartão e a skill de QA (ver uma skill que faça sentido e já exista em grandes empresas)". Sobre o estudo do fluxo com IA: "A) perfeito do palywright concordo - B) Quero seguir padrao de empresa, use seu principio e questione, não é porque eu pedi algo que tem que ser feito se não é padrão de mercado." "Sem custo por enquanto porque é apenas eu e meu socio por agora seria so por regra a mais". "Minha palavra: A. Okay B. Não C. Okay D. Automatico por agora". Em 2026-12-04, sobre as duas escolhas deste pull request (a QA não faz commit, e o plano e os testes entram pelo próximo pull request do card ou por um próprio; até o Playwright Test estar montado, a prova anda o plano com o `agent-browser`): "2. Aceito".

Muda, só de documentos (L20): o roteiro de uso do cartão é um plano de teste dos Playwright Test Agents, em Markdown, sem campo a mais; a `conexus-qa` o roda (planner só quando falta o plano, generator, execução, healer só para localizador quebrado), com um teste por cenário como o generator escreve, captura e trace pela config do Playwright, e o relatório de validação pelos reporters dele, uma linha por cenário com passou ou falhou; a L17 roda o mesmo plano no `teste.conexus.fun` e anexa o relatório ao card. Sem orçamento de tempo ou custo e sem teto de gasto. O merge segue automático dentro do card aprovado. A QA não faz commit: o plano e os testes ficam na pasta da tarefa até o pull request que monta o Playwright Test, que decide a pasta dos testes; dali em diante o próximo pull request do card, ou um próprio, os leva, pelo contrato da unidade. Até essa montagem, a prova anda o plano com o `agent-browser`.

## Mudança de método: o CI deixa de rodar no `main`

Em 2026-12-04, sobre o estudo de CI/CD do Conexus privado, o fundador respondeu: "1. Aprovo 2. Vou fazre dquando chegar a hora de assinar a gente aprova 3. Depois, não vamos virar privado agora como voce falou para testarmos o corte no gratis primeiro 4. Exato". A resposta 1 aprova os três cortes sem custo e a mudança da L17 pela L20.

Muda, só de documentos (L20): a L17 deixa de esperar o `main` verde. O ruleset só deixa entrar um head em dia com o `main` (L14), então a rodada verde do head testou a árvore que o `main` passa a ter, e o CI não roda em push ao `main`. A T14 do guia de testes deixa de dizer que a documentação do Sankhya roda em todo push ao `main`: ela roda nos pull requests que mudam `packages/connectors/` ou o workflow.

## Mudança de método: o `llms.txt` é o único mapa

Em 2026-12-04, à pergunta F do estudo `docs-padrao` (se o `docs/index.md` sai e o `llms.txt` gerado fica como o único mapa), o fundador respondeu "Okay"; é o card #1831 (L20).

Muda: o `docs/index.md` sai. A L24 do guia de entrega passa a pedir `description` no topo de cada arquivo de `docs/` (a decisão fica com a linha `Status:`), e os guias ganham o campo. A L27, a `conexus-explain` e a `conexus-knowledge` passam a apontar o `knowledge/llms.txt`, que ganha a seção dos documentos que o site não publica.

## Mudança de método: o guia de documentação e a língua

Em 2026-12-04, às decisões do estudo `docs-padrao`, o fundador respondeu: B (adotar o padrão pelas referências) "Sim"; C (a língua) "Tudo em Ingles, com i18n, depois adicionamos a doc em portugues"; D (as abas) "Sim, e deixar cada aba ter um overview mostrando igual mastra, quando voce clica ele atévai pra outra aba com todos os tópico daquela parte."; E "Okay"; G "Okay". E à H, sobre a `VISION.md` e as páginas de produto: "Okay aprovo, mas quero começar agora / H2 e reestrutura elas inteiras também". É o card #1831 (L20).

Muda: nasce o guia `docs/guides/docs.md`, com as regras `X`, que adota o Diátaxis, o guia de estilo do Google, o GitLab e a Mastra por referência. A L23 passa a dizer que a documentação do site é em inglês, a visão e as páginas de produto incluídas, e que o português entra pelo i18n. Para o guia de entrega caber no teto, a L24 deixa de repetir o teto das palavras de um card, que a tabela logo abaixo já diz. A G mantém o aviso de página desatualizada como aviso.

## Mudança de método: a V26 aponta para o `DESIGN.md`

Em 2026-12-04, à emenda da H do card #1831 (não traduzir as quatro páginas de produto, e sim absorvê-las nos donos de hoje e apagá-las), o fundador respondeu "Aprovo", e depois: "Aprovo e baseado em tudo que estamos fazendo, sobre restruturação conexus, marcos, cards e etc, criticar e polish vision baseado em referencias que nos guiam". É o card #1831 (L20).

Muda: a V26 do guia de design deixa de apontar a folha de movimento, que sai, e passa a apontar a seção Motion do `DESIGN.md`, a dona do movimento desde a U8. Nenhuma regra muda.

## Mudança de método: as decisões do fundador nos seus donos

Em 2026-12-05, antes de escolher o caminho, o fundador pediu: "Antes de A que eu concordo temos que analisar se são legacy, antigas, filtrar, e ver o que é corret oe faz sentido e ai Sim A". Às perguntas da auditoria das decisões dele, no mesmo dia: "1. A 2. Tirar 3. Não se le até remove que ele existe 4. Valer a de 05/12 5. Apertar 8. Sim 9. Okay 17. Okay". Cada regra vai para o dono dela; aqui ficam as frases.

- Referências da mesma categoria (`conexus-study`, `sources.md`). Em 2026-11-10: "para mim você só copiou o que você viu no Databricks ... nossas pesquisas têm que ser baseado em repositórios de referência, que já tem time de engenheiros. Não pode assumir coisa." Em 2026-11-15, sobre a camada de dados: "Se a gente for implementar uma coisa que está destoando delas, tem que virar decisão e tem que investigar o porquê."
- Mitra e Kiro só pelos estudos salvos (`sources.md`). Em 2026-11-09: "Não era pra você pesquisar na internet".
- "Como vai ser feito" em cada caminho (`conexus-study`, `report.md`). Em 2026-11-24: "Esse estudo ele foi muito de teoria e não de como a gente vai implementar, como que isso vai ser feito."
- Mapa do desenho, entrevista em rodadas e decisão antiga como premissa (`conexus-study`). Em 2026-11-23: "Se você tiver dúvidas, me entreviste pra gente alinhar perfeitamente o que deve ser implementado, em vez de você ficar escrevendo card e eu tendo que toda hora falar que tá errado".
- Perguntas prematuras e técnicas fora (`conexus-study`). Em 2026-11-09: "vamos decidir você ... ele viajou muito e tá complicando coisa que não precisa complicar".
- Mapa da execução num estudo de refatoração (`conexus-study`). Em 2026-10-24: "A gente fez a pesquisa, a gente gastou os contextos, a gente entendeu os problemas e a gente sabe a solução."
- Laço com modelo real em Sonnet e um eval por caso (`conexus-eval`). Em 2026-11-26: "Cara, utilize o Sonnet ao invés do Haiku. O Haiku ele é muito ruim." Em 2026-11-03: "Não precisa de tudo isso de teste não".
- Limite crítico suspeito primeiro da nossa implementação (`conexus-study`, `conexus-eval`): regra dele de 2026-11-19, sem frase literal guardada; vale pelo "1. A" de 2026-12-05.
- Saída da biblioteca sem remendo cosmético (C82 do guia de código). Em 2026-10-22: "Tem que ser assim sem remendo, natural, nativo, estamos focando em coisa pequena ao invés do desenvolvimento do produto."
- Erro engolido (C53 apertada). Em 2026-10-29: "a gente estava suprimindo alguns erros. Para mim isso não é bom". Em 2026-12-05: "5. Apertar".
- Variáveis do servidor antes do merge da nota (`conexus-scope`, `card.md`): regra de operação de 2026-11-23, sem frase dele guardada; vale pelo "1. A" de 2026-12-05.
- Sem runner pago ou maior (L15). Em 2026-11-25, ao estudo do CI: "A a / B okay / C nao / D levar".
- Causa raiz também nas referências (`conexus-build`, `bug.md`). Em 2026-12-02: "sempre quando for ver a root cause, também ver as referências".
- O repositório antigo (resposta 3). Em 2026-11-30: "repo antigo legacy que nem é pra ver". Em 2026-12-05: "3. Não se le até remove que ele existe". Saem a linha do `AGENTS.md`, as instruções de ler e trazer código dele nas skills e nos documentos, e a captura das telas antigas.
- O poteto-mode no brief de construção (resposta 4, `conexus-build`). Em 2026-12-05: "Mas só lembrando para não ser patch nem gambiarra, usar /pstack:poteto-mode e seus principios para a mudança ocorer no fluxo e lógica correto e refazer o que precisa. Sem hardcode, sem lógica mal feita igual era o heard, por exemplo." Substitui o poteto-mode fora do worker, de 2026-12-01.
- O que obriga um estudo (resposta 9, `conexus-study`). "9. Okay": obrigam os registros de `docs/decisions/` e a `VISION.md`; a página apagada da trilha de dados é história.
- O local do dado (resposta 2). "2. Tirar": saem a coluna "Leaves Brazil" de `docs/architecture.md` e as frases "in Brazil" de `docs/reference/boundaries.md`.
- A regra de pacotes (resposta 8). "8. Sim": vale a 0003, mesmo antes de um segundo consumidor.
- Argo no lugar do firstmate (resposta 17, L6, L13, L14 e L17). "17. Okay".
- "Ficha" no glossário (resposta 16): entra no sentido de agente em `docs/glossary.md`; o sentido de unidade sai, porque a unidade tem as seis partes. "16. Okay".
- País e setor (linha 35 da auditoria, `VISION.md`). Em 2026-12-05, ao merge deste pull request e à frase da visão: "Sim". Como a frase passava do teto, no mesmo dia ele escolheu a opção "A": o teto da `VISION.md` sobe de 1600 para 1625 palavras (a tabela da L24 e o `check-docs` que a aplica).

## Mudança de método: os documentos falam o vocabulário de hoje

Em 2026-12-06, depois de o quadro ser refeito, ao relato de que o roteiro e outros documentos ainda usavam a numeração antiga das etapas e citavam documentos que saíram, o fundador respondeu: "Corrige docs antigos e legacy então" (L20).

Muda, só de documentos: o roteiro passa a trazer os 16 marcos, e as etapas numeradas ficam numa seção de histórico; os guias de dados, design, segurança e testes e as skills `conexus-connector` e `conexus-scope` perdem o número de etapa antiga; a marca da D29 passa a dizer quem a aplica, o Hub, no lugar de "from step 15"; a L21 chama o repositório dos estudos pelo nome de hoje, `conexus-notes`; e os links para este repositório, neste registro também, levam o dono de hoje, `AI-Conexus`. Nenhuma regra muda.

## Mudança de método: o relógio das cópias na D27

Em 2026-12-07, ao cartão #1648, na página da spec, à pergunta se aprovava o texto novo da D27, o fundador respondeu: "Sim, aprovo a D27" (L20).

Muda, só de documentos: a D27 do guia de dados passa a ter duas exceções, o relógio das cópias e o agendador do Mastra. O relógio guarda a próxima hora na linha de cada cópia, lê as cópias no início do Hub, quando uma é salva e quando uma vence, não arma temporizador sem cópia agendada e tenta de novo a cada minuto quando o banco não responde. As duas últimas frases da regra, sobre o Mastra, ficam como estavam.

## Mudança de método: o texto sobre o kit antes de o núcleo virar pacote

Em 2026-12-07, ao cartão #1650, à pergunta "aprova mudar só o texto da skill conexus-connector e dos guias de design e de testes, sem mudar nenhuma regra?", o fundador respondeu: "Sim" (L20).

Muda, só de documentos: a skill `conexus-connector` e os guias de design e de testes deixam de citar a pasta do núcleo dentro de `packages/connectors` e passam a falar do kit e dos pacotes de conector, num texto que vale antes e depois de o núcleo virar um pacote próprio. Nenhuma regra muda.

## Mudança de método: onde o conector exporta o seu dublê

Em 2026-12-07, ao cartão #1650, à pergunta "Posso corrigir o passo 9 do guia de criar conector?", o fundador respondeu: "Sim" (L20).

Muda, só de documentos: o passo 9 de `add.md`, na skill `conexus-connector`, manda exportar o dublê do conector por `packages/connectors/src/testing.ts`, e não pelo índice do kit, que o `index.test.ts` recusa carregando um dublê. Nenhuma regra muda.

## Mudança de método: onde o conector declara o seu `perProject`

Em 2026-12-07, ao cartão #1650, à pergunta "Posso fazer o merge do PR 1912, e depois corrigir as duas linhas do guia e fazer o merge da correção quando os testes passarem?", o fundador respondeu: "Pode fazer o merge" (L20).

Muda, só de documentos: o passo 9 de `add.md`, na skill `conexus-connector`, manda pôr o `perProject` do conector no valor `PER_PROJECT` de `packages/connectors/src/calls.ts`, que o `catalog.test.ts` compara com as definições, e deixa de citar o `kernel.test.ts`, que não existe mais. Nenhuma regra muda.

## Mudança de método: o conector começa por um comando

Em 2026-12-07, ao cartão #1920, à pergunta se o código e o guia de conector podiam entrar na `main`, o fundador respondeu: "Nossa, pode fazer sim e já atualiza no package a skill que tem. Eu acho que a gente tem skill ali de criar conector, né? Deixar isso bem orientado." (L20).

Muda, só de documentos: a skill `conexus-connector` passa a começar por `pnpm run new-connector`, dá o caminho de quem faz o primeiro conector e aponta as pastas de exemplo de hoje; em `add.md`, os passos 1, 4, 6 e 9 seguem o comando e o registro único em `CONNECTORS`. Nenhuma regra muda.

## Mudança de método: um login OAuth compartilhável copia para o lago

Em 2026-12-07, ao cartão #1844, à pergunta se podia corrigir essa frase da skill `conexus-connector` e fazer o merge quando os testes passassem, o fundador respondeu: "Pode corrigir essa frase. e fazer o merge quando o teste passar." (L20).

Muda, só de documentos: `lake.md` e `gaps.md`, na skill `conexus-connector`, deixam de dizer que nenhum login OAuth copia para o lago. Quem não copia até o #1672 é a credencial `EXCLUSIVE`; a `SHAREABLE`, como a da Agenda Google, copia. Nenhuma regra muda.

## Mudança de método: o 200 do endereço sem rota na S48

Em 2026-12-07, ao cartão #1929, à pergunta que trazia a frase nova da regra S48, em que um endereço errado responde 200 e não 404, o fundador respondeu: "Aprova essas duas que você trouxe. E pode construir os cards sim, se fosse seguindo nossa metodologia, né? E fechar os PRs antigos, pode." (L20).

Muda, só de documentos: na S48 do guia de segurança, um endereço sem rota fora de `/api/` e `/assets/` recebe a página das telas com 200, e a própria página diz em português que não encontrou; `/api/` e `/assets/` seguem com 404.

## Mudança de método: a regra do conector vem do que é nativo do sistema

Em 2026-12-08, sobre como a cópia de cada sistema tem que ser estudada, o fundador disse: "Exato, nfelizmente tem que ser bem analisado o tap de cada sistema quando é assim ne, não tem o que fazer. Porém tem que utilizar principios do Sankhya nativo, porque eles podem serem personalizados e para servir de regras tem que ser o que é nativo, pela docs e etc." E em seguida: "Vamos ter que deixar isso bem claro na skill do sdk de conectores, como regra" (L20).

Muda, só de documentos, na skill `conexus-connector`: a regra de um conector, para qualquer sistema, vem do que é nativo dele e do documento oficial, com o link, e o que a base de um cliente mostra é só medida. Antes de uma tabela ir ao lago, `lake.md` pede quatro respostas por tabela e a medida por contagem, e registra o limite de uma lista por offset sem total (https://github.com/AI-Conexus/conexus/pull/1938). `add.md` e `checklist.md` apontam para essa seção.

## Method change: the pull request explains itself, the review compares, an agent proves the card

On 2026-12-08, having seen that the process was not being followed, the founder said: "sempre comparar com a referencia seja na revisão ou no registro do PR (tipo o infintiary que explicou cerinho colocou até antes e depois, imagens e etc para ficar explciado)" and "analisar nosso processo e2e apenas para adaptar o que da de improovement, guardraisl". To the proposal below, as put to him, he answered "Okay" (L20):

1. A pull request that explains itself: "For you" (what changed, how to try it, what was not proved), before and after, and a reference table that says what we did differently and why. A screen change needs pictures at computer and phone width.
2. A review that compares: the reviewer writes their own design first, opens each reference in its code, runs the new version beside the old one, publishes the result on the pull request, and then checks the fixes too. The spec answers the same question: in which reference does this piece exist?
3. A board that can be trusted: the board command points out a closed card outside Done, a card without MoSCoW, and an open task hidden under a closed card.
4. Each rule in one place: the method lives in conexus, and the firstmate skills point to it. This ends the contradiction about who proves a card.

Not copied from Infinitary: its long instructions, its own board, or the full process for a one-line change. The program that checks a pull request before a merge comes later.

On who proves a card, his word of 2026-12-07: "para de pedir pra mim fazer essas verificações ... voce ja tem acesso ao hub do teste e consegue validar como eu".

Documents only, items 1, 2 and 4 on this repository's side (item 3 lives in the firstmate repository). The pull request text has one owner, `conexus-build/references/pull-request.md`, and names its card with "For #N", never a closing word. C75 asks a row for every new piece, stored field and guard. The review writes its design before reading the solution, runs the change beside the base, is incomplete without its design and its comparison, and its reviewer checks the fixes. L6, L9, L17, L19 and `conexus-qa` give the proof of a card to an agent that built none of it; approval of the spec, merges and publishing stay with a person. Text said twice in the study, brief and screen references leaves.

On when screen texts are approved, his product decision of 2026-12-08: "Aprovo textos ja na spec e não no fim" (L20). L6 puts the screen texts in the spec he approves, the cartão template lists each new or changed one on his page,, and L19's closing no longer asks for his text review.

## Method change: each lake table chooses its read and delete strategy from one guide

On 2026-12-08, to the proposal that the map of data-sync strategies go into the `conexus-connector` skill now, so that every agent that creates or reviews a connector chooses each table's read and delete strategy from it, and that the connector kit's types become card #1961 with its own spec, the founder answered "3. A" (L20). The 200-call rule of #1960 is the one he approved for #1947 on 2026-12-08: "Pode sim".

Documents only, in the `conexus-connector` skill: `references/sync-strategies.md` holds the questions in order, the delete step, the Sankhya examples and what the references do; `SKILL.md` links it; `checklist.md` asks each table for its read mode, its delete strategy and, for a `CHANGED` table, whether any row has an empty change date; `lake.md` states when a table is read whole. No kit code and no delivery rule changes.

## Method change: one shape for every worker's brief

On 2026-12-08, to the proposal for a shared pattern for the context that every worker gets, following Infinitary, the founder answered: "Pode seguindo padrao do infinitary e em relacao ao knowledge se julgar necessario e aos documentos da etapa se acha necessario. Avalie" (L20). He approved items 1 to 5. Item 1 is a fixed frame: his words verbatim first, then the goal, constraints from a closed list, the delivery and a note. Item 2 is the required fields for each brief type (build, review, QA proof, spec or study): reading, access to check, machine limits, out of scope and the report's first line. Item 3 is a first step for every worker: it restates the task and confirms that it can deliver and prove the work before its first edit. Item 4 is a size printout for each brief. Item 5 is that a change mid-task amends the brief and keeps a record. Item 6, measuring the effect of brief size, is a later test. The method lives in this repository, and firstmate only points to it.

Documents only. `conexus-build/references/brief.md` becomes `.agents/references/brief.md`, which is shared by the four types and cites Infinitary at commit `a5437dc2`. `conexus-build`, `conexus-review`, `conexus-qa`, `conexus-scope` and `conexus-study` point to it instead of repeating it. `knowledge/` describes the code, not the method, so it does not change.

## Method change: the card names the stack skills each unit calls

On 2026-12-09, a study of 352 worker sessions found that 50 loaded at least one stack skill, and that the way a text names a skill decides whether it is loaded: the generic "all stack skills are available" launcher line was followed in about 0% of the pairs it should have reached (1 of 341), a skill named outright about 30% (27 of 89 builds load `typescript-best-practices`), and the flat list of 21 skills weighs about 52k tokens of bodies alone. The founder had said: "eu achei que já estava assim ... vale a pena eles avaliarem, né? Não tô falando para carregar todas as skills da AWS" and "tem que ser muito bem construida baseado em fatos, analises e provas". To the two questions of the study he answered "1. Sim" (way A, this method PR) and "2. Sim" (firstmate's launchers drop the flat "all stack skills available" layer and pass only the skills each unit names) (L20).

Documents only. `docs/reference/stack.md` and the card template derive each unit's skills from the rows the unit calls (its reference-table rows), with the skill line it follows or "Skills: none", not from every row of its folders. `conexus-build` explores the radius, loads the skills the unit names and `typescript-best-practices` and no other stack skill, and lists the skills loaded in the pull request text. `conexus-review` loads the skills the units name; a unit that calls a `stack.md` row with a skill but names none is a card finding. `brief.md` adds the skills to the build and review reading. `conexus-study` and `conexus-qa` do not change: the study already loads the maintainers' skill of each touched library, and 0 of 21 QA sessions needed a library skill.

This replaces layer b ("all stack skills available") of the decision of 2026-12-01 to give the context package skills in three layers, which now holds only the skills each unit names. That part is already done in firstmate's private launchers, outside this repository.

Measure to rerun on 2026-12-23 with `measure_skills.py` and `relevance.py` of the study, over the build and review sessions under the new text: the named skill is loaded in at least 80% of the builds and reviews of units that name one (baseline about 30%); no session loads more than 3 stack skills its units did not name; the "generic line" row reads 0 pairs; and 5 sampled pull request texts list the skills loaded, matching their units.

## Method change: the web follows the market's structure, its text comes from i18n, and `harness/` leaves

On 2026-12-10, on refactoring `apps/web` before the new screens, the founder said: "Segue com o recomendado, desde que siga padrão de mercado e siga igual referência para a gente não inventar folder structure, frontend architecture and so on". To the proposal that the web's subjects keep their names, that each subject's `public.ts` leave the web and that dependency-cruiser hold who imports what, he answered "Sim" (14:28Z). On the server-structure study, the same day, he answered "D1 A" (`harness/` leaves, on the server and the web; its subjects join `hub/`) and "Pode ser" to card #2042 beside the refactor. To card #2044's page he answered "1. A / 2. A / 3. Sim", and to its amendment "Aprvo escolho A" (L20).

On language, the same day: "lINHA 23 DE DELIVERY TA ERRADA então é antiga, e não faz sentido"; "Não tudo em inglês também não, vai ser i18n, precisamos do Pt-BR ksksk estamos no Brazil"; and "Tudo em ingles foi pro argo e pra documento nosso de desenvolvimento e etc, agora em relação ao app é i18n que não tem língua hardcodada". On the names the connectors declare: "B já vamos corrigir, como vamos pro hub de teste mudar e na minha empresa quase ninguém muda, já quero corrigir e vamos até que ver em relação a nossa SDK de conectores" (L20).

Documents only, the method pull request (M1) of card #2044, which also carries the method part of #2042 and the text rules of #2047 and #2049:

- Web W1 gives the new tree: `components/ui/` and `components/` in place of `ui/` (shadcn `components.json`), `locales/` for the catalogs, no `harness/`, and subjects with `api/`, `components/`, `hooks/` and `utils/` as needed (Bulletproof React). W4 replaces the `public.ts` door with an allowed list per subject; W5 names `components/`; W6 lets routes import a subject's files directly; the web's rule on `@mastra/*` leaves, since no web file imports it; W21 and W23 take the new path. Design V62 has a piece born in `components/ui/` or `components/`. Code C4 keeps the door on the server only; C6 drops `harness/`.
- A new web rule, W37: every visible string, accessible name and placeholder comes from the i18n catalog, in `pt-BR` and `en`; code, keys and documents are English. The connector skill says a connector declares each text a person reads in `pt-BR` and `en`, and its names in the lake do not change.
- Delivery L23 loses only its wrong first sentence, which put the Hub's text in Portuguese; it now points to the catalogs, and `PRODUCT.md`, which repeated it, follows.
- Decision 0088 records `harness/` leaving. `docs/architecture.md`, `add-a-subject.md`, `apps/server/AGENTS.md`, `apps/web/AGENTS.md`, `docs/guides/data.md` D1 and the skills that named the web's `ui/` follow.

The code moves later, in the units of #2044 (U6 to U9), #2042's server pull request and #2047. Until then the guides describe the target, and web W1 says which parts the code still holds. Lines that name a file still in `harness/` (`docs/reference/stack.md`, `boundaries.md`, `docs/product/telas.md`, `knowledge/`) change with the pull request that moves the file.

## Method change: a suite that failed whole gets no second run either

On 2026-12-11, to the night plan's method pull request that makes testing T4 also name a suite that failed whole, the founder answered "3. Okay" (L20).

Documents only, one sentence of testing T4. `scripts/test-run.ts` already refuses that second run since [PR #2111](https://github.com/AI-Conexus/conexus/pull/2111) (card #1660), whose review listed the missing sentence as a Fechamento.

## Method change: the web and design guides take the d2 shell

The founder approved the d2 shell on 2026-11-30, "Aprovado tudo do prototipo", and its panels on 2026-12-10: "Segue com A, aprovo settings e outras telas". He approved the page of [card #2045](https://github.com/AI-Conexus/conexus/issues/2045) with his answers recorded on the card, on 2026-12-10: "I. A" (Início has no panel while there is nothing to list in it), "Sim Fica com A na II" (the palette uses the Base UI Autocomplete the Hub already has), "III. A" (on touch from 768px, a button always visible below the mark opens and closes the panel) and "IV. A" (the current place's marker slides, the phone drawer's groups enter in steps, and Ctrl+B leaves a text field alone) (L20).

Documents only, the method pull request (M2) of card #2045:

- Web W1: the tree gains `config/`, which holds the Hub's places. The rule's tag stays; the dependency-cruiser change lands in U2.
- Web W30 is rewritten to the d2 shell: a 72px rail opened by the Conexus mark, the company below it, a 240px panel the area swaps, and the collapse button in the mark's place. A Projeto, Configurações and the Central keep the rail and swap the panel. The collapse choice is not kept in the browser, although W30 asked for that before: the code does not keep it.
- Web W31: a Projeto keeps the rail, Apps current, and swaps the panel. W32: Configurações keeps the rail, Ajustes current, with no "← Voltar", and Integrações opens there. W36: `places.ts` in `config/` declares the rail's sections and places, read through `placesFor`.
- Design V19: the frame is light in the light theme and graphite in the dark one. V26: the sidebar's width, the current marker and the drawer's groups move. V56: the 312px drawer with "Fechar navegação". V58: the panel's group titles are 24px on a pointer.
- The design guide's Overview and V5 follow V19 under the same approval of the d2 shell: the frame is no longer dark in both themes, and the current item takes the fill V19 names.

This W30 replaces the W30 of the R2 entry above (2026-11-26), with its "Nova conversa", "Conversas" and "Recentes" in the Hub's bar.

The code follows in the card's units; until then the guides describe the target.

## Method change: the collapse button leaves the mark in place while the panel is open

On the two choices the independent review of [PR #2122](https://github.com/AI-Conexus/conexus/pull/2122) raised, the founder answered on 2026-12-11: "1 b / 2 A". His "1 b", [recorded on card #2045](https://github.com/AI-Conexus/conexus/issues/2045#issuecomment-7619020801): with a mouse, clicking the Conexus mark goes to Início, and the collapse button sits beside the mark, or shows only when the panel is collapsed, instead of taking the mark's place. Asked whether to open a small method pull request that aligns W30 with it, he answered on 2026-12-11: "Sim" (L20).

Documents only, one sentence of web W30, in the form PR #2122 builds: on a fine pointer the collapse button sits beside the mark while the panel is open, and replaces the mark on hover only when the panel is collapsed. The touch button below the mark from 768px and Ctrl+B do not change.

This replaces "the collapse button in the mark's place" in the d2 shell entry above ([PR #2119](https://github.com/AI-Conexus/conexus/pull/2119)).

## Method change: web W29 carries the addresses #2136 gave the screens

[PR #2149](https://github.com/AI-Conexus/conexus/pull/2149) (#2136, U6) moved a company to the root of the address by its nickname, a Projeto to its name and a connection to its slug, and made the addresses by id redirect. The check that keeps the method apart from code refused `docs/guides/web.md` in that pull request, so the guide was left out of it. Asked to open the documents-only pull request that brings W29 and the pages that quote the old addresses up to date, the founder answered on 2026-12-11: "Aprovado" (L20).

Documents only, no rule changes meaning: W29 writes Primeira entrada as `/welcome/<id>/<step>`, Empresa as `/<nickname>`, Projeto as `/<nickname>/projects/<name>/<tab>` and Configurações as `/<nickname>/settings/<section>`. The reserved nicknames stay in `RESERVED_NICKNAMES` (`packages/hub-api/src/address.ts`); W29 does not repeat them. `docs/product/telas.md` takes the route file names `$project` and `$connection` and the first entry's addresses (`/welcome/$companyId/<step>`); the how-to on a conversation's trace says where the company id is now found.

## Method change: a screen's parity sheet, and replace, never beside

The implementation study showed what slipped through review and QA on approved screens: the rail without names, the collapse button always visible, the Prata layer unlike the approved one. The founder answered on 2026-12-11: "1. Aprovado" (option A of the study: no new skill, the rule written into `conexus-scope`, `conexus-build`, `conexus-review` and `conexus-qa`), and, on the old front: "eu não estou apegando ao front atual, se precisar excluir sem necessidade de masnter para migrar [...] é perigoso ir migrando e ficando dead code, legacy e etc" (L20).

A card with a screen carries a parity sheet: the approved captures it follows and, under each, the elements it draws, each built by a named unit or left out by the founder's word. The build captures the same states and compares row by row, the review opens each pair, and QA treats an approved element the build lacks as a finding. A unit that rebuilds a screen deletes the screen it replaces, with what only it used, in the same commit, after a blast radius on that screen.

## Method change: web W30 follows the collapse button of choice M A and the rail's names

The founder approved the collapse button of choice M A on 2026-12-10, "Segue com A, aprovo settings e outras telas", and on 2026-12-11, comparing the built shell with the approved one, answered "3. Okay" to fixing the two deviations as a correction of [card #2045](https://github.com/AI-Conexus/conexus/issues/2045), [recorded on the card](https://github.com/AI-Conexus/conexus/issues/2045#issuecomment-7633165916): the rail shows each section's name under its icon, and the collapse button is hidden until the pointer is near or the keyboard is on it. On 2026-12-11 he decided the mark's click, "na barra lateral inicio quando ela está expandida": open, the mark goes to Início and the button waits beside it; collapsed, choice M A holds and the expand button takes the mark's place.

Documents only, two edits to web W30: the tiles carry their names and the foot says Configurações; on a fine pointer, with the sidebar open, a click on the mark goes to Início and the collapse button waits beside it, shown near the pointer or on the keyboard, and collapsed the expand button takes the mark's place and keeps its focus; on touch from 768px a visible button stays below the mark. The product pull request that builds it is [#2159](https://github.com/AI-Conexus/conexus/pull/2159).

This replaces "the collapse button sits beside the mark, replacing it on hover when collapsed" in the entry above, which [PR #2122](https://github.com/AI-Conexus/conexus/pull/2122) followed.

## Method change: the Dados frame follows the prototype (card #2265)

On 2026-12-16 the founder opened [card #2265](https://github.com/AI-Conexus/conexus/issues/2265) with: "Mesmo que a gente não tenha por agora todasd opções na side bar a estrutura layout, e design tem que se manter igual o protótipo." He approved the card, [recorded on it](https://github.com/AI-Conexus/conexus/issues/2265#issuecomment-7785377432): "1: A. Aprovo", and, for the drawer, decision 2: "3: A. Fica, como diferença aceita" ("Fechar navegação" stays in the drawer). The panel's width, decision 1: "2: A. Todas as barras com 280 px" (L20).

Documents only, four guide lines: web W30 says a 280px panel, the sections Início, Conversas, Dados, Agentes and Apps with a planned one drawn muted, and "Ajustes" at the foot. W31 keeps "only when its step exists" for a Projeto, and a planned place in the company's rail and panels follows W36. W36 also declares each section's panel and each place's status: a planned place keeps its position, muted and inert, with no address, out of the palette and of `placeOf`. Design V56: the drawer is 352px wide, with "Fechar navegação". To keep web.md under its word ceiling, three sentences that repeated other lines (W1's note on `config/`, W12's note on TanStack, W17's note on property names), one that restated W28 and a pointer sentence under W37 were shortened. `DESIGN.md` changes inside the card's units, not here.

This replaces the 240px panel of W30 and the 312px drawer of V56 above, and W31's "never as 'em breve'" for the company's frame.

## Method change: the connector guide covers every source type

On 2026-12-16, after the Connector Foundation opinion, the founder moved [card #1970](https://github.com/AI-Conexus/conexus/issues/1970) to M2: "Sim leva esses cards para M2", because "eu quero que M2 seja pelo menos a base já muito bem consolidada de criação de conectores". To the card's page, the same day, [recorded on the card](https://github.com/AI-Conexus/conexus/issues/1970#issuecomment-7786846925), he answered "1: A. Aprovo" (the card as written) and "2: A. Abre um pedido no quadro": a builder's agent that stops on something the kit does not cover opens an issue with the `next-card` label (L20).

Documents only, in the `conexus-connector` skill, `knowledge/connectors/kit.md` and decision 0080:

- The guide says what `main` has: the child read, the removal list and the weekly whole read are built; the key comparison, a delete mark in the row, change capture and a declared delete strategy stay with #1961. One procedure chooses the read: `lake.md` decides whole or by date with the 200-call table of 2026-12-08, and `sync-strategies.md` decides only which read by date. `gaps.md` names #2224, #2225, #2226, #1700 and #1955.
- New pages: `tables.md`, each field of a table declaration; `sources.md`, the source type, the index from a need to our example, and the request a builder opens when the kit lacks a piece; `changes.md`, what a running copy sees when a connector in use changes. `add.md` gains the two gates, without real access and with authorized access.
- Code is cited as `path#Symbol`, never by line; a check of the symbol is a method-queue item of its own.
- Decision 0080 moves to `Status: Accepted`: the window and full modes were accepted by the approved cards that delivered them (#1460 and the Sankhya's), and both are in `main` and in use. Firstmate decided it from that evidence (delivery L6); the line was late, not the decision.

## Method change: the connector guide follows the declared delete strategy (cards #1970 and #1961)

[Card #1961](https://github.com/AI-Conexus/conexus/issues/1961) ([PR #2280](https://github.com/AI-Conexus/conexus/pull/2280)) made each table declare how a deleted row leaves, which left eleven sentences of the connector guide from [card #1970](https://github.com/AI-Conexus/conexus/issues/1970) wrong. Asked on 2026-12-17, "Autoriza a mudança nos arquivos do método do guia de conectores, para a PR 2287 entrar?", the founder answered: "Okay aprovado" (L20).

Documents only, four files under `.agents/skills/conexus-connector/references/`: `changes.md` names a new removal list as a table's `deletes` set to `LISTED` and no longer lists a declared delete strategy as not built; `gaps.md` says each table declares its `deletes` (four kinds, refused without one) and that only the key comparison, a delete mark the copy acts on and change capture are not built; `sync-strategies.md` ties each mode to its kind (`WHOLE_READ`, `REREAD`, `LISTED`, `MARKED`); `tables.md` replaces the optional `removes` field with the required `deletes` and renames the conformance check `assertDeletesColumns`.

## Method change: the connector skill points to the Connector Factory (card #2298)

On 2026-12-19, asked whether to open the fix round of [PR #2300](https://github.com/AI-Conexus/conexus/pull/2300) and to split the connector skill out of it into a documents-only pull request for his word, the founder answered "SIM" (L20). The same day, after the offline validation of the Factory handoff on [card #2298](https://github.com/AI-Conexus/conexus/issues/2298), he told firstmate: "Tres aprovados, vamos focar na fabrica do meu socio". The three approvals are recorded on the card; the Factory is a build-time tool.

Documents only, under `.agents/skills/conexus-connector/`: a new `references/factory.md` with the path of the tool (pins file and brief, plan, approval on the card, compose in staging, manual wiring, report) and what it never writes; `SKILL.md` lists it as item 12 and says a build reads it for reads from pinned sources; `references/add.md` step 1 points to it; `references/changes.md` says which files of a connector the Factory owns, which refusals it makes, and what a re-plan lists. The commands live in PR 2300, which merges first.

## Method change: the Connector Factory accepts LINK paging (card #2298)

On 2026-12-19, after the kit gained `LINK` paging ([PR #2301](https://github.com/AI-Conexus/conexus/pull/2301)), the founder said: "Aí você faz essa rodada curta para a fábrica aceitar operações com link, sim, porque tem que ser. A fábrica agora é completa." (L20).

Documents only: `.agents/skills/conexus-connector/references/factory.md` step 2 no longer says an operation on `LINK` paging stays `review`; it says the Factory renders a typed `LINK` operation when the evidence shows the next page is a full URL. The code is in [PR #2304](https://github.com/AI-Conexus/conexus/pull/2304).

## Method change: the connector skill points to the environment secret for app keys (card #2310)

On 2026-12-19, after the connector app keys for Gmail had to be added to the test Hub server by SSH and a hand edit, and after being told the alternative is a GitHub environment secret that the publish writes, the founder said: "Vamos ja mover pro github para virar um padrao" (L20).

Documents only: `.agents/skills/conexus-connector/references/add.md` step 10 says the keys come from the environment secret `HUB_CONNECTOR_APPS`, which each publish writes to the server file. The code and the how-to are in [PR #2311](https://github.com/AI-Conexus/conexus/pull/2311).

## Method change: two risk levels

On 2026-12-23 the platform study asked whether the method gets risk levels, option A being: text, visual and small fixes go with a short issue, one review and CI; identity, permission, data and migrations stay as today. To the study's four questions the founder answered on 2026-12-23: "1. B 2. A 3. A 4. A" (question 3 is this one). His complaint behind it: "a metodologia nossa de desenvolvimento não pode continuar assim, senão vai ficar muito caro no Conexus" and "Conexus ta demorando implementação" (L20).

Documents only: delivery L30 classes each card at intake by the files it will change and says which steps each level takes; L5, L9, L17, L19 and L27, testing T25, `AGENTS.md`, the brief and the scope, study, build, review and QA skills follow it. Full risk keeps every step. Low risk drops the study, the cartão and its approval, the QA passes and the closing proof; a small fix in server code stays full, as does any screen that grants or shares access, deletes or invites, holds a connection's secrets, approves a treatment, publishes or guards an iframe. Who may merge does not change. L27 no longer restates the pattern card's steps. Other rules of the delivery file were shortened to stay under its word ceiling, with no change of meaning.

## Method change: the sheet is flush with the frame (card #2343)

On 2026-12-24 the founder sent two screenshots of the Hub shell and said of the bridge between the rail, the sidebar and the content: "Tá vendo esse bridge entre nossa barra, nossa sidebar e o que a gente tem na direita, esses gaps? Tá muito estranho essa estrutura." Shown three options from a study, whose page listed the V19 guide change under option B (flush with a hairline), he answered: "B" (L20).

Documents only: `docs/guides/design.md` V19 says the sheet meets the frame with one hairline, no gap and no corner, and V22 no longer excepts the sheet's corner. The code is in [PR #2345](https://github.com/AI-Conexus/conexus/pull/2345).

## Method change: a screen block is compared and clicked before its last merge, and is never a stack

On 2026-12-24 five pull requests of the Dados screens merged, each with an independent review, and the QA on the test Hub after the merges found one high and four medium defects; three of the reviews wrote that they had neither tested on the test Hub nor compared with the prototype captures. A tree arrow had sat under its own row link for seven days, because the screen tests dispatched the click straight at the button. Stacked pull requests of one block had landed about 20 minutes apart each. Asked to approve three changes to the delivery method: (a) in a screen block, the comparison with the prototype captures and a real click on each new control happen before the merge of the block's last pull request, not after; (b) screen tests click for real, so that what is on top at the control's centre is the control, for every tree and clickable row; (c) a block delivers one pull request, or pull requests independent of each other, not a stack; the founder answered on 2026-12-24: "Aprovo tudo" (L20).

Documents only: delivery L9 says (a) and (c); the block is the card; the review's screen reference, its verdict template and the review brief say how the last pull request is compared, on a local Hub from a head that holds the whole card; testing T31 says (b) for what a unit or a low-risk card adds or changes, and T23 follows; the build and scope skills and the card templates no longer plan a pull request per group.

Asked the same day whether the click rule of (b) applies to what a unit adds or changes, with the screens already built in one sweep card (option A), or to all of them at once, the founder answered: "A". The sweep is issue #2351.

## Method change: the factory is the whole workflow (card #2298)

On 2026-12-19 the founder asked of the connectors: "automatizar o que der, mas ter muito bem documentado, bem direcionado como criar conectores". An evaluation of the Connector Factory found it wrote 15%, 0% and under 1% of three real connectors and proposed the factory as the whole workflow. On 2026-12-24, to the definition, he answered "1. Aprovo", and to whether each connector's scope lists the columns with personal data for him to decide, "2. A" (L20).

Asked the same day whether a double may be written from the documentation before gate 2, marked in a field the conformance reads (option A), or whether testing T29 stays as it was (B), he answered "A" (L20).

Documents only: testing T29 takes that one exception. Under `.agents/skills/conexus-connector/`, `references/factory.md` is rewritten as the 14 steps from a system's name to a connector in use, with the scope card (personal-data columns and allowed addresses), `facts.json`, what `connector-check` says and how to answer it, and the version rules; `add.md`, `checklist.md`, `changes.md`, `gaps.md` and `SKILL.md` follow it. Decision 0094 records the definition. The commands live in the code pull request, which merges first.

The second independent review of 2026-12-24 left four closings in the guide, answered in the same pull request: `add.md` and `checklist.md` say the T29 exception everywhere, the review runs `connector-source --check`, the prose of an OpenAPI file is read by the agent, and each answer to a question is defined.

## Method change: the code rubric is the standing review criterion

The founder asked that analysis, review and criticism of code be objective: "Objetivo é o clean code, architecture, system design mas para análise, revisão e critico tem que estar alinhado o que isso significa sem ficar subjetivo, além do thermo". A repository audit answered with a rubric of twelve items, each with a test two readers answer the same way, and a plan with twelve decisions. On 2026-12-24 he approved them: "Aprovo recomendacao das 12" (L20). Decision 10 adopts the rubric as the standing review criterion with two choices: (a) where an export only a test uses conflicts with testing T5, a test-door file per subject; (b) the 300-line limit stays, and a cut passes only when the new file has a subject name. Asked "Abro agora o bloco da rubrica e das verificações automáticas?", he answered: "3. Sim".

Documents only: `.agents/references/rubric.md` is new; `conexus-build` has the author check the diff against it before the push, and `conexus-review` has the verdict cite the item and test letter. No guide changes: each item names the `C`, `T` and `W` rules that already exist. The automatic checks the same decisions approved each land in their own pull request.

## Method change: what to do when a factory fact is wrong (card #2298)

The third independent review of 2026-12-24 left one closing in the factory guide (G1): when the provider's source is itself wrong, as a search that marks its cursor required, the guide gave no way out of the red. The founder approved the factory's definition the same day ("1. Aprovo", L20); he gave no separate word for this sentence.

Documents only: `.agents/skills/conexus-connector/references/factory.md` says to stop and ask with the proof, and that a repeat earns a recorded answer in the tool. Two sentences the knowledge page already holds left the guide, so it stays under its word ceiling.

## Method change: who sees what other people did (security S49)

On 2026-12-24, asked who sees the block "Quem leu" on a source page, the founder objected to deciding case by case: "toda a gente vai ter que ficar escolhendo tipo ah só o dono ou administrador como que a gente tá administrando isso". The rule proposed to him: "informação sobre o que outras pessoas fizeram (quem leu, quem rodou, quem mudou) é de dono e administrador; informação sobre o dado em si é de quem tem acesso ao dado. Novas telas seguem a regra sem passar por ele, e só uma exceção vira pergunta." He answered: "Sim confirma" (L20).

Documents only: `docs/guides/security.md` gains S49 beside S6. The line S49 draws between an attribute of the data and a record of activity is the reading firstmate gave him the same day, after the review asked for it; he confirms it at the merge.

## Method change: a change starts from the test that exists

On 2026-12-24 the founder asked for the CI and the test layer to be simplified: "eu vi que IA, velho, faz muito teste. Às vezes, pra uma mudança, faz, tipo, 10 testes, que exageram muito e não precisaria ter tudo isso." A measured study found the cause in the method: `conexus-build` and testing T27 only told an agent to add tests, and nothing told it to merge, reuse or remove; the median of the last 30 code pull requests was 8 new tests, and 14 of them brought ten or more. Asked about "A regra e o medidor que seguram o crescimento", with "O medidor avisa, sem bloquear. Recomendação: sim", he answered on 2026-12-24: "4.sim" (L20).

Documents only: testing gains T32 (the test that exists comes first; a new test says which defect only it catches; a variation of data is a table row; one level owns a behaviour; no isolation, refusal, secret or access case is dropped for it) and T27 puts a surviving mutant into the owning test or a table row. The build, bug, review, brief and card texts and web W24 and W28 follow. The review reads the meter's warning and counts a new test that no mutation of the change makes fail alone as a finding. The meter, `scripts/test-budget.ts`, is its own pull request: it warns and does not block, also on a new test above 3 s without a `// slow: <why>` comment; the pull request answers a warning in one line of its body. The study proposed refusing that slow test; it was left out because the approval he gave was warn-only.

## Method change: the copied-code check is back in CI (code C26)

On 2026-11-28 pull request #1534 took out the clone gate and jscpd and left C26 to review, on the founder's word "Pode", "Okay pode fazer", "Pode fazer". On 2026-12-24, asked "Confirma que a verificação de código copiado entra no fim do nosso bloco, sem esperar as PRs do seu sócio?", he answered: "Sim" (L20).

This record states the consequence: the check reverts the decision of 2026-11-28 and supersedes it. It fails only on a clone outside a committed baseline. It landed in its own pull request, #2374: `pnpm run duplication` refuses a textual clone that `.jscpd-baseline.json` does not record.

Documents only: C26 in `docs/guides/code.md` is tagged `[CI, review]`. CI sees textual copies only; one owner per fact otherwise stays with the review. CI also fails when `.jscpd-baseline.json` keeps an entry whose clone is gone (`scripts/duplication.test.ts`); the reviewer reads the entries a diff adds, since `jscpd --update-baseline` can add to it.

## Method change: text the CI simplification makes wrong

The founder approved the measured study of the CI and the test layer on 2026-12-24. He was asked "Você aprova as cinco recomendações do estudo e o card para os três buracos, para eu despachar a construção começando pelos blocos A e B?", with item 1 worded "Blocos A e B: menos jobs, nenhuma proteção a menos [...] Recomendação: sim" and item 5 worded "Apagar os gravadores de uso único do Gmail e da Agenda, com os testes deles [...] Recomendação: sim", and he answered "1. Sim" and "5. Sim" (L20).

This record states the consequence: texts of the method that those changes make wrong are corrected, with no new rule.

Documents only: testing T25 and design V18 name `sweep.test.ts`, which checks the phone fields once the sweep opens each state once per width (#2401), and `.agents/skills/conexus-connector/references/add.md` no longer cites `scripts/record-google-agenda.ts`, which the recorders' deletion removes. This pull request merges after #2401 and before the pull request that deletes the recorders.

## Method change: the connector guide catches up with `live`, account tables and a second origin (card #1876)

The independent review of the kit pull request (#2388) found the connector guide behind the code: it still said a connector has one fixed origin and that no source of spreadsheets exists, and the tables page did not name the tables an account has of its own. With `connector-live` (#2392) the guide also still said gate 2 has no tool. Asked on 2026-12-24 "Faço o merge da PR 2388, o kit do Google Drive, no head 0589325c, e você aprova a correção do guia de conectores e a decisão 0096, de que um conector pode ter mais de um endereço fixo declarado?", the founder answered: "Sim aprovo" (L20).

Documents only: under `.agents/skills/conexus-connector/references/`, `factory.md` and `add.md` name `connector-live` for gate 2; `tables.md` adds `tables.account`; `sources.md` marks spreadsheets built and file bytes not; `gaps.md` closes K1 and narrows K4. Decision 0096 records that a system may have more than one fixed API origin.

## Method change: what the recorders' removal left stale

The approval is the one in the entry "text the CI simplification makes wrong", item 5 ("5. Sim", 2026-12-24). This record states the consequence, with no new rule.

Documents only: `add.md` and `knowledge/connectors/factory.md` say `pnpm run record-connector` records Mercado Livre only, and testing T25 and design V18 name `fields.layout.test.ts` again beside `sweep.test.ts`, since it still checks the field of the open search. This pull request merges after the one that deletes the recorders (#2413).

## Method change: S41 and S42 name the OpenTelemetry exporter

On 2026-12-25, on the observability study's board, the founder chose OpenTelemetry "Agora" instead of M10. Asked "Você aprova o Jaeger no nosso servidor, por 14 dias, com a memória livre conferida antes de instalar?", he answered: "Sim Só quero entender com o exemplo real o que é ele mesmo, como que vai funcionar, mas eu autorizo." (L20).

This record states the consequence: S42 names the second exporter, to the store on our own server, and S41 adds that a span carries only allow-listed attributes and names. Decision 0097 holds the choice; 0098 holds his other three answers of the same board.

Documents only: `docs/guides/security.md`, with the debt line of `docs/architecture.md` and row 21.1 of `docs/roadmap.md`.

## Method change: the connector guide says the type is a closed list (card #2445)

Pull request #2452 made a connector declare one type from a closed list of the kit, and the connector guide still listed `category` among the texts a connector writes in two languages. Asked to allow this two-line correction, one of three small choices put to him together (the others: the support code only on error screens, and the data grid keeping its lines), the founder answered on 2026-12-25: "E as 3 escolhas pequenas como recomendou."

This record states the consequence, with no new rule.

Documents only: `.agents/skills/conexus-connector/SKILL.md` drops `category` from the texts a connector declares, and `references/add.md` says it is a `CONNECTOR_CATEGORIES` key.

## Method change: ipê marks three things, the table has its row heights (card #2444)

On 2026-12-25, on the board of the Dados design study, the founder was asked "5. Onde a nossa cor deve morar?" and answered "Camadas e lugar", applied in the whole Hub. On the same board, to "O visual e o caminho B servem para Dados?" he answered "Sim, o B em todas as telas", to "A escala menor vale também para os conectores?" "Sim, uma escala só no Hub", and to "Este protótipo passa a ser a referência do teste de igualdade?" "Sim, com o mesmo teste e fotos novas".

Asked on 2026-12-26 to approve this change to the design guide and the merge of pull request #2467 with a green CI, the founder answered: "7. Aprovo" (L20).

This record states the consequence. V5 lets ipê mark what is on, where the person is and how far the data has come, with at most 2% of a desktop screen at rest. V58 adds the table row (`row-table`, 40px) and the dense row (`row-dense`, 28px), each 44px on touch.

Documents only: `docs/guides/design.md`. The pieces and tokens that follow these rules are in pull request #2458.

## Method change: the guides name Fontes where the company links its systems (card #2445)

Pull request #2456 moves linking from Configurações' Integrações to Dados, Fontes. The web guide's rule W32 and the connector guide still sent the reader to Integrações. Asked whether he approves the text of the Execuções screen and authorizes the correction of these two guides, to merge after #2456, the founder answered on 2026-12-26: "Sim".

This record states the consequence, with no new rule. The Projeto's own Integrações and the provider's return address `/integrations/return` stay.

Documents only: `docs/guides/web.md` drops the Integrações line from W32, and the connector guide's two steps say Dados, Fontes. To merge after #2456.

## Mudança de método: os endereços da reforma das pastas

Em 2026-12-26, como mudança de método (L20), sobre os endereços de `.agents/` e de `docs/guides/` que a reforma das pastas muda de lugar, escritos para valer antes e depois de cada mudança e sem alterar regra alguma (em `{antes,depois}`, vale o que existir na hora). À pergunta "Você aprova trocar os endereços das pastas nos guias, num PR só de documentos e sem mudar nenhuma regra, com o merge depois da revisão e do CI verde?", o fundador respondeu "Sum", lido como "Sim" (ele tinha sido avisado de que um "sim" respondia tudo).
