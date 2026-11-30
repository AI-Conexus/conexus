# Screens: where each one lives

One line per screen, by address, in the floors of [web W29](../guides/web.md). A step that adds,
moves or removes a screen changes this file in its own pull request; the card's state matrix
([card template](../../.agents/skills/conexus-scope/references/card.md)) owns the states of each
screen, and this file only says where it is. Its ceiling is none ([delivery
L24](../guides/delivery.md)): it grows by one line per screen.

| Screen | Address | Floor | Who sees it |
| --- | --- | --- | --- |
| Sign in | `/login` | Entrada | everyone |
| Recover a password | `/forgot-password` | Entrada | everyone |
| Set a password | `/set-password` | Entrada | the person holding the link |
| Accept an invitation | `/invitations/<id>` | Entrada | the person invited |
| The page of a link a person sent for the keys of a system: who asked, for which company, the fields asked and **Enviar**, with what the system answered when it refuses; a link that is spent, expired or wrong says so | `/connection-links/<secret>` | Entrada | whoever holds the link, signed in or not |
| An app refuses a pass | `/apps/open` | Entrada | the person the app refused |
| The way in: the last company opened, else the first, else the Central, else "Seus apps" for a person who only uses apps, or "Nenhuma empresa" | `/` | Empresa | every signed-in person |
| Início of a company: the box to the Assistant, its bar of connections and the recent conversations; the card that prepares the company only for whoever invites | `/companies/<c>` | Empresa | owner, administrator, developer, member |
| A conversation with the Assistant born on Início, with the file it shows beside the chat | `/companies/<c>/conversations/<id>` | Empresa | owner, administrator, developer, member |
| Todos os projetos | `/companies/<c>/projects` | Empresa | owner, administrator, developer, member |
| Agentes of the Início: every agent of the company's live Projetos, view only, each with its Projeto, version and state, and when it last ran; filtered by Projeto in the address; the name opens the agent in its Projeto; Novo agente asks the Projeto and opens its Agentes area | `/companies/<c>/agents?projectId=<p>` | Empresa | owner, administrator, developer |
| Automações of the Início: the person's own, with state, next time and actions | `/companies/<c>/automations` | Empresa | owner, administrator, developer |
| The history of one automation of the Início, with its runs | `/companies/<c>/automations/<id>` | Empresa | owner, administrator, developer |
| Dados: a tree beside the rail in place of the conversations (Copiado with the count of the lake's tables; Tratado; Negócio; Apps) and, in the page, the layer the tree opens, Copiado: each connection of the company that works or still has a table in the lake, as a group named "<connection> · Lago" with its table count and, when it is not working, its state ("Nenhuma tabela copiada. Escolha o que copiar na página da ligação." when it has none); each table with its label first, its name in the lake and its origin beneath, when it was last copied, its rows and its interval, and the badge of its last round (Em dia, Rodando…, Com erro with the sentence of its code, Interrompida); Tratado (the treated tables, grouped by system and connection as "Sankhya · <connection>", each with its label first, its name in the lake beneath, its rows and when it was last treated, "Esperando a próxima cópia" before its first run, or the reason its model failed; the last run on top, with **Tratar agora** and, while a run is open, **Parar**, which asks first and then reads "Parando…"; a stopped run reads "Parada por <name> às <HH:MM>", or "Parada." when nobody is known); Negócio (the business models, each with its active version or its proposal, **Novo tratamento** and **Ligar**); the sentence of the role for a member without the treatment, and "Apague e crie o lago de novo na Central para tratar" when the lake was made by a recipe without the treatment's areas; Apps (the tables each app keeps, by Projeto, with the version and the rows, read only); the old address of a copy leads here | `/companies/<c>/data` | Empresa | owner, administrator (every other member sees only the sentence of the role)
| One table of the lake in Dados: Dados above, the connection's name in the lake, the table's label first, its name in the lake and its origin beneath, and the badge of its last round; the tabs Visão geral (the last round, the rows in the lake, the columns, the next round and the interval; the default tab), Colunas (each column with its type and what it holds), Rodadas (each round with when it started, how it read, the rows it read, how long it took and its result, with the sentence of the code where it ended with an error and, for the system's own refusals, what the system answered; **Máquina** opens the size and the peaks of the round) and Detalhes (the name in the lake, the origin, the connection, the mode, the start date and the history) | `/companies/<c>/data/lake/<id>` | Empresa | owner, administrator
| One treated table in Dados: Dados above, the table's label first, its name in the lake beneath and its last run; the tabs Visão geral (the rows and when it was treated, or the reason and line of its failure; the default tab), Colunas (each column with its type and the description it inherits from the copied column), De onde vem (the copied table it reads, linked) and Quem lê (the business models that read it, linked) | `/companies/<c>/data/treated/<name>` | Empresa | owner, administrator |
| One business model in Dados: Dados above, the model's name, its active version or "Nenhuma versão ligada", and its proposal; the tabs Visão geral (the last run of the model; the default tab), SQL (the active version's SQL, or the proposal's when none is on), De onde vem (the tables its SQL reads, linked), Quem lê and Versões (each version with who proposed and who turned it on, and when as day, month and hour, the bound one marked Ligada); **Propor mudança** opens the form filled with the active version, or empty when none is on, and **Ligar** opens the card with the SQL, the tables it reads and what turning it on does (the card fills the screen on a phone) | `/companies/<c>/data/business/<modelId>` | Empresa | owner, administrator |
| Integrações: the connectors the company can link and its connections, grouped by connector, with the window to link | `/companies/<c>/integrations` | Empresa | owner, administrator, developer (reads), member (reads) |
| Where a provider's sign-in comes back to: the page takes the code out of the address, ends the sign-in and returns to Integrações | `/integrations/return` | Empresa | the person who started the link |
| A connection: its state, who tested it and when, Testar with its one-sentence result, its Caderno with Apagar, and Desligar; for a system whose kit declares tables, these under the tab Visão geral, beside the tab Tabelas with what the lake copies from the connection | `/companies/<c>/integrations/<connectionId>` | Empresa | owner, administrator, developer (reads), member (reads) |
| Configurações' index: the sections as a list on a phone; a wide screen opens Minha conta | `/companies/<c>/settings` | Empresa | owner, administrator, developer, member |
| Configurações: Minha conta, Contas de modelo, Meus padrões | `/companies/<c>/settings/account`, `model-accounts`, `my-defaults` | Empresa | owner, administrator, developer, member |
| Configurações: Geral, Pessoas e convites (with Quem usa os apps), Padrões da empresa | `/companies/<c>/settings/general`, `people`, `defaults` | Empresa | owner, administrator, developer (reads), member (reads) |
| Configurações: Memória observacional, the models that observe and reflect on the conversations | `/companies/<c>/settings/observational-memory` | Empresa | owner, administrator, developer, member |
| Configurações: Registro de dados, each read of the company's data by an agent or an app, newest first, 50 a page: when, who, the agent (with "no Projeto {nome}"), what was read, the outcome in four words (Lida, Não encontrada, Recusada, Não lida) and the rows; the filters Pessoa, Agente, Tabela and Resultado in the address; `?read=<id>` opens one in a panel with the conversation, the query with Copiar a consulta and Abrir a conversa on the person's own read; Exportar makes a CSV of up to 31 days, the newest 5,000 | `/companies/<c>/settings/data-reads` | Empresa | owner, administrator |
| Configurações: Memória da empresa, the Assistant's instructions for the whole company and the pages it follows, each with its notes; every member reads, who holds the permission Memória da empresa changes and removes | `/companies/<c>/settings/company-memory` | Empresa | owner, administrator, developer (reads), member (reads), a company role with the permission |
| Configurações: Internet, the list that comes with Conexus, the whole internet's switch and the company's list of domains; every member reads, the owner and the administrators add and remove domains, only the owner turns the whole internet on or off | `/companies/<c>/settings/network` | Empresa | owner, administrator, developer (reads), member (reads) |
| The owner's first entry, steps 1 to 4 | `/companies/<c>/welcome/company`, `model-account`, `team`, `build` | Empresa | owner |
| A Projeto, on its latest conversation; above the area, its open publish request (who asked, the message, Cancelar pedido for the asker, Publicar a versão n and Recusar for an owner or an administrator) and, for whoever does not publish, Pedir para publicar with its box | `/companies/<c>/projects/<p>` | Projeto | owner, administrator, developer, member |
| A Projeto's conversation, with the tab Prévia or Código (`?lens=`) | `/companies/<c>/projects/<p>/conversations/<id>` | Projeto | owner, administrator, developer, member |
| Conversas of a Projeto: the box to the Assistant with the Projeto's connections, and its conversations | `/companies/<c>/projects/<p>/assistant` | Projeto | owner, administrator, developer, member |
| A conversation with the Assistant in a Projeto, with the file it shows beside the chat | `/companies/<c>/projects/<p>/assistant/<id>` | Projeto | owner, administrator, developer, member |
| Agentes of a Projeto: the box to the Construtor, its earlier conversations and the Projeto's agents with their state | `/companies/<c>/projects/<p>/agents` | Projeto | owner, administrator, developer |
| Ferramentas of a Projeto, the tab beside Agentes: the library's tools it may use, each with what it reads, its latest version and the agents that use it, Nova versão and Apagar; a tool the Construtor wrote carries the badge Em código and has no Nova versão | `/companies/<c>/projects/<p>/agents/tools` | Projeto | owner, administrator, developer |
| A tool of the library: its versions, newest first, and Nova versão; a code tool shows each version's code, what it reads and its test result | `/companies/<c>/projects/<p>/agents/tools/<tool>` | Projeto | owner, administrator, developer |
| A conversation with the Construtor, with the draft card of the agent it makes | `/companies/<c>/projects/<p>/agents/construtor/<id>` | Projeto | owner, administrator, developer |
| An agent: the person's conversations with it, the editable configuration (Ligações as selectors, each selected one with its tools beneath, none marked, a write marked `escreve` with its key Pergunta antes / Faz sozinho, Marcar todas as leituras and the free query last with its warning), Publicar and Versões | `/companies/<c>/projects/<p>/agents/<agent>` | Projeto | owner, administrator, developer |
| A conversation with an agent, published or the test one with its draft, inside the agent's page; a write that asks the person is the card Aprovar? in the chat | `/companies/<c>/projects/<p>/agents/<agent>/<id>` | Projeto | owner, administrator, developer |
| Automações of a Projeto: the person's own, with state, next time and actions | `/companies/<c>/projects/<p>/automations` | Projeto | owner, administrator, developer |
| The history of one automation of a Projeto, with its runs | `/companies/<c>/projects/<p>/automations/<id>` | Projeto | owner, administrator, developer |
| Sobre, with its parts Sobre and Versões (`?part=`), where a version is published, or asked to be (Pedir esta) with the open request above the list | `/companies/<c>/projects/<p>/about` | Projeto | owner, administrator, developer, member |
| Quem usa o app | `/companies/<c>/projects/<p>/access` | Projeto | owner, administrator, developer (reads), member (reads) |
| Integrações do Projeto: each connected connection with whether the Projeto may read it, Liberar (whose confirmation says what app, Builder and agents may do) and Tirar | `/companies/<c>/projects/<p>/integrations` | Projeto | owner, administrator, developer (reads), member (reads) |
| Dados do Projeto: the tables of the Projeto's app (Tabelas do app), with their row counts | `/companies/<c>/projects/<p>/data` | Projeto | owner, administrator, developer |
| The rows of one table of the app, 50 at a time, read only | `/companies/<c>/projects/<p>/data/<table>` | Projeto | owner, administrator, developer |
| The old address of a released copy leads to Dados do Projeto | `/companies/<c>/projects/<p>/data/copies/<table>` | Projeto | owner, administrator, developer |
| Central, Clientes | `/operations/clients` | Central | whoever operates the installation |
| Estado do Hub | `/operations/status` | Central | whoever operates the installation |
| Cadastrar cliente | `/operations/clients/new` | Central | whoever operates the installation |
| Cliente | `/operations/clients/<c>` | Central | whoever operates the installation |

## Boxes of an agent's connections

```text
Agente, Ligações
 [x] Sankhya · Matriz  Funcionando
     [ ] Pedidos
     [ ] Consulta   Consulta livre: roda qualquer SQL no banco inteiro
     [Marcar todas as leituras]
```

## Boxes of the write that asks (24.5 U3)

The card is the plan card's design: the same width as the chat column at 1280 px and the whole
column at 390 px; the buttons stay side by side at 390 px.

```text
Na conversa do agente (1280)                       (390)
 ┌ [logo] O Pedidos quer lançar pedido no  ┐      ┌ [logo] O Pedidos quer      ┐
 │        Sankhya · Matriz                 │      │        lançar pedido no    │
 │ Cliente            1                    │      │        Sankhya · Matriz    │
 │ Itens              2 × produto 11 a R$ 10,00│      │ Cliente            1       │
 │ Total              R$ 20,00             │      │ Itens  2 × produto 11 ...  │
 │ ┃ Um pedido foi enviado às 10:12 e não  │      │ Total              R$ 20,00│
 │ ┃ sabemos se entrou. Confira no ...     │      │ ┃ aviso (só com envio      │
 │                   [Recusar] [Aprovar]   │      │ ┃ aberto da mesma escrita) │
 └─────────────────────────────────────────┘      │      [Recusar] [Aprovar]   │
 Escrever outra mensagem recusa este pedido.      └────────────────────────────┘

Decidido: o título e os campos ficam; no lugar dos botões, uma linha
 Aprovado por você · Pedido 98001 lançado, a confirmar.
 Recusado | Recusado porque você mandou outra mensagem
 | Recusado porque você parou a conversa | Não conseguiu lançar
 | Sem confirmação automática. Veja o que o agente leu e confira a observação Conexus …

Página do agente, Ligações
 [x] Sankhya · Matriz  Funcionando
     [ ] Pedidos
     [x] Lançar pedido  escreve     (Pergunta antes | Faz sozinho)
          o motivo, sob a chave, para quem não tem a ação
```

The key is lit on Pergunta antes by default. Faz sozinho is off for whoever lacks the action, with
the reason under the key.
