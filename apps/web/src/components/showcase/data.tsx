import { CompanyNickname, LakeFolder, LakeTableName } from '@conexus/contracts'
import { LayersIcon } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, XAxis, YAxis } from 'recharts'
import { AccessLink } from '../access-link.tsx'
import { Block, BlockSentence, Stamp } from '../block.tsx'
import { ColumnsTable } from '../columns-table.tsx'
import { CostGauge } from '../cost-gauge.tsx'
import { CutText } from '../cut-text.tsx'
import { DataGrid, GridFoot } from '../data-grid.tsx'
import { EmptyPair } from '../empty-pair.tsx'
import { Fact } from '../fact.tsx'
import { folderLinks } from '../folder-links.tsx'
import { LayerFlow, LayerStage } from '../layer-flow.tsx'
import { LayerGlyph, LayerRing } from '../layer-glyph.tsx'
import { List, Row, SectionTitle } from '../list.tsx'
import { ObjectPath } from '../object-page.tsx'
import { ProgressCells } from '../progress-cells.tsx'
import { PanelFact, PanelFactButton, SidePanel } from '../side-panel.tsx'
import { SqlName } from '../sql-name.tsx'
import { StatusDot } from '../status-dot.tsx'
import { Avatar, AvatarFallback } from '../ui/avatar.tsx'
import { Badge } from '../ui/badge.tsx'
import { Button } from '../ui/button.tsx'
import { Card, CardContent, CardFooter } from '../ui/card.tsx'
import { ChartContainer, ChartTooltip } from '../ui/chart.tsx'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '../ui/code-block.tsx'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx'

import { entry, HOVER } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

const SALES = [
  { name: 'Maria', total: 12 },
  { name: 'João', total: 7 },
]

const COMPANY = CompanyNickname.parse('empresa')

/** Closed until asked: its button opens and closes the docked column; on a phone it is a sheet with Fechar. */
function SidePanelSample() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        Detalhes
      </Button>
      <SidePanel
        open={open}
        title="Detalhes da tabela"
        heading="Detalhes"
        onClose={() => setOpen(false)}
      >
        <dl className="flex flex-col">
          <PanelFact label="Linhas">128.402</PanelFact>
          <PanelFact label="Última execução">
            <PanelFactButton onClick={() => setOpen(false)}>há 2 h</PanelFactButton>
          </PanelFact>
        </dl>
      </SidePanel>
    </>
  )
}

function LayerStageSample(props: {
  variant?: 'overview' | 'catalog'
  state: string
  tone: 'success' | 'danger'
  write: string
}) {
  return (
    <LayerFlow labelledBy="showcase-layers" apps={false}>
      <LayerStage
        variant={props.variant ?? 'overview'}
        title="Prata"
        icon={<LayersIcon aria-hidden="true" className="size-4 text-text-2" />}
        count="12 tabelas"
        state={props.state}
        tone={props.tone}
        write={props.write}
        description="Limpo e junto. Cada tabela é a saída de um tratamento."
        schema="silver"
        search={{ layer: 'silver' }}
        company={COMPANY}
      />
    </LayerFlow>
  )
}

