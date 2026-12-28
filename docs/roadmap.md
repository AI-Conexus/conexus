---
description: The direction of Conexus, its 16 ordered milestones and its domain verticals, what is not done now, and where each old step went.
---

# Roteiro do Conexus

O que fazer e em que estado está cada coisa fica no
[quadro do projeto](https://github.com/orgs/AI-Conexus/projects/1), com um cartão por passo. Esta
página guarda a direção e a ordem dos marcos, sem lista de tarefas. O quadro diz quais cartões são de
cada marco, e a página do marco, em `marcos/` no conexus-notes, diz como ele fecha; se esta página
divergir deles, valem eles.

## O que o Conexus é

Em 2026-11-09: "A gente não é o lovable, dyad, base44 que
cria app para ser deployado e vendido e acessado por pessoas, o intuito e objetivo do conexus é mais
o foco e ambiente empresarial conseguir desenvolver aplicativos para a empresa que facilite acesso a
informações, interpretações, uso de inteligência artificial, e que dê liberdade criativa o que
muitos ERPs e serviços utilizados travam."

Em 2026-11-17, ao refazer o [conceito](https://github.com/AI-Conexus/conexus/blob/38856162e31f8a8c58f41627c6782cb13f39ebde/docs/product/conceito.md): "é para empresas, industria, que tem
vários dados, conectores, sistemas desconexos e trazer isso tudo para uma camada de ontologia e
conhecimento".

Em 2026-11-17, sobre o jeito de construir: "primeiro mapeando e rastreando todas capabilidades que
faltam para a gente, primeiro construir elas muito bem, estudando vendo repositórios referência e
código e ir copiando o que der porém adaptado para o conexus ...".

Você julga o Builder: "eu prefiro eu ser a régua". Em 2026-11-14, ao parecer do conselheiro de
produto: "1A. Duas trilhas", "2A. Catálogo primeiro, Ontologia por cima", "3B. Identidade da empresa
mais direção por app" e "4A. Build semanal fixo".

## A direção

O Conexus são três Solutions, Dados e contexto, Agentes e Apps, sobre a Plataforma
([VISION.md](../VISION.md)). Os agentes e os apps chegam ao dado da empresa só pelo contrato de
acesso, com três verbos: descrever, ler e agir. Atrás do contrato podem estar as nossas cópias, no
lago de cada empresa, na AWS
([0070](decisions/lakehouse/0070-copied-company-data-lives-in-a-lake-on-aws.md)); as ferramentas ao vivo do
kit, que o agente consulta e nunca copia; e, mais tarde, a plataforma de dados ou o
banco que a empresa já tem. Ideia nova entra pelo estudo de um cartão, nunca por fora do quadro.

O código dos agentes mora em `packages/agents`
([0084](decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md)). O
Mastra Studio roda só num Hub local, atrás do cookie do Hub, e nunca em produção.

Cada área tem uma trilha, o campo Trilha do [quadro](https://github.com/orgs/AI-Conexus/projects/1).
As trilhas andam em paralelo e não são produtos separados: um marco é o ponto
em que a parte de cada trilha para ele tem de estar pronta.

## Os marcos

Ordem aprovada em 2026-12-12: o M0 ao M8 em ordem, depois o M9 e o M10, e por último o M11. Os `P`
andam ao lado. O código `M`/`P` é o rótulo de hoje; o número da milestone, no link, identifica o marco.

| Marco | O que você passa a ter | Quando |
| --- | --- | --- |
| [M0 Hub de teste](https://github.com/AI-Conexus/conexus/milestone/1) | Você usa cada passo novo antes de ele chegar à produção | Primeiro |
| [M1 Lago base](https://github.com/AI-Conexus/conexus/milestone/2) | A cópia dos seus sistemas chega certa e no horário | Depois do M0 |
| [M2 Lakehouse completo](https://github.com/AI-Conexus/conexus/milestone/6) | Seus dados tratados, testados e consultáveis no Hub | Depois do M1 |
| [M3 Lab e evals](https://github.com/AI-Conexus/conexus/milestone/15) | Você compara duas versões do Conexus, com a nota e o custo, e uma mudança só segue se a nota não cai | Depois do M2 |
| [M4 Memória da empresa](https://github.com/AI-Conexus/conexus/milestone/10) | Você aprova o que cada dado é e como se mede, e cada área escreve as suas regras | Depois do M3 |
| [M5 Conexus Agent e Agentic Foundation](https://github.com/AI-Conexus/conexus/milestone/3) | Você trabalha com o seu agente pessoal no Hub, com dados, computador e continuidade | Depois do M4 |
| [M6 Construtor](https://github.com/AI-Conexus/conexus/milestone/4) | Você pede no Hub um app completo, e a sua equipe usa | Depois do M5 e do P1 |
| [M7 Produção](https://github.com/AI-Conexus/conexus/milestone/5) | A sua empresa usa o Conexus novo no dia a dia | Depois do M6 |
| [M8 Agentes e automações](https://github.com/AI-Conexus/conexus/milestone/7) | Você cria os agentes da empresa, e eles trabalham sozinhos no horário, dentro do que você liberou | Depois do M7 |
| [M9 Entrada da empresa](https://github.com/AI-Conexus/conexus/milestone/11) | Na primeira entrada, o Conexus lê o seu site, entrevista você e escreve a memória, que só vale com o seu sim | Depois do M8 |
| [M10 Pronto para outras empresas](https://github.com/AI-Conexus/conexus/milestone/13) | Você vê o uso, o custo e as falhas de cada empresa, e a segunda chega a uma plataforma segura | Depois do M8 |
| [M11 Outras empresas](https://github.com/AI-Conexus/conexus/milestone/9) | Uma segunda empresa entra por convite e usa o Conexus no seu plano | Por último |
| [P1 Conectores](https://github.com/AI-Conexus/conexus/milestone/16) | Você liga os sistemas da empresa pelo login de cada um, sem colar chave | Antes do M6 |
| [P2 Auto router e créditos](https://github.com/AI-Conexus/conexus/milestone/17) | A empresa conversa sem trazer conta de modelo e paga o uso com os créditos do plano | Depois do M5, antes do M11 |
| [P3 Documentação](https://github.com/AI-Conexus/conexus/milestone/18) | Você, um sócio ou um agente entende como o Conexus funciona sem ler o código | Livre |
| [P4 Segurança pós-quântica](https://github.com/AI-Conexus/conexus/milestone/19) | Os dados das empresas viajam com a troca de chaves pós-quântica em tudo que depende do Conexus | Livre |

Em 2026-12-12 o Lab e evals passou do M9 ao M3; os M4 a M9 de hoje eram os M3 a M8; o P1 fechava
antes do M5 e o P2 vinha depois do M4. Texto anterior usa essa numeração
([tabela](https://github.com/AI-Conexus/conexus-notes/blob/main/marcos/README.md)). Em 2026-12-14 o
M5 virou o Conexus Agent e Agentic Foundation.

## Verticais de domínio

A família G reúne verticais de domínio: guarda-chuvas para módulos especializados que usam as fundações compartilhadas do Conexus. Elas não são degraus adicionais da sequência M nem projetos de infraestrutura paralelos. Cada vertical começa por descoberta, conhecimento e definição de escopo; cards de execução só entram no quadro depois de MoSCoW e critérios aprovados.

- **G1 Fiscal Intelligence & Tax Operations** — proposta em descoberta. Conecta legislação tributária, dados operacionais, auditoria, conformidade, Reforma Tributária e inteligência para decisões de negócio. O [marco G1 e seu estudo completo](https://github.com/AI-Conexus/conexus-notes/blob/main/marcos/G1-fiscal-intelligence.md) ficam no repositório privado de conhecimento. Nenhuma implementação ou card de execução foi aprovado nesta etapa.

## O que não se faz agora

O que nunca se faz está na [VISION.md](../VISION.md). Não se fazem também os
subagentes forçados, a pesquisa em três frentes nem o auditor do plano como agente. O auto router,
que estava nesta lista, é hoje o P2.

## O que fica fora do lançamento

Login social. Arquivos enviados por pessoas para dentro de um app. Segundo idioma. Domínio de
empresa.

## O que você fornece

Já fornecido: Cloudflare (Workers Paid e Workers for Platforms), o Neon (o do Hub no plano Launch,
pago, desde 2026-11-12: [0068](decisions/agents/0068-mastra-tracing-in-its-own-database.md)), as
assinaturas de modelo, o E2B grátis, o R2, o usuário de leitura no Sankhya e a conta de laboratório
da AWS ([0072](decisions/lakehouse/0072-the-lab-aws-account-is-provisional.md)). O que falta fornecer, e
quando, está no cartão que o pede.

## As suas respostas

1. **Código antigo só entra com os consertos médios e grandes feitos.** Em 2026-10-13: "2. A".
2. **O roteiro perde o detalhe do que passou.** Em 2026-10-29: "Roadmap pode ir removendo o que foi
   de etapas passadas ... se não vamos ter que aumentar ele". O teto de 1.600 palavras não sobe.
3. **Sua empresa primeiro, as outras depois.** Em 2026-10-30: "eu vou começar na minha empresa ...
   depois disso ... eu vou jogar para as outras empresas".

## Histórico: as etapas numeradas do plano antigo

Nada desta seção é o plano de hoje. Ela serve para ler os números que os
[registros de decisão](decisions/) e os cartões antigos ainda citam. Um número que não está aqui é
de uma etapa já fechada. Os códigos `D1` a `D6`, `A1` a `A8` e `R1` a `R6` eram os marcos das trilhas antigas; o
texto deles está no
[roteiro do commit `d0cf42095`](https://github.com/AI-Conexus/conexus/blob/d0cf42095/docs/roadmap.md).

| Etapa antiga | Marco desde 2026-12-12 | Decisão sua e conhecimento que ela traz |
| --- | --- | --- |
| Lago, etapa 3: os agentes leem o lago | M2 (o Hub lê) e M5 (o agente responde) | |
| Lago, etapa 5: a credencial exclusiva | P1 | |
| Lago, etapa 6: a tabela que o kit não declara | M2 | |
| Lago, etapa 7: a primeira carga numa tarde | M2; a passada inteira, M1 | |
| Lago, a porta de fora | M2 | |
| 24.6 Workflows e automações | M8 (as automações e os gatilhos) | O gatilho do Sankhya. Workflows dinâmicos do Mastra |
| 21.1 Ver o que acontece: a Atividade, o painel e o uso por empresa | M10 | A base OpenTelemetry vem antes (0097, #2447); aqui entra o que a pessoa vê |
| 16 Atualizar sem cortar a conversa | M10 | Consertos de execução da auditoria. Testes 9 e 10 |
| 22 Ensaio geral: restaura tudo junto | M10 | O lugar da cópia fora do Neon. Ensaios das etapas 2, 7, 9, 12 e 13 |
| A conta oficial da AWS: o lago na sua conta | M10 | Região, conta, cotas e certificado. A 0072, linha por linha |
| 23 As outras empresas usam o Conexus | M11; os riscos aceitos, M10 | Os riscos aceitos. O plano pago. A seção 11 da arquitetura |

**Sem lugar certo hoje.** O texto fica como era, até você decidir:

- **24.6, o fluxo do orçamento.** "Monta conversando o fluxo do orçamento do Sankhya"; "Seu orçamento
  é o aceite". Nenhum cartão do M8 traz esse fluxo.
- **24.7 Canais: o agente no Telegram.** Sem ninguém da empresa olhando, `toolApprovers:
  'requester'`; até lá, nenhuma escrita que pergunta (`D1`). O canal do M8 é o WhatsApp;
  se o Telegram continua é a pergunta do [#1757](https://github.com/AI-Conexus/conexus/issues/1757).
- **20.2 App que se atualiza com um aviso do fornecedor.** S48, num workflow do Mastra. O [#1712](https://github.com/AI-Conexus/conexus/issues/1712)
  deixa de fora o aviso que chega de um sistema de fora.

**Duas respostas suas sobre essas etapas.** Em 2026-10-20: "congelar 24.6", "a gente não vai construir
agentes agora". Em 2026-10-22: a 16 vai para depois da 21.1, antes da 22.
