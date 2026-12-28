# The cartão template

The cartão is the GitHub card's body under `## Cartão`, so its headings start at
`###`; each unit is a sub-issue. Below the founder's page it is in one language, Portuguese or English. No whole files. Firstmate's launcher refuses a unit whose `###`
headings are not these six, in this order.

```markdown
### A página do fundador

**O problema.** <o que a pessoa vê hoje e o que falta, com um exemplo; as linhas da `VISION.md` que
a etapa serve, pela frase (cruzar uma pede antes a mudança ao fundador)>

**O que a pessoa vai fazer.** No fim desta etapa você <ação, pelo que uma pessoa vê>. <os textos de
tela novos ou mudados, por tela; ou "nenhum texto novo">

**As decisões suas.** <cada uma com letras, um exemplo, a recomendação, o veredito (nativo ou
remendo) e o como nativo numa linha; ou "nenhuma">

**Fica de fora.** <o que não entra, e por quê>

**A prova.** <o [plano de teste](use-script.md), num bloco `markdown`; o que você fornece antes; o que
precisa existir antes do merge da nota de publicação, com cada variável nova do servidor, cada item conferido um a um>

### O desenho

<o módulo dono de cada responsabilidade e o que o `main.ts` ganha; a interface de cada um (assinaturas, invariantes, erros);
quem chama quem; as operações da API; os dados e a migração; falha, repetição, concorrência e volta
à imagem anterior; o que o `main` perde>

### As unidades

| Grupo | Unidade | O que entrega | Pastas | Guia além do de código | Depende de |
| --- | --- | --- | --- | --- | --- |

<um grupo por trabalhador ([delivery L9](../../../../docs/rules/delivery.md))>

**Orçamento de código alterado.** U<k>: <linhas, sem testes nem gerados>. Total da etapa: <linhas>.

### Os critérios de aceite

| # | Unidade | Critério, observável de fora, com a recusa | Quem decidiu | Teste que o prova | Nível |
| --- | --- | --- | --- | --- | --- |
| 1 | U<k> | | <palavras e data, registro, regra ou `precedent only`> | <arquivo do teste e o caso> | <must / should> |

### A matriz de estados

| Tela | Primeira vez | Vazio | Carregando | Erro | Não encontrado | Sem permissão | Vencido ou recusado | Quem decidiu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

| Campo de contrato | Quem escreve | Quem lê |
| --- | --- | --- |

Uma etapa com tela leva o desenho de caixas, a 1280 e 390 px, as capturas que o protótipo seguiu
e as peças de `components/` que usa ([a screen](evidence.md#a-screen)).

### A tabela de falhas

| Gravação ou comando, da etapa ou da biblioteca | Duas vezes ao mesmo tempo | Recusada no meio (depois de uma instrução ou chamada) | Uma dependência fora (banco ou terceiro) | O que o processo imprime | Critérios |
| --- | --- | --- | --- | --- | --- |

### A tabela de referência

<a [tabela de referência](evidence.md#the-reference-table), com a unidade e o arquivo novo de cada linha>

**A dívida.** <consertos pequenos deixados, um por linha, que vão para a seção 11 da arquitetura>

### As decisões do firstmate

| # | Decisão reversível ([delivery L6](../../../../docs/rules/delivery.md)) | Por quê, com a evidência | Como desfazer |
| --- | --- | --- | --- |

<ou "nenhuma">

### G<g> O ponto de conferência

<after the group's last unit, before its push: what the build skill's last steps run for
this group (server, route, migration, screen, commands), without repeating the skill>
```

Each unit's body, a sub-issue titled `U<k> <nome>`:

