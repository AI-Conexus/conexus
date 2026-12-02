# Trilha Agentes e Apps

O fundador, em 2026-11-14, ao parecer do conselheiro de produto: "1A. Duas trilhas", "3B. Identidade
da empresa mais direção por app" e "4A. Build semanal fixo". Esta página não é um cartão de etapa
(delivery L5). Ela diz o que a trilha possui e como ela pede dados à
outra trilha. O que fazer, a ordem e o estado estão no
[quadro do projeto](https://github.com/users/leandrotcawork/projects/1); o [roteiro](../../roadmap.md)
guarda só a direção.

## O que a trilha entrega, e para quem

A trilha Agentes e Apps entrega para a pessoa que conversa com o Conexus e para a pessoa que usa o
app. O sucesso se mede nos dois apps de teste do fundador, julgados por ele. Toda quinta, o Builder
da semana reconstrói os dois com modelo real e os mesmos dois pedidos, e o fundador abre e julga.

## Os apps de teste e as capacidades

O fundador é a régua: "eu prefiro eu ser a régua". Os apps de teste: um CRM e um acompanhamento de
vendedor; o gestor vê tudo de cada vendedor; o vendedor entra e vê os seus dados, metas, marcas,
desempenho, clientes e sugestões. Nada de app de brinquedo. O mapa sai: "Deixa quieto sobre o Mapa".

- **Capacidade 4. As pessoas do app e o vendedor.** Entra como vendedor de teste, ligado ao vendedor do ERP, e vê só o seu.
- **Capacidade 5. O design da empresa.** Abre a identidade de design da empresa em DESIGN.md (cores, fontes, formas; as cores dos gráficos saem dela), e a skill de design do Builder faz um app novo nascer com ela. O plano de cada app traz também a direção de design dele.
- **Capacidade 6. O agente dentro do app.** Conversa, na tela de um app, com o agente do Projeto no Hub.
- **Capacidade 7. Avisos e lembretes do CRM.** Recebe no CRM os avisos e lembretes de um dia de uso.

As respostas do fundador:

- **As capacidades, em 2026-11-09, ao estudo delas.** A Prévia usa os dados reais. Veem o banco do app o dono, o administrador e quem constrói (papéis do Better Auth). O Sync tem intervalo por dado, de 15 minutos no mínimo. Dono e administrador editam a identidade da empresa; o app a segue e troca a cor de destaque se pedem. O agente no app: "o agente dentro do app seria o agente dentro de um projeto, o app só meio que teria um visual, stream e uma ponte para o agente no HUB", com o modelo que o construtor de agentes escolher.
- **Aos pareceres do Builder, em 2026-11-09.** O Sync é da empresa, não de cada app: "da empresa faz mais sentido". O vínculo da pessoa é genérico: "a gente não pode focar no sankhya". Sugestões: "Isso é no app". O design, "igual o design.md, que o Impeccable utiliza". Capacidades uma por vez; sem banco de teste agora.

## O que já fechou

Cada etapa fechada tem o seu arquivo de aprovação, com as palavras do fundador e a data do uso: a
[Prévia em endereço próprio](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/a-previa-em-endereco-proprio.md), `A1`,
[o Builder vê o que construiu](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/o-builder-ve-o-que-construiu.md), a
[ficha por agente](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/uma-ficha-por-agente.md), a
[sala e os nomes certos](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/uma-sala-e-os-nomes-certos.md), a
[rede e o navegador sob pedido](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/rede-e-navegador-sob-pedido.md) (congelada em
2026-11-28), [um escopo e a fábrica de ferramentas](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/um-escopo-e-a-fabrica-de-ferramentas.md)
e a [fundação do front-end](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/fundacao-do-front-end.md). O texto de cada cartão antigo
está no histórico do `main`. O que o fundador respondeu
ao estudo de referência de 2026-11-16, sobre como uma plataforma de referência cria apps, fica aqui:
sobre a IA dentro do app, "Agora não; quando um app pedir, forma A", com a nota "Isso já estpa dentro
do escopo no futuro na nossa SDK é para poder ter agentes dentro do app sim"; sobre a opção "não sei,
me ajude a decidir" em cada pergunta do Builder, "Sim, em todo cartão". As outras propostas do estudo
são candidatas: cada uma entra por um cartão do quadro, com a aprovação dele.

O código de agentes mora em `packages/agents`
([0084](../../decisions/0084-the-builder-is-a-server-folder-the-studio-is-for-development.md)); o
que existia antes foi apagado, não adaptado (PR 1523).

## O que a trilha possui

- `apps/server/src/harness/memory/`, como a regra `AGENTS_AND_APPS` do `dependency-cruiser` diz
  (`.dependency-cruiser.cjs`). As pastas de agentes, de especificação, de turno, de prompt e de ferramentas
  saíram na limpeza do harness antigo (PR 1523).
- `packages/app/` e `packages/app-contract/`.
- As telas de conversa.

A trilha consome o contrato de acesso e não é dona dele. Toda pasta que nenhuma página de trilha
nomeia é da Plataforma, como `mastra/` e `harness/model-accounts/`. A Plataforma não é trilha: um defeito nela
entra na frente da fila de quem o achou (delivery L4).

## A interface: o contrato de acesso

Quando o arquivo do contrato vier, em outra tarefa, todo agente e todo app publicado chegarão ao dado da empresa só por ele, com três verbos:
descrever, ler e agir. A página da [trilha Dados](dados.md) traz o que cada verbo responde. Uma
regra do `dependency-cruiser` virá com o arquivo do contrato e proibirá esta trilha de importar de dados qualquer coisa que não seja o
contrato.

## Como pedir uma mudança no contrato

1. Abra uma issue com o rótulo `contrato`. Diga o que a pessoa veria, qual verbo muda e dê um
   exemplo.
2. A trilha Dados responde com um pull request pequeno que muda só o contrato e o teste de
   conformidade.
3. Depois que ele entra, o consumidor entra em outro pull request desta trilha.

## Os passos abertos da auditoria de arquitetura, nos marcos

A auditoria de 2026-11-14 deixou seis passos abertos. Cada um entra num marco desta trilha; os
passos 3 e 8 fecharam com a etapa 2 do harness.

- **Passo 3, fechado.** A sala única de conversa na web (a pasta da sala, apagada na limpeza do harness antigo) serviu os quatro agentes: cada cartão desenhado pelo resultado de uma ferramenta sai de uma linha do registro por ferramenta, e cada agente diz o que é seu. O plano na conversa fica com `packages/agents`.
- **Passo 4.** As regras de prompt trocadas por mecanismo do Mastra ficam com `packages/agents`, que usa as peças nativas do Mastra.
- **Passo 5.** O modo de plano nativo do Mastra (`build` e `plan`) vem em `packages/agents`.
- **Passo 6.** Do dono do conhecimento da empresa, o significado vai para `D4`, na trilha Dados. A memória do Projeto no Knowledge vai com o item 5 da lista do Brain, na página da [trilha Dados](dados.md), e `packages/agents` fica sem ela.
- **Passo 7.** As correções de stack andam ao lado de `A1`, cada uma num pull request. O convite com senha mexe em segurança e pede cartão.
- **Passo 8, fechado.** As pastas dizem o que cada uma é (`harness/` e `agents/<agente>/`, no servidor e na web). Na tela, quem responde nas conversas da plataforma é o Conexus, o agente da empresa responde com o próprio nome, e o menu do Projeto tem quatro grupos (O app, Agentes, Dados, O Projeto). Nenhum id guardado mudou, porque o id de cada agente e as marcas das conversas estão gravados nas conversas.
