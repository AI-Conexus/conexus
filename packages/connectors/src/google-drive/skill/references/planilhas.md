# Planilhas

Uma planilha tem abas. Só as abas com células contam: uma aba de gráfico não tem linhas.

A primeira linha da aba é o cabeçalho e dá o nome das colunas, até a primeira célula vazia. As colunas
depois dessa célula vazia ficam de fora. O nome vira minúsculo, sem acento; nomes repetidos ganham a
letra da coluna (`nome_a1`, `nome_b1`). A coluna `linha` é o número da linha na planilha.

Cada valor chega como texto, igual para toda empresa: número `12.5` (sem moeda nem separador de
milhar), porcentagem `0.125` para 12,5%, data `2026-12-10`, data e hora `2026-12-10T14:30:00`, hora
`14:30:00`, `true` ou `false`. Uma duração de um dia ou mais chega como número de dias
(`1.2604166666666667` são 30 horas e 15 minutos), então uma coluna de duração pode misturar as duas
formas. Uma célula com erro chega como a planilha mostra (`#REF!`). Uma célula
vazia chega nula, e uma linha sem nenhum valor não vem.

A leitura das linhas vem em páginas: enquanto `temMais` for verdadeiro, peça a seguinte com o
`cursor` que veio em `seguinte`. O Google limita quantas leituras cada pessoa faz por minuto; quando
ele recusa por isso, espere antes de repetir.
