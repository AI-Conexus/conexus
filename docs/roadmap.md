---
description: The direction of Conexus and what is not done now, in the founder's words.
---

# Roteiro do Conexus

O que fazer, em que ordem e em que estado está cada coisa fica no
[quadro do projeto](https://github.com/orgs/AI-Conexus/projects/1), com um cartão por passo, e
nos [marcos](https://github.com/developmentconexus-ops/conexus/milestones) que o ordenam. Esta
página guarda só a direção. Ela não traz lista de tarefas nem ordem: o que mudar na ordem muda no
quadro.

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
kit, como o Gmail, que o agente consulta e nunca copia; e, mais tarde, a plataforma de dados ou o
banco que a empresa já tem. Ideia nova entra pelo estudo de um cartão, nunca por fora do quadro.

O código dos agentes mora em `packages/agents`
([0084](decisions/apps/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md)). O
Mastra Studio roda só num Hub local, atrás do cookie do Hub, e nunca em produção.

Cada área tem uma trilha, o campo Trilha do [quadro](https://github.com/orgs/AI-Conexus/projects/1).
Dados, Agentes e Apps e Redesenho andam em paralelo e não são produtos separados: um marco é o ponto
em que a parte de cada trilha para ele tem de estar pronta.

## O que não se faz agora

O que nunca se faz está na [VISION.md](../VISION.md). Não se faz também o auto-router, os
subagentes forçados, a pesquisa em três frentes nem o auditor do plano como agente.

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
4. **A 24.6 congela.** Em 2026-10-20: "congelar 24.6", "a gente não vai construir agentes agora".
5. **A 16 vai para depois da 21.1, antes da 22.** Em 2026-10-22.

## As etapas depois das trilhas

A ordem entre elas está no quadro. Aqui ficam, por etapa, a decisão que é sua e o conhecimento que
ela traz, que os números citados em [decisions/](decisions/) e em [conhecimento](https://github.com/developmentconexus-ops/conexus/tree/643e6a5d505e26689c2f80193b15f9395d829804/docs/conhecimento)
ainda usam.

| Etapa | Decisão sua nela | Conhecimento trazido |
| --- | --- | --- |
| 24.6 Workflows e automações: monta conversando o fluxo do orçamento do Sankhya. Congelada | O gatilho do Sankhya | Workflows dinâmicos do Mastra. Seu orçamento é o aceite |
| 24.7 Canais: o agente no Telegram | Nenhuma | Sem ninguém da empresa olhando, `toolApprovers: 'requester'`; até lá, nenhuma escrita que pergunta (`D1`) |
| 21.1 Ver o que acontece: a Atividade, o painel e o uso por empresa | Nenhuma | O OTel ao lado do rastro do Mastra no banco dele (0068) |
| 16 Atualizar sem cortar: conversa enquanto o Conexus é atualizado | Nenhuma | Consertos de execução da auditoria. Testes 9 e 10 |
| 22 Ensaio geral: restaura tudo junto | O lugar da cópia fora do Neon | Ensaios das etapas 2, 7, 9, 12 e 13 |
| A conta oficial da AWS: o lago na sua conta | Região, conta, cotas e certificado | A 0072, linha por linha |
| 23 As outras empresas usam o Conexus | Os riscos aceitos. O plano pago | A seção 11 da arquitetura |
| 20.2 App que se atualiza com um aviso do fornecedor | Nenhuma | S48, num workflow do Mastra |

## O que saiu desta página

Em 2026-12-01 o quadro passou a ser a única fonte do que fazer. Saíram daqui as tabelas de marcos
das trilhas e a ordem entre as etapas; o texto anterior está no
histórico do `main`, no commit `d0cf42095`.