export const DATA: readonly ShowcaseEntry[] = [
  entry(
    'layer-flow.tsx',
    'Dados',
    'Uma camada do lake na Visão geral e na raiz do Catálogo: o nome, quantas tabelas, o estado, a hora da última escrita e o esquema; abre a camada no Catálogo.',
    () => (
      <LayerStageSample state="Todas em dia" tone="success" write="Escrita às 09:10, há 4 min" />
    ),
    [
      [
        'variant.CATALOG',
        () => (
          <LayerStageSample
            variant="catalog"
            state="Todas em dia"
            tone="success"
            write="Escrita às 09:10, há 4 min"
          />
        ),
      ],
      [
        'error',
        () => (
          <LayerStageSample
            state="2 caíram às 08:40"
            tone="danger"
            write="Escrita às 07:10, há 2 h"
          />
        ),
      ],
    ],
  ),
  entry(
    'layer-glyph.tsx',
    'Dados',
    'O círculo de uma camada antes do seu nome: vazio no Bronze, pela metade na Prata, cheio no Ouro.',
    () => (
      <span className="flex gap-md">
        <LayerGlyph layer="bronze" />
        <LayerGlyph layer="silver" />
        <LayerGlyph layer="gold" />
      </span>
    ),
    [
      [
        'LayerRing.ALONE',
        () => (
          <span className="flex gap-md">
            <LayerRing layer="bronze" />
            <LayerRing layer="silver" />
            <LayerRing layer="gold" />
          </span>
        ),
      ],
    ],
  ),
  entry(
    'sql-name.tsx',
    'Dados',
    'O nome inteiro de uma tabela no SQL, com o botão que o copia.',
    () => <SqlName name="silver.vendas__norte__metas" />,
  ),
  entry(
    'cut-text.tsx',
    'Dados',
    'Uma frase numa linha só; cortada, aperte para ler inteira.',
    () => (
      <CutText text="Notas e pedidos, limpos: uma linha por nota, com os tipos de negócio, o parceiro, o vendedor e a data em que a nota foi alterada pela última vez." />
    ),
  ),
  entry(
    'folder-links.tsx',
    'Dados',
    'O caminho de uma tabela pelas pastas da camada, cada pasta um link para a sua lista.',
    () => (
      <ObjectPath
        links={folderLinks({
          layer: 'silver',
          folder: LakeFolder.parse('vendas__norte'),
        })}
        here="Metas"
      />
    ),
  ),
  entry(
    'access-link.tsx',
    'Dados',
    'Acessos numa página de Dados: abre Configurações no lugar da camada, da pasta ou da tabela.',
    () => <AccessLink may layer="silver" table={LakeTableName.parse('vendas__metas')} />,
    [['disabled', () => <AccessLink may={false} layer="silver" />]],
  ),
  entry('avatar.tsx', 'Dados', 'Quem é a pessoa, em duas letras.', () => (
    <Avatar>
      <AvatarFallback>MA</AvatarFallback>
    </Avatar>
  )),
  entry(
    'badge.tsx',
    'Dados',
    'O estado de algo: uma palavra com o ponto da sua cor.',
    () => <Badge tone="success">Publicado</Badge>,
    [
      ['default', () => <Badge>Rascunho</Badge>],
      ['error', () => <Badge tone="danger">Falhou</Badge>],
      ['loading', () => <Badge tone="warning">Publicando</Badge>],
    ],
  ),
  entry('card.tsx', 'Dados', 'Um bloco que se lê sozinho, com a ação no pé.', () => (
    <Card>
      <CardContent>Encomendas da semana: 12.</CardContent>
      <CardFooter>
        <Button>Abrir</Button>
      </CardFooter>
    </Card>
  )),
  entry('chart.tsx', 'Dados', 'Comparar um número entre poucos nomes, em barras.', () => (
    <ChartContainer config={{ total: { color: 'var(--color-accent-text)' } }} className="h-40">
      <BarChart data={SALES} layout="vertical">
        <XAxis type="number" />
        <YAxis type="category" dataKey="name" />
        <ChartTooltip />
        <Bar dataKey="total" fill="var(--color-total)" isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )),
  entry(
    'table.tsx',
    'Dados',
    'Linhas com as mesmas colunas, que a pessoa compara.',
    () => (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Cliente</TableHead>
            <TableHead>Pedido</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow {...HOVER}>
            <TableCell>Maria</TableCell>
            <TableCell>Bolo de cenoura</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    ),
    [
      [
        'TableRow.SELECTED',
        () => (
          <Table>
            <TableBody>
              <TableRow>
                <TableCell>Maria</TableCell>
                <TableCell>Bolo de cenoura</TableCell>
              </TableRow>
              <TableRow data-state="selected" aria-current="true">
                <TableCell>João</TableCell>
                <TableCell>Torta de limão</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        ),
      ],
    ],
  ),
  entry(
    'columns-table.tsx',
    'Dados',
    'As colunas de uma tabela: o nome, o tipo e o que guarda.',
    () => (
      <ColumnsTable
        label="Colunas"
        heads={['Coluna', 'Tipo', 'Descrição']}
        columns={[
          { name: 'nunota', type: 'número', description: 'Chave da nota' },
          { name: 'dtneg', type: 'data', description: null },
        ]}
      />
    ),
  ),
  entry('fact.tsx', 'Dados', 'Um fato com o seu rótulo, numa lista de fatos.', () => (
    <dl className="flex flex-col">
      <Fact label="Linhas">128.402</Fact>
      <Fact label="Última execução">às 14:05</Fact>
    </dl>
  )),
  entry('list.tsx', 'Dados', 'O título de seção e a lista de linhas simples.', () => (
    <>
      <SectionTitle>Recentes</SectionTitle>
      <List>
        <Row>Maria</Row>
        <Row>João</Row>
      </List>
    </>
  )),
  entry('block.tsx', 'Dados', 'Um bloco de Configurações com título e linhas.', () => (
    <Block title="Equipe" action={<Stamp tone="success">Ativa</Stamp>}>
      <BlockSentence>Ninguém foi convidado ainda.</BlockSentence>
    </Block>
  )),
  entry('code-block.tsx', 'Dados', 'Um trecho de código com o nome do arquivo.', () => (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>pedido.ts</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent>
        <CodeBlockLine>const total = 12</CodeBlockLine>
      </CodeBlockContent>
    </CodeBlock>
  )),
  entry('collapsible.tsx', 'Dados', 'Esconder o detalhe até a pessoa pedir.', () => (
    <Collapsible>
      <CollapsibleTrigger>Detalhes</CollapsibleTrigger>
      <CollapsibleContent>Aberto</CollapsibleContent>
    </Collapsible>
  )),
  entry(
    'data-grid.tsx',
    'Dados',
    'As linhas de uma tabela, com o cabeçalho e o número da linha à vista.',
    () => (
      <>
        <DataGrid
          label="Linhas"
          columns={[
            { name: 'nunota', type: 'número' },
            { name: 'dtneg', type: 'data' },
          ]}
          rows={[
            ['1001', '2026-11-02'],
            ['1002', null],
          ]}
          onSelect={() => undefined}
        />
        <GridFoot total={2} shown={2} freshness="Em dia" more={null} />
      </>
    ),
  ),
  entry(
    'side-panel.tsx',
    'Dados',
    'Os detalhes ao lado de uma página, uma folha no celular.',
    () => <SidePanelSample />,
  ),
  entry(
    'status-dot.tsx',
    'Dados',
    'A cor de uma linha, sempre ao lado das palavras que dizem o mesmo; a que roda solta um anel.',
    () => <StatusDot tone="good" />,
    [['loading', () => <StatusDot tone="running" />]],
  ),
  entry(
    'empty-pair.tsx',
    'Dados',
    'Onde duas coisas ainda vão ser comparadas: duas folhas vazias e a frase.',
    () => <EmptyPair sentence="Nenhuma comparação ainda." />,
  ),
  entry(
    'cost-gauge.tsx',
    'Dados',
    'O que foi gasto do máximo que pode ser gasto, em meio círculo.',
    () => <CostGauge share={0.3} spent="US$ 4,50" limit="máximo US$ 15" label="Custo" />,
  ),
  entry(
    'progress-cells.tsx',
    'Dados',
    'Uma casa por item de um trabalho longo, oito por linha: esperando, rodando ou pronta.',
    () => (
      <ProgressCells
        label="Itens"
        cells={[
          { key: '1', label: 'Item 1: certo', state: 'right' },
          { key: '2', label: 'Item 2: errado', state: 'wrong' },
          { key: '3', label: 'Item 3: em andamento', state: 'running' },
          { key: '4', label: 'Item 4: esperando', state: 'waiting' },
          { key: '5', label: 'Item 5: sem resposta', state: 'none' },
        ]}
      />
    ),
  ),
]
