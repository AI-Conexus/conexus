---
title: Comece aqui
slug: /
---

# Comece aqui

O Conexus junta os dados, os sistemas e o conhecimento de como a empresa opera numa camada de
contexto e ontologia que aprende com o uso. Os agentes e os apps da empresa leem dessa camada.

Este site mostra os documentos do repositório. Cada página é o próprio arquivo do repositório,
lido onde ele está. O botão "Editar esta página" abre o arquivo no GitHub.

## Por onde ler

1. [A visão](../VISION.md): o que o Conexus é e o que ele recusa.
2. [O conceito](../docs/explanation/conceito.md): para quem ele é e o que a pessoa deve conseguir em
   cada área.
3. [O mapa das áreas](../docs/explanation/mapa.md): o que mora em cada área e como se anda entre elas.
4. [As jornadas](../docs/explanation/jornadas.md): quem chega a cada área, o que quer e por onde passa.
5. [A arquitetura](../docs/architecture.md): as partes do sistema, onde cada uma roda e de que ela é
   dona. Está em inglês.

## Como o código funciona

A seção **Como o código funciona** tem uma página por assunto e diz o que o `main` tem hoje. As
páginas entram junto com os pull requests que as escrevem, em inglês. Uma página descreve o código e
não cria regra: as regras moram nos [guias](../docs/guides/), e as escolhas, nas
[decisões](../docs/decisions/). Os dois abrem no GitHub.

## Para rodar na sua máquina

Este site roda com `npm run docs:site`, na raiz do repositório.

Os testes do servidor precisam de um PostgreSQL local descartável. O passo a passo está em
[como rodar os testes do servidor num banco local](../docs/how-to/local-database.md).
