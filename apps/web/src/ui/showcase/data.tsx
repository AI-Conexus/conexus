import { Avatar, AvatarFallback } from '../avatar.tsx'
import { Badge } from '../badge.tsx'
import { Block, BlockSentence, Stamp } from '../block.tsx'
import { Button } from '../button.tsx'
import { Card, CardContent, CardFooter } from '../card.tsx'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '../code-block.tsx'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../collapsible.tsx'
import { ColumnsTable } from '../columns-table.tsx'
import { Fact } from '../fact.tsx'
import { List, PageTitle, Row, SectionTitle, SettingsPageTitle } from '../list.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../table.tsx'

import { entry, HOVER } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

export const DATA: readonly ShowcaseEntry[] = [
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
  entry('table.tsx', 'Dados', 'Linhas com as mesmas colunas, que a pessoa compara.', () => (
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
  )),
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
      <Fact label="Última rodada">às 14:05</Fact>
    </dl>
  )),
  entry('list.tsx', 'Dados', 'Títulos de página e de seção, e a lista de linhas simples.', () => (
    <>
      <PageTitle>Clientes</PageTitle>
      <SettingsPageTitle>Pessoas e convites</SettingsPageTitle>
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
]