```markdown
Self-contained: a builder without this conversation can execute it.

**Base e modelo.** Commit base, the builder's model and why (Opus for design across modules,
concurrency or a subtle algorithm, else Sonnet), its grupo.

### O que a pessoa vê

The criteria of the unit, by their numbers, in what a person sees.

### O raio da mudança

| Pasta, ou dono de um contrato | Cria, muda ou apaga | Quem importa ou chama |
| --- | --- | --- |

For a file that loses rules to another owner, say what leaves. Contracts
the unit creates, as signatures with the file where they live and no function body: routes
(method, path, access, input, outputs, failures), columns (type, constraint, `on delete` of each
foreign key), exported types with their fields, failure codes. Each state a union with its
discriminant (C21, C22), each id branded where checked (C23), the owner of each shared fact (C26),
the Zod schema of each external input (C27), and whether the model file meets them. When the unit
touches text the model reads, each rule's single owner: skill, agent or mode instructions, or tool
description.

### A peça nativa

Each reference-table row of the unit: what to read in `main` (file, symbol, lines), the
reference lines (`package@version` or `repo@commit`, `file:line`) and the skill line of the
`docs/reference/stack.md` row it calls (`skill/path:line`), or "Skills: none".

### O teste, como comportamento

Per criterion: the test file and case (an existing one first, T32), the recording it touches (T26), the refusal it shows, and
what fails today. Who writes the test and when is in [`conexus-build`](../../conexus-build/SKILL.md). Hand mutations (T27): the line, the mutation,
the test that goes red; one per configuration line added. When the order is not obvious, numbered
steps, each naming its criteria, files, reference and test. With a screen, once Playwright Test is set up, this
unit's pull request also carries, unchanged, the plan and tests
[QA](../../conexus-qa/SKILL.md#the-use-script) left in the task folder.

### A dependência

Another unit's sub-issue it needs, or "Nenhuma."

### O que fica de fora

What the builder does not touch, and what stops it.
```

## What makes a cartão good

- Every folder the build will touch is in a unit's blast radius, with its importers, and so is the
  owner of each contract the unit creates. A
  unit that adds a package lists the shared root files it changes (`package.json`,
  `pnpm-lock.yaml`, `biome.json`, `ci.yml`). A check the step needs is no unit
  ([delivery L20](../../../../docs/rules/delivery.md)).
- Each unit ends green on its own; past the budget of delivery L2, split.
- A contract lands with its first implementer, and a migration that changes the catalog snapshot
  lands with the unit that owns `database-grants.sql`.
- A criterion about a provider's behaviour cites the installed provider's code.
- The founder's page holds only his real decisions: a product choice, references diverging on what
  a person sees, a remendo row of his ([delivery L6](../../../../docs/rules/delivery.md)), a
  guide rule the study found resting only on "implemented so". Never a fact a run can show, a
  technical choice where the references converge, the wording of a library's output, or a
  rare case.
- Every row [code C75](../../../../docs/rules/code.md) asks is in the table, and every file the units
  change is explained by a row or a contract. A remendo row without its proof and its
  [boundaries](../../../../docs/reference/boundaries.md) entry goes back to the study.
- Each invariant in prose has its criterion and test.
- A fact used by two units has one owner unit and one criterion whose test crosses both.
- The order of the work names guide rules by identifier, never restated; each criterion has a step.
- Every write or command the step adds, its own or a library's, has its row in the failure table,
  and each cell names its criterion; a step with no write writes "nenhuma".
- A silent failure mode has a criterion observing it through its API.
- The card takes every item of the open issues labelled `next-card`, or says on the founder's page
  why one waits. Whoever files an item for the next card applies the label.

## The reader's questions

Answer each by card line.

1. For each thing a criterion or contract observes, open the guide that owns it: does the card
   hold against its rules, cited or not?
2. Does each named test reach what it tests through the public door ([testing
   T5](../../../../docs/rules/testing.md))?
3. Does any criterion rest on a fact the study lists as not proved?
4. Does every write the study listed have its row in the failure table?
5. Does the state matrix give every screen its states, and every contract field a writer and a
   reader? A field nobody reads leaves the contract.
6. Does each unit's "O raio da mudança" give every shape its template asks, and the model file its
   verdict on C21, C23 and C26?
7. Does every reference row and every line a unit cites say what the card claims at the installed
   version, with its unit or a reason to stay out and, when built, its trace?
8. Has every foreign key its "ao apagar"?
9. Stacked or interdependent pull requests ([delivery L9](../../../../docs/rules/delivery.md))?
