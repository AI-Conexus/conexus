# v0.24.139

A v0.24.138 não chegou ao Hub: a publicação parou na montagem da máquina do Construtor, porque o `npm ci`
rodou sem permissão na pasta do app. Esta versão publica o mesmo conteúdo da v0.24.138, mais o conserto
dessa montagem (https://github.com/developmentconexus-ops/conexus/pull/1637). Para você nada muda: a máquina
do Construtor volta a montar.

Esta versão publica o que entrou no `main` depois da v0.24.137: 69 pull requests. O principal é a etapa
**Segurança: a admissão segura o papel até o commit**
(https://github.com/developmentconexus-ops/conexus/pull/1532), a primeira parte do acesso por grupos e
a saída do harness antigo.

**Esta versão pede um passo seu no lago de tratamento.** Veja **O que fazer com o lago** mais abaixo.

## Segurança

Antes, quem perdia o papel de dono ou de administrador no meio de um pedido ainda conseguia terminá-lo.
O servidor conferia o papel, largava a conferência e só depois agia. Agora o papel fica preso até a
gravação terminar.

- Quem perdeu o papel no meio de um pedido não consegue mais **iniciar** nem **parar** uma cópia,
  **salvar** a cópia, **Tratar agora**, parar um tratamento, **remover uma ligação** nem abrir o login de
  uma conta de modelo. Esse pedido recebe a mesma página de não encontrado que um estranho recebe, e nada
  é apagado no lago nem pedido ao provedor.
- Quem tira o papel de alguém espera alguns segundos se um pedido dessa pessoa estiver em andamento na
  AWS ou no provedor. A retirada termina quando o pedido termina.
- O link de convite não lê mais a senha guardada de outra pessoa. Ele vê só a conta e o código de quem foi
  convidado. O convite continua definindo a senha e entrando, como antes.
- Toda tabela do banco do Hub passa a ter regra por linha, menos a da própria ferramenta de migração.
- O aviso de segurança do `cross-spawn`, uma peça de apoio do projeto, foi fechado. Era ele que fazia a
  conferência de segurança reprovar todo pull request
  (https://github.com/developmentconexus-ops/conexus/pull/1631).
- A aprovação dos pull requests passou a conferir o cartão que o próprio pull request nomeia, e não
  qualquer cartão aprovado da trilha
  (https://github.com/developmentconexus-ops/conexus/pull/1625).

Não há tela nova nesta etapa. O cartão fica aberto até você usar pelo roteiro dele.

## Acesso por grupos, parte 1

(https://github.com/developmentconexus-ops/conexus/pull/1605 e os de antes dela)

- **Configurações > Grupos** é nova. Todo membro vê os grupos e quem está neles. Dono e administrador
  criam, renomeiam e apagam grupos e põem ou tiram pessoas. Membro e desenvolvedor veem os mesmos botões
  desligados, com a frase de quem pode. **Convidar pessoa** ganhou o campo opcional **Grupos**.
- **Configurações > Acessos** é nova, para o dono e os administradores. Na aba **Por grupo ou pessoa**,
  você escolhe um grupo, a empresa toda ou uma pessoa e dá, para cada ligação, **Nada**, **Lê**, **Lê e
  escreve** ou **Escolher ferramentas**. Para o lago, escolhe as camadas **Copiado**, **Tratado** e
  **Negócio**. A aba **Por sistema e dado** mostra quem alcança cada ligação e cada tabela. O que é novo
  nasce fechado. Dono e administrador usam tudo pelo papel.
- O **Registro de dados** ganhou, só para o dono, a aba **Administração**: quem mudou pessoas, grupos,
  convites, acesso a apps, ligações e publicação, do mais novo para o mais antigo.
- Um app só abre na **Prévia**, na conferência, no envio e na publicação para quem alcança tudo o que há
  no banco dele. Quem não alcança lê **Você não tem acesso a todos os dados que este app usa. Peça ao
  administrador acesso às tabelas que o app lê.**
- O app publicado continua funcionando quando quem o publicou sai ou perde o acesso, e o Registro diz que
  os administradores passam a responder por ele. Por isso saiu o **Passar para…** e o aviso de que quem
  publicou não responde mais pelo app.
- Falta a parte 2 e a parte 3 do acesso. Elas só começam depois do uso desta etapa.

## Login, papéis e convites

- O login, a sessão e a senha passaram para o Better Auth, na versão 1.7.28, usado como a documentação
  dele manda. As rotas de cadastro e as de administração da biblioteca estão fechadas. O endereço do link
  de conexão tem limite de pedidos por origem.
- **Os papéis agora são quatro e fixos:** dono, administrador, desenvolvedor e membro. A página
  **Configurações > Papéis** e o editor de papéis saíram. Quem tinha um papel próprio da empresa, ou
  estava convidado para um, passa a ser **membro**.
- Até o acesso por grupos chegar a todas as telas, só dono e administrador usam ligações de sistemas:
  desenvolvedor e membro recebem a recusa no Assistente e no Construtor, e o catálogo deles vem sem
  sistemas.
- Convites: convidar, reenviar, cancelar e aceitar usam a biblioteca. Um link antigo aparece como
  **fechado**. O limite de convites é por endereço. Se o e-mail do convite falhar, a falha vai para o
  registro técnico e não para a tela.

## Lago e cópias

- A rodada deixou de ficar presa em **rodando**. A tarefa grava o resultado no S3 e o Hub o lê quando vê a
  parada. Um Hub que ficou fora por horas fecha a rodada com as contagens reais
  (https://github.com/developmentconexus-ops/conexus/pull/1551).
- Numa tabela copiada por janela, o mês que a fonte esvaziou inteiro agora sai do lago e do app, e os
  totais param de ficar inflados (https://github.com/developmentconexus-ops/conexus/pull/1561).
- O app declara o que lê do lago. Ao fim de cada rodada, as tabelas declaradas chegam ao banco do app, e a
  hora do dado fica na própria tabela. Se a entrega falhar, a tela de rodadas diz **Parou em `<tabela>`.
  Não deu para entregar uma tabela a um app. O lago está em dia; a próxima rodada tenta de novo.** O
  tratamento segue
  (https://github.com/developmentconexus-ops/conexus/pull/1573 e
  https://github.com/developmentconexus-ops/conexus/pull/1589).
- A escrita num sistema é enviada uma vez, sem reenvio automático e sem travar a próxima escrita depois de
  um fim incerto. O registro de escrita que o Hub guardava antes de enviar saiu.
- Fechamento da etapa **O primeiro modelo vira tabela tratada**: a faixa de abas deixou de ter barra de
  rolagem vertical, a recusa do SQL termina em **Tabela: `<nome>`.** e **Novo tratamento** e **Propor
  mudança** abrem com o foco no primeiro campo
  (https://github.com/developmentconexus-ops/conexus/pull/1513).

## Construtor, modelos e o que saiu

- O Construtor publica o app e o põe no ar num endereço de teste que abre sem login e continua abrindo
  depois que a máquina dorme. O link tem a forma `https://<nome>--<apelido>--teste.conexusapp.tech/`. Os
  links antigos, de `<id>--teste`, deixam de abrir.
- Os modelos dos agentes vêm das contas de modelo do Hub. **O login Google saiu**: as contas Google, seus
  logins em andamento e a escolha da empresa por elas foram apagados. Ficam a chave de API, a assinatura
  do Claude e a do Codex.
- **O harness antigo saiu.** Saíram do Hub as telas de conversa com o Assistente, as automações, a memória
  da empresa, os agentes salvos e a construção de agentes e de apps. As nove tabelas dos agentes antigos
  foram apagadas, com as conversas que elas guardavam. O Construtor novo ainda não tem tela no Hub. Ele
  roda por enquanto só no Estúdio do Mastra, em máquina local.

## Telas

- Depois de apagar um Projeto, a lista deixa de mostrar o apagado até a resposta do servidor voltar, e a
  página que você passou o mouse e abriu em até 30 segundos não volta mais com o Projeto apagado.
- **Sair da empresa** no celular não leva mais a **Não encontramos o que você procurou.**
- O site de documentação ganhou a cara do Hub, com o texto centralizado, a barra lateral e o topo mais
  discretos e os diagramas desenhados. Ligá-lo no ar é um passo à parte, na Cloudflare.

## O que muda para quem mantém

Os pacotes do cliente do Hub, dos agentes e do kit de apps entraram no repositório. A conferência dos
documentos cobre a pasta `knowledge/` e gera o `llms.txt`. A conferência de testes do Python roda em 4
processos. As regras de estudo, revisão e conserto entraram nas skills do método, e a regra L14 diz o
que o ruleset de `main` exige.

## O que a publicação faz no banco

A publicação aplica 16 migrações novas. Quatro apagam dado, e todas estão listadas acima: o papel próprio
das empresas, as contas Google, o registro de escrita dos conectores e as nove tabelas dos agentes
antigos. As outras criam as tabelas de grupos, de acessos e do registro de administração, a regra por
linha e o lugar dos dados publicados de cada app. A infraestrutura da AWS muda: o escritor e o tratador
deixam de mandar o resultado pela fila e passam a gravá-lo no S3. Uma rodada que estiver aberta na hora
da publicação fecha como perdida, e a próxima tenta de novo.

## O que fazer com o lago

O desenho do lago mudou outra vez (o tratamento grava o resultado no S3), e o Conexus ainda não atualiza
um lago já criado (https://github.com/developmentconexus-ops/conexus/issues/1424).

- Um lago criado na v0.24.135 ou na v0.24.136 **segue copiando**. O **Tratar agora** e o tratamento
  depois de uma cópia, porém, terminam com a rodada perdida, porque o acesso do tratamento desse lago não
  grava o resultado.
- Um lago criado na v0.24.137 **segue copiando**, mas a **Central** diz **Este lago é de uma receita
  anterior. Para tratar o dado, apague e crie o lago de novo.** e o tratamento não roda.

Para tratar de novo, recrie o lago:

1. Na **Central**, em **Clientes**, abra a empresa. Em **Lago de dados**, clique **Apagar o lago**, digite
   o nome da empresa e confirme.
2. Quando aparecer **Esta empresa ainda não tem lago.**, clique **Criar o lago** e espere o **Pronto**.
3. Na empresa, em **Integrações**, abra cada ligação que copiava, vá à aba **Tabelas** e clique **Escolher o
   que copiar**. Marque as tabelas, escolha a data em **Desde**, escolha o **Intervalo** e clique **Ligar e
   copiar agora**.

Ao apagar o lago, sai tudo o que foi copiado para ele, sem volta, e saem de cada ligação as tabelas
marcadas, o intervalo, a data e o histórico de rodadas. As ligações ficam, e o dado continua nos sistemas
da empresa. A primeira rodada no lago novo lê tudo outra vez e pode levar horas.

## O que ainda não está provado no ar

Quando esta nota foi escrita, a etapa de segurança estava provada por testes com o banco de teste, e nada
desta versão tinha sido visto no Hub da nuvem. As telas de **Grupos** e **Acessos** foram testadas e você
ainda não as viu no ar. A conferência no Hub vem depois da publicação, pelo roteiro do cartão da etapa, e
só depois dela o cartão sai e a vaga da trilha libera as partes 2 e 3 do acesso.
