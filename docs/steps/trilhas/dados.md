# Trilha Dados

O fundador, em 2026-11-14, ao parecer do conselheiro de produto: "1A. Duas trilhas" e "2A. Catálogo
primeiro, Ontologia por cima". Esta página não é um cartão de etapa (delivery L5). Ela diz o que
a trilha possui, onde ela está e como a outra trilha conversa com ela. O que fazer, a ordem e o
estado de cada passo estão no [quadro do projeto](https://github.com/users/leandrotcawork/projects/1);
o [roteiro](../../roadmap.md) guarda só a direção.

## O que a trilha entrega, e para quem

A trilha Dados entrega para a trilha Agentes e Apps e para a pessoa que liga os sistemas da empresa.
Ela é dona do contrato de acesso e mede o sucesso em sistemas reais que passam na mesma prova.

## Os marcos

Cada marco diz o que a pessoa vê e quando está pronto. A ordem e o estado vivem no quadro.

| Marco | O que a pessoa vê | Pronto quando |
| --- | --- | --- |
| `D1`. O primeiro sistema de catálogo | Liga o HubSpot ou o Gmail pela tela do Conexus, sem colar chave | Numa empresa de teste, a conexão nasce pelo login do nosso kit. O Construtor lê. Sankhya e Mercado Livre seguem funcionando |
| `D2`. O dado copiado, visível a todo agente | Pergunta ao Assistente sobre um dado copiado e ele responde dizendo de quando é | Um registro mudado no sistema aparece no lago da empresa na rodada seguinte. Assistente, Builder e um agente salvo respondem pela mesma ferramenta de catálogo, com a hora da última cópia |
| `D3`. Onze sistemas reais com a mesma prova | Uma lista no Hub de sistemas que funcionam, com a data do teste | Onze sistemas passam no mesmo roteiro (ligar, ler, copiar, reconectar, desligar, e escrever com cartão onde houver) em conta real ou de teste |
| `D4`. A Ontologia sobre o catálogo | Pergunta por um conceito da empresa e o agente lê pelo conceito | `concept_read` devolve linhas do lago ou de uma leitura ao vivo, conforme o conceito diz. O Builder não tem mais a frase "cópia primeiro" no prompt |
| `D5`. Gatilhos | Um acontecimento no sistema inicia uma automação | Depende das suas decisões I e L. Um registro novo inicia o workflow com chave única |
| `D6`. A medição por empresa | Uma página com o uso de cada empresa | Tarefas de cópia, consultas ao lago, chamadas de conector e tokens por empresa, sem preço no repositório |

## O que esta página guarda

O que já está construído, a ordem do que falta e as decisões do fundador. Os conectores novos são do
sócio, e esta página não os planeja. O fundador, 2026-11-30, à decisão `D3` da triagem das regras:
`"D3 A"`. A opção escolhida: "O `dados-spec` vai para o repositório dos estudos (`conexus-estudos`)
como história, e a página da trilha fica só com o que vale hoje: o que já está construído, a ordem
do que falta e as suas decisões, sem a NF-e e sem os conectores do sócio."

## O que já está construído

O primeiro modelo vira tabela tratada, a `T1` do tratamento do lago, fechou em 2026-11-27, na
v0.24.137, e a linha de uso está no [arquivo de
aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/o-primeiro-modelo-vira-tabela-tratada.md). Depois de cada cópia o Conexus
grava as quatro tabelas tratadas do Sankhya e os modelos de Negócio ligados, e a página Dados mostra
as três camadas, de onde cada tabela vem e quem a lê. O cartão está no histórico do `main`, no commit
`9e1f7ca2`, o último que o mudou.

Antes dela, A primeira cópia chega ao lago, a etapa 2 do lago, fechou em 2026-11-26, com as provas na v0.24.133 e a
v0.24.134 no ar, e a linha de fechamento está no [arquivo de aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/a-primeira-copia-chega-ao-lago.md). A
pessoa liga um sistema numa janela só, escolhe as tabelas e quando copiar, a cópia chega ao lago da
empresa, e a página Dados a mostra. O cartão está no histórico do `main`, no commit `50aae548`, o
último que o mudou. A trilha está sem cartão em `docs/steps/` até o cartão seguinte entrar: pela
ordem de 2026-11-26 (abaixo), o de A passada inteira agendada.

As etapas anteriores fecharam: o lago da empresa nasce e some, a etapa 1 do lago, em 2026-11-23, na
v0.24.110 ([aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/o-lago-da-empresa-nasce-e-some.md)); a pergunta respondida
com a origem, em 2026-11-16 ([aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/a-pergunta-respondida-com-a-origem.md));
cada papel lê só o seu, com a porta única, em 2026-11-17
([aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/cada-papel-le-so-o-seu.md)); e o Registro e conformidade, em
2026-11-22 ([aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/registro-e-conformidade.md)).

As concessões por instância entram quando o primeiro cartão precisar de instância. A conexão MCP
tem cartão próprio quando a primeira ferramenta de IA entrar.

A Ontologia volta como a etapa do Negócio, com estudo e cartão próprios; o PR 1030, fechado sem
mesclar em 2026-11-16 com o ramo guardado, é a fonte dela, e o cartão antigo da Ontologia,
aposentado em 2026-11-15 ("Aposentar"), está no histórico do `main`, no commit `8ced9430`.

## O lago: o dado copiado muda de casa

Em 2026-11-19 o fundador decidiu que o dado copiado mora num lago na AWS e, em 2026-11-20, um por
empresa ([0070](../../decisions/0070-copied-company-data-lives-in-a-lake-on-aws.md)). Em 2026-11-20, sobre
o foco: "a gente já está colocando muita coisa em paralelo, sem ter a base consolidada e sem nem
estar começando a implementação". Em 2026-11-21, sobre o desenho: "o Connexus não é só o Sankhya é
um conector de exemplo". A arquitetura foi validada por provas antes de qualquer cartão; cada
registro, do 0070 ao 0080, traz o critério, o resultado medido e o que a prova não cobriu.

As etapas, em ordem (2026-11-21: "G1 b e lembrar que mercado livre tem na Nekt como referencia e ja
usamos"). Cada etapa tem o nome de uma capacidade que vale para toda classe de conector; o sistema
que a prova fica ao lado. Uma capacidade nova nasce desenhada com duas classes. Cada etapa tem estudo e cartão próprios e fecha quando o fundador a usa. A etapa O conector no padrão
novo é a exceção: ela é uma seção do cartão da etapa 2, porque fica entre duas partes dele. O fundador, 2026-11-23, ao estudo do ao vivo
(`conexus-ao-vivo-estudo`): "Aprovado suas recomendacoes conector". A recomendação aprovada:

- **A (a).** As pastas do Sankhya e do Mercado Livre são refeitas do zero, e também cada peça do Hub
  que diverge do decidido. As peças do Hub que já são o decidido ficam (o executor, o login por
  autorização, as leituras como ferramentas e a escrita com o cartão). A Fábrica é provada no TOTVS.
- **B (a).** Na etapa nova, gravar no Caderno pede o sim de quem gerencia a ligação. O Caderno sai na
  etapa do Negócio ([0064](../../decisions/0064-company-ontology-in-hub-tables-by-approved-proposals.md)).
- **C (a).** A etapa própria fica entre a parte 0 e a parte 1 da etapa 2, com um pull request por
  conector, sem o Assistente perder as leituras ao vivo.
- **Uma tabela por ligação** no lago (`conexus-n5-duas-ligacoes`).

A janela Ligar, com o fluxo da Nekt, e o link de 30 minutos entram na etapa 2. O
fundador, 2026-11-23: "Sim, é esse" e "Já no Lago 2". A descrição do sistema fica
para a etapa que a pedir.

A ordem mudou em 2026-11-25. No quadro do estudo do tratamento do lago, o fundador respondeu "Q8: a:
Lago 2, `T1`, `T2`, `T3`, etapas de entrada (3a, XML, 5, 6, 7), `T4`, Negócio, Brain, Lago 3, Lago 4" e
"Q9: a: duas portas para o mesmo tratamento: Explorer com Salvar como tratamento (T3a) e o agente
(T3b)" ([aprovação](https://github.com/developmentconexus-ops/conexus/blob/643e6a5d505e26689c2f80193b15f9395d829804/docs/approvals/o-primeiro-modelo-vira-tabela-tratada.md)). O passo XML dessa
lista saiu com a NF-e (`"D3 A"`). Lago 2, 3 e 4 são as etapas 2, 3 e 4 da tabela. Em 2026-11-26, sobre a ordem, o fundador respondeu "A": a `T1` primeiro,
depois A passada inteira agendada, com o cartão no pull request
https://github.com/developmentconexus-ops/conexus/pull/1463. A ordem de hoje está no quadro; a tabela
guarda a pergunta e a prova de cada etapa.

As etapas 1 e 2, O conector no padrão novo e a `T1` fecharam. Das que faltam, estas já têm pergunta
e prova:

| Etapa | A pergunta que o fundador responde na tela | Prova com |
| --- | --- | --- |
| 3a. O arquivo chega ao lago, ligado à sua linha | Pergunto ao Assistente por uma linha e abro o arquivo ligado a ela, e quem não lê a tabela não abre o arquivo? | Uma leitura de API que baixa o arquivo (um documento ou anexo do Mercado Livre, se a prova PM1 confirmar; senão, o dublê do HubSpot) e uma coluna binária grande de banco (um anexo do Sankhya, se a sonda PS1 achar) |
| 5. A segunda classe pelo mesmo caminho | Uma lista de um sistema de outro tipo entra pelo mesmo caminho, sem código novo no adaptador? | O Mercado Livre, a lista de vendas. O estudo usa o conector dele numa plataforma de referência e o que já rodamos |
| 6. Escolher o que copiar | Eu acho no dicionário uma tabela que o kit não declara e escolho os campos de cada tabela, e nada vem marcado? A escolha das tabelas do kit, na janela, entra na etapa 2 | O Sankhya pelo dicionário, o Mercado Livre pela lista declarada |
| 7. A tabela grande e sem coluna de alteração | A primeira carga termina numa tarde, e o que sumiu da fonte some do lago? As fiscais e as contábeis já entram na etapa 2 | As fiscais e contábeis do Sankhya; as listas do Mercado Livre sem filtro de alteração |
| 3. O agente responde pelo lago | Pergunto ao Assistente e ele responde do lago, diz de quando é, e recusa o que o meu papel não lê? É o `D2` | Qualquer tabela copiada |
| 4. O app lê o que foi publicado | Um app publicado mostra o dado do lago sem nunca ver uma tabela pela metade? | Qualquer tabela copiada |

Antes de qualquer outra empresa entra a etapa da conta oficial da AWS, que está no
quadro do projeto: até lá o lago roda na conta de laboratório, que é provisória
([0072](../../decisions/0072-the-lab-aws-account-is-provisional.md)), só com dado gerado e com o da
empresa do fundador.

A etapa 1 deixa às seguintes o que o estudo dela achou e o cartão não construiu:

- **Para o cartão da etapa 3.** A recusa por `DESCRIBE` e a recusa por `SELECT` têm de virar o mesmo
  "não encontrado" (security S10), como a https://github.com/developmentconexus-ops/conexus/issues/1226
  pede para o nome e as colunas.
- **Para uma etapa seguinte do lago.** A linha em `ready` não relê a AWS: uma pilha mudada ou
  apagada por fora só aparece quando alguém apaga o lago. A etapa 2 não decidiu quando reler: antes
  de agir na pilha, como o exemplo serverless da AWS, ou por um relógio, como o Crossplane. Uma pilha
  sem linha, que só nasce de um banco do Hub restaurado de cópia, acha-se pelas etiquetas
  `conexus-empresa` e `conexus-modelo`; nenhuma etapa constrói esse inventário (0073).

A etapa 2 deixa às seguintes:

- **A NF-e lida inteira a cada rodada.** As decisões do fundador de 2026-11-26 (as notas novas pelo
  número em cada rodada, o resto numa passada inteira agendada, opção por ligação, e a nota
  cancelada saindo nela) e o que falta decidir estão na
  [issue 1460](https://github.com/developmentconexus-ops/conexus/issues/1460).
- **Para a etapa 5.** A tarefa só provou a renovação da credencial no Sankhya: o dublê do HubSpot
  invalida a chave anterior a cada renovação, e a bateria não a renova.
- **Para medir depois.** A imagem em ARM (T.6 do cartão).

Depois da etapa 7 vem a porta de fora, para sistemas e agentes de fora lerem o lago pelo Hub
(2026-11-21: "P3 sim"), com estudo e cartão próprios. Ela é desenhada quando chegar; chave de API,
por ora, não entra.

O aviso de cópia parada, que saiu do Registro e conformidade (2026-11-21, "R1 a R2 a"), tem cartão
próprio, logo depois do da etapa 2, pelo tamanho dela. A unidade é a parada, e não a rodada, com um
aviso quando a cópia para e um lembrete por dia enquanto ela continuar parada; o botão Seguir só entra
se alguém pedir. O fundador, 2026-11-23, na entrevista do Lago 2: "Por ligação, na janela". Os
e-mails do aviso são da ligação, no passo Quando copiar da janela, já com quem liga, e mudam depois na
página da ligação. Isso substitui a lista de e-mails da empresa em Configurações (a I (a) de
2026-11-21 e de 2026-11-23). As tabelas `copy_follower` e `copy_notice` saem na parte 0 da etapa 2;
`alert_recipient` fica sem uso até o cartão do aviso.

O lago é a única fonte do dado copiado, e nenhuma tabela mora em dois lugares. A parte 0 da etapa 2
tirou o motor de cópias antigo. O fundador, 2026-11-23: "nao e pra ter essa opcao [...] nossa fonte e o lago"; "o que a gente tem atualmente... do Legacy, de Sunk, Mercado
Livre, tem que ser desfeito para entrar o novo jeito"; e, ao estudo do conector no estilo novo, "sim"
para tirar na parte 0 também o que lê o banco da empresa. Até a etapa 4, os apps ficam sem a tabela
copiada.

No lago, o nome de uma tabela é de negócio, em português, declarado no kit: `sankhya_notas`, com o
rótulo "Notas e pedidos" e a `TGFCAB` ao lado, como origem. Uma tabela que o kit não declara fica com
o código. Duas ligações do mesmo sistema dão duas tabelas. O fundador respondeu em 2026-11-23, ao
estudo `conexus-conector-estilo-novo-estudo`, com "okay" às duas primeiras letras e "sim" às duas
seguintes. No mesmo dia, na entrevista do Lago 2, ele aprovou ("Aprovo") que o nome do kit é
sugestão, e não regra: a janela sugere o nome do kit com um prefixo para todas, a pessoa troca ao
ligar, e o nome fica fixo depois de criado, como na Nekt. Cada tabela guarda no catálogo a origem e o
rótulo do kit, para os agentes acharem a tabela pela origem; a parte gerada da skill usa os nomes
reais; a segunda ligação do mesmo sistema vem sugerida com o nome dela, e um nome repetido é
recusado.

Em 2026-11-20 o fundador pôs o tratamento e a qualidade dos dados, a camada Negócio no lago e o
agente de dados depois do lago implementado. A ordem de 2026-11-25 (acima) traz os três para antes das
etapas 3 e 4. Ficam para depois do lago implementado, por decisões anteriores: o
BigQuery e o dado na nuvem do cliente, os gatilhos (`D5`), a medição por empresa (`D6`, que espera
a conta oficial) e os bancos de dados por tap pronto. Os taps prontos da loja do Meltano ficam fora
até um sistema pedir, e são ponto de partida do estudo de cada conector (2026-11-21: "G2 a"). Os
documentos do Drive, do SharePoint e do Gmail não viram tabela: a planilha vai para o lago; o
documento guarda o original no depósito de arquivos do lago da empresa, com a sua linha numa tabela
do lago (a etapa 3a), e o texto vai para o Knowledge, na etapa das fontes de conhecimento do Brain (2026-11-21: "g3 a").

O lago guarda também arquivos. O fundador, 2026-11-23: "Pra mim e totalmente errado lakehouse nao e
so dados [...] ter o XML e crucial ( nao so ele)". Da regra de 2026-11-19 ("Anexos, índices, logs e
cópias de backup datadas ficam fora") sai a parte dos anexos: anexos e colunas de arquivo entram no
lago; índices, logs e cópias de backup datadas continuam fora (`conexus-arquivos-no-lago`). O XML da
NF-e entra na etapa 2 ("Já no Lago 2, como a Nekt") como uma coluna de texto da tabela dos dados da
NF-e (`sankhya_notas_nfe`, a `TGFNFE`), e não numa tabela própria (2026-11-23, à recomendação do
firstmate: "E, não, beleza"). A tabela fica sem histórico (2026-11-24: "vamos deixar sem o
histórico, porque eu acho que o jeito que você está querendo montar o histórico não é como as
referências fazem"). Vale para todo conector
uma regra só, pelo tipo que a descoberta lê: texto longo (`CLOB`, `NCLOB`, `LONG`) vira texto, e
binário (`BLOB`, `RAW`, `LONG RAW`) vira o tipo binário do Iceberg; ninguém marca arquivo à mão, e o
kit pode declarar o significado de uma coluna só como metadado.

O lakehouse guarda tabelas e arquivos, como fundação (`conexus-lakehouse-arquivos`). O fundador,
2026-11-23: "Pra mim e totalmente errado lakehouse nao e so dados [...] a Next, por exemplo, dava a
possibilidade da gente já linkar os anexos. Google Drive é a mesma coisa com itens"; e, às duas
perguntas do estudo, "F1. A F2. A":

- **F1 (a).** Os arquivos entram numa etapa própria, a 3a, "O arquivo chega ao lago, ligado à sua
  linha", logo depois da 3. A etapa 2 segue no seu escopo e não fecha
  nenhuma porta para os arquivos. O desenho está no registro
  [0082](../../decisions/0082-the-lake-holds-tables-and-files.md), que emenda a 0070, a 0071, a 0073,
  a 0078 e a 0080: os arquivos moram num depósito `S3` de uso geral da empresa, na mesma pilha, cada um com a sua linha numa tabela do lago; o kit
  declara a linha de origem e a leitura que baixa os bytes; o nosso target grava o arquivo antes da
  linha; e quem lê a tabela abre os arquivos dela, sempre pelo Hub. A regra pelo tipo fica, e o
  binário acima de um teto vai ao depósito pela regra de tamanho, na 3a. O contrato ganhar "abrir o
  arquivo de uma linha" (0079, pela issue `contrato`) e o ajuste da frase da 0065 sobre dado de
  conector entram com o cartão da 3a.
- **F2 (a).** A AWS da empresa ganha os poderes de `S3` só no depósito de arquivos de cada empresa: o
  papel que escreve grava e lista, o papel leitor lê, o Hub lista e apaga nos depósitos `conexus-*`, e
  o papel de serviço do CloudFormation e o teto criam e apagam esse depósito. Eles entram na etapa
  3a, pelo mesmo passo a passo da conta.

As decisões do fundador que chegam com a etapa delas, e não antes:

| A decisão | Chega em |
| --- | --- |
| Por onde a tarefa pede ao Hub a credencial exclusiva ([0077](../../decisions/0077-how-a-credential-reaches-the-copy-task.md)) | O estudo da etapa 5 |
| A fila justa de consultas no Hub, peça nossa sem referência (delivery L28) | Quando a segunda empresa entrar |
| Com a permissão de quem o agente lê quando roda sozinho | O marco `D5` |
| A coluna por leitor e a linha por pessoa no lago | A etapa que pedir, com prova ou estudo antes |

## As palavras do fundador sobre o Lago 2, em 2026-11-23

Ao cartão refeito no commit `6c159a4d`: "isso você tá se baseado em decisões antigas, em estrutura
antiga e me trazendo para eu decidir baseado nisso. O que a gente tinha combinado é que a gente tá
reformulando tudo para seguir conforme a gente fez todo o estudo da Next [...] a gente utilizou de
Databricks". E: "Se você tiver dúvidas, me entreviste pra gente alinhar perfeitamente o que deve ser
implementado". Regra daqui em diante: antes de um cartão de etapa grande, o firstmate monta o mapa do
desenho e entrevista o fundador; o cartão só é escrito depois do alinhamento.

As respostas da entrevista, que o cartão da etapa 2 segue:

- o fluxo de ligar numa janela só, como a Nekt: "Sim, é esse";
- a máquina: "2 vCPU na primeira carga", e 1 vCPU e 2 GB nas rodadas seguintes;
- o Sankhya: "So as que o kit declara, mas nao quero que declara somente a TGFCAB nao se ja estamos
  fazendo o conector do sankhya vamos fazer ele completo" e "Sim, núcleo+fiscal+contábil";
- o intervalo: "24 h, como a Nekt";
- o nome da tabela: "Aprovo" (acima);
- o link de 30 minutos: "Já no Lago 2";
- o aviso de cópia parada: "Por ligação, na janela" (acima);
- o desenho, na página https://claude.ai/artifact/NPjMLzXJeMDM62E1ATqGkA: "Não, eu confirmo o
  desenho";
- o relógio das cópias: "(a) Hub, só o 'quando'" (o disparo e o **Rodar agora** pela mesma chamada,
  a poda do rastro do Mastra, o intervalo contado da hora de ligar, uma partida por vez), sem
  framework agora;
- a primeira carga: "Na hora, com prova antes" (uma sonda num dia útil de guarda);
- o usuário de integração do Sankhya: "Seguir como está";
- os arquivos no lakehouse: "F1. A F2. A" (acima).

## O que a trilha possui

- `packages/connectors/`, o nosso kit de conectores.
- `apps/extraction/`, a cópia: o projeto Python do Meltano, o tap gerado do kit e o target do lago
  ([0074](../../decisions/0074-python-for-extraction-in-apps-extraction.md)).
- `infra/aws/`, a plataforma em CDK e o modelo da pilha de cada empresa
  ([0073](../../decisions/0073-platform-by-cdk-one-stack-per-company.md)).
- `apps/server/src/hub/connectors/`, `apps/server/src/hub/copies/`, `apps/server/src/hub/ontology/`, `apps/server/src/hub/data/`, `apps/server/src/hub/lake/` e `apps/server/src/hub/treatment/`, o lago de cada empresa e o tratamento dele.
- `apps/server/src/harness/copy-clock/`.
- As telas de Integrações, Dados (que toma o lugar de Cópias, resposta E1a) e Conhecimento.
- O contrato de acesso, com o teste de conformidade dele.

A Plataforma (identidade, Projetos, publicação, `apps/server/src/platform/` e
`apps/edge/`) não é trilha. É manutenção: um defeito ali entra na frente da fila da trilha que o
achou (delivery L4). Toda pasta que nenhuma página de trilha nomeia é da Plataforma.

## A interface: o contrato de acesso

O Assistente, o Builder, os agentes da empresa e os apps publicados chegam ao dado da empresa por um
contrato só, com três verbos, em `packages/hub-api/`, com o teste de conformidade.

| Verbo | O que responde | De onde vem |
| --- | --- | --- |
| **Descrever** | Quais sistemas estão ligados, quais tabelas e ações existem, o que cada coluna significa, quando cada cópia rodou e se foi parcial | Um catálogo que a plataforma monta sozinha de cada cópia. A Ontologia acrescenta o significado aprovado por cima |
| **Ler** | Linhas | Da cópia quando há cópia, no lago a partir da etapa 3 do lago, com o dialeto vindo do catálogo; até lá, do sistema ao vivo. Do sistema ao vivo também quando não há cópia. Quem decide é o contrato, pelo catálogo, nunca uma frase de prompt |
| **Agir** | O resultado de uma escrita ou de uma ação ao vivo | Sempre pelo funil de escrita; a aprovação é da ferramenta do agente |

Quem lê o quê no lago o Hub decide e a AWS impõe, por etiqueta de quem lê
([0078](../../decisions/0078-how-the-lake-knows-who-reads.md)). A partir da etapa 4 do lago, o app
publicado lê do banco da empresa, que recebe do lago só o que um app declara
([0079](../../decisions/0079-the-agent-reads-the-lake-neon-serves-apps.md)).

Ler não espera a Ontologia. A Ontologia continua a única fonte de significado (decisão
[0064](../../decisions/0064-company-ontology-in-hub-tables-by-approved-proposals.md)), e um sistema
ligado hoje já serve pelo catálogo.

Uma regra do `dependency-cruiser` proíbe a trilha Agentes e Apps de importar de dados qualquer coisa
que não seja o contrato.

## O escopo da camada de dados

O fundador aprovou o escopo em 2026-11-14 ("Aprovado", E1a a E5a) e respondeu a três perguntas: P1
("P1 OKAY"), P2 ("P2 Okay") e P3, a fonte única de conectores, o kit (decisão
[0069](../../decisions/0069-connectors-one-source-the-kit.md)). A entrada conversada entra pelo
cartão em rascunho do PR 982 (E2a). A consulta fica visível a quem lê a tabela, recolhida (E3a). O
Registro de dados é só do dono e do administrador, sem prazo por ora (E4a; 2026-11-21, `"D1 a D2 a"`).
A spec escrita sobre esse escopo, quando a cópia morava no banco da empresa, é história e está no
repositório privado `conexus-estudos`, em `historico/dados-spec/`.

## Como a outra trilha pede uma mudança no contrato

1. A trilha Agentes e Apps abre uma issue com o rótulo `contrato`. A issue diz o que a pessoa veria,
   qual verbo muda e traz um exemplo.
2. A trilha Dados responde com um pull request pequeno que muda só o contrato e o teste de
   conformidade.
3. O consumidor entra depois, em outro pull request da trilha Agentes e Apps.

## O kit de conectores

O nosso kit de conectores é a única definição de cada sistema e pode ser uma camada sobre código
aberto, hoje o Singer (decisão
[0069](../../decisions/0069-connectors-one-source-the-kit.md), emendada pela
[0071](../../decisions/0071-connectors-kit-live-copies-singer.md)): o kit serve o ao vivo, a
escrita, o login e a renovação, e a cópia de todo sistema de API roda como um tap Singer gerado do
kit por um adaptador só, que lê a declaração de cópia de cada tabela
([0080](../../decisions/0080-copy-declared-per-table-raw-appends.md)). A Fábrica de conectores gera
declarações do kit, escritas pela IA a partir da documentação do sistema e conferidas com uma
leitura de teste.

Em espera: 19.2 Central de Ajuda.

## O Brain e a Ontologia, depois de `D4`

A ordem de 2026-11-12 (`"A1 B1 C1"`, `"E1"`, `"F1"`, "D Aprovado", `"H1"`, `"I1"`, "1. A"; decisões
[0064](../../decisions/0064-company-ontology-in-hub-tables-by-approved-proposals.md),
[0065](../../decisions/0065-brain-on-mastra-knowledge-behind-our-isolation.md) e
[0067](../../decisions/0067-ontology-metamodel-palantir-core-roles-and-named-links.md)). A Ontologia
da empresa, o item 1, volta como a etapa do Negócio, com cartão próprio, e passa a ler do catálogo em `D4`. Os itens 5 a 7 são
consumidos pela trilha Agentes e Apps.

1. **A Ontologia da empresa**: os conceitos de cada demanda, provados e aprovados na página Conhecimento.
   As anotações do Caderno viram propostas a provar de novo, e o Caderno sai (2026-11-23, B do
   conector).
2. **O fluxo da empresa**: os estados e as passagens, lidos dos documentos ou do histórico; entre dois sistemas, sem ligação.
3. **A saúde da Ontologia**: a prova refeita todo dia e o aviso no Início.
4. **Ligações e duas fontes**; sobe antes da saúde se o próximo cliente tiver dois sistemas no fluxo principal.
5. **O Brain do Builder e dos Projetos**, com o Mapa da página Conhecimento ("2 Okay").
6. **A entrada conversada**, o onboarding que aprende o começo: "quando tiver definido a ontologia, o brand".
7. **Os agentes da empresa nos dois**, com a Capacidade 6.
8. **Fontes de conhecimento**: arquivos, depois pastas por conector. O original de cada documento
   fica no depósito de arquivos do lago, com a sua linha numa tabela do lago (a etapa 3a), e o texto
   vai para o Knowledge, lido dali.
   Antes do cartão: fechar a 0057, decidir a retenção do que a fonte apagou, escolher quem converte
   PDF e DOCX em texto e ajustar a frase da 0065 sobre dado de conector.
9. **A revisão semanal**, que só propõe.
10. **A busca por significado**, quando a medida pedir.
