import { Link } from '@tanstack/react-router'
import { DatabaseIcon, FolderIcon, HouseIcon } from 'lucide-react'
import { useState } from 'react'
import type { LayerFolder } from '../layer-list.tsx'
import { LayerList, RowLink } from '../layer-list.tsx'
import { NavLink, NavMain } from '../nav-main.tsx'
import { NavUser } from '../nav-user.tsx'
import { ListPage, ObjectPage, ObjectPath, OverviewPage } from '../object-page.tsx'
import { PageHeader } from '../page-header.tsx'
import { Pager } from '../pager.tsx'
import { SettingsSection } from '../settings-section.tsx'
import { Empty } from '../states.tsx'
import { StepBar } from '../step-bar.tsx'
import { Button } from '../ui/button.tsx'
import { DropdownMenuItem } from '../ui/dropdown-menu.tsx'
import { Input } from '../ui/input.tsx'
import { Separator } from '../ui/separator.tsx'
import { SidebarMenu } from '../ui/sidebar.tsx'
import { Tabs, TabsContent, TabsCount, TabsList, TabsTrigger } from '../ui/tabs.tsx'

import { entry } from './kit.tsx'
import { Shell } from './shell.tsx'
import type { ShowcaseEntry } from './types.ts'

function ObjectSample() {
  const [tab, setTab] = useState<'overview' | 'columns'>('overview')
  return (
    <ObjectPage
      path={
        <ObjectPath
          links={[
            <Link key="data" to="/">
              Dados
            </Link>,
          ]}
          here="Notas fiscais"
        />
      }
      header={{ title: 'Notas fiscais' }}
      tabs={[
        { id: 'overview', label: 'Visão geral', content: 'Como a última rodada terminou.' },
        { id: 'columns', label: 'Colunas', content: 'O nome e o tipo de cada coluna.' },
      ]}
      tab={tab}
      onTab={setTab}
    />
  )
}

const LAYER_ROWS = [
  { name: 'notas_fiscais', rows: '118.402' },
  { name: 'clientes', rows: '2.310' },
]

function LayerSample(props: { rows: typeof LAYER_ROWS; folders?: readonly LayerFolder[] }) {
  const { rows, folders = [] } = props
  return (
    <LayerList
      label="Tabelas"
      folders={folders}
      rows={rows}
      columns={[
        {
          id: 'table',
          header: 'Tabela',
          cell: (row) => <RowLink className="font-mono text-fact">{row.name}</RowLink>,
        },
        { id: 'rows', header: 'Linhas', align: 'right', cell: (row) => row.rows },
      ]}
      rowKey={(row) => row.name}
      rowHref={() => '/'}
      empty={<Empty>Nenhuma tabela ainda.</Empty>}
    />
  )
}

export const NAVIGATION: readonly ShowcaseEntry[] = [
  entry(
    'nav-main.tsx',
    'Navegação',
    'As seções do trilho e um lugar da lista de um painel.',
    () => (
      <Shell>
        <NavMain
          items={[
            { id: 'home', label: 'Início', icon: HouseIcon, link: <Link to="/" />, current: true },
            {
              id: 'data',
              label: 'Dados',
              icon: DatabaseIcon,
              link: <Link to="/" />,
              current: false,
            },
          ]}
        />
        <SidebarMenu>
          <NavLink to="/" label="Dados da empresa" icon={DatabaseIcon} current />
        </SidebarMenu>
      </Shell>
    ),
  ),
  entry(
    'nav-user.tsx',
    'Navegação',
    'A conta no pé do trilho, que abre o seu menu à direita.',
    () => (
      <Shell>
        <NavUser user={{ name: 'Ana Souza', email: 'ana@example.test' }} label="Conta de Ana Souza">
          <DropdownMenuItem>Sair</DropdownMenuItem>
        </NavUser>
      </Shell>
    ),
  ),
  entry(
    'tabs.tsx',
    'Navegação',
    'Alternar entre duas ou três visões da mesma coisa.',
    () => (
      <Tabs defaultValue="preview">
        <TabsList>
          <TabsTrigger value="preview">Prévia</TabsTrigger>
          <TabsTrigger value="project">Projeto</TabsTrigger>
        </TabsList>
        <TabsContent value="preview">A Prévia do app.</TabsContent>
        <TabsContent value="project">Os arquivos do Projeto.</TabsContent>
      </Tabs>
    ),
    [
      [
        'Tabs.COMPACT',
        () => (
          <Tabs compact defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Visão geral</TabsTrigger>
              <TabsTrigger value="columns">Colunas</TabsTrigger>
              <TabsTrigger value="runs">Rodadas</TabsTrigger>
              <TabsTrigger value="details">Detalhes</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              Quatro visões que cabem num celular sem rolar.
            </TabsContent>
          </Tabs>
        ),
      ],
      [
        'Tabs.COUNT',
        () => (
          <Tabs defaultValue="columns">
            <TabsList>
              <TabsTrigger value="columns">
                Colunas <TabsCount>12</TabsCount>
              </TabsTrigger>
              <TabsTrigger value="runs">
                Rodadas <TabsCount>3</TabsCount>
              </TabsTrigger>
            </TabsList>
            <TabsContent value="columns">Quantos cada visão guarda, depois do nome.</TabsContent>
          </Tabs>
        ),
      ],
    ],
  ),
  entry(
    'step-bar.tsx',
    'Navegação',
    'Mostrar em que passo de uma janela de vários passos a pessoa está.',
    () => (
      <StepBar
        label="Passos"
        steps={['Acesso', 'Testando e lendo', 'O que copiar', 'Quando copiar']}
        current={2}
        doneLabel="feito"
        phoneLine="Passo 3 de 4 · O que copiar"
      />
    ),
    [
      [
        'bar.VERTICAL',
        () => (
          <StepBar
            orientation="vertical"
            label="Passos"
            steps={['Acesso', 'O que copiar', 'Quando copiar']}
            current={1}
            doneLabel="feito"
            phoneLine="Passo 2 de 3 · O que copiar"
          />
        ),
      ],
      [
        'default',
        () => (
          <StepBar
            label="Passos"
            steps={['Acesso', 'Testando e lendo', 'O que copiar', 'Quando copiar']}
            current={null}
            doneLabel="feito"
            phoneLine="Todos os passos feitos"
          />
        ),
      ],
    ],
  ),
  entry('pager.tsx', 'Navegação', 'Andar por uma lista que o endereço guarda.', () => (
    <Pager next={{ kind: 'MORE', page: 'p2' }} param="pagina" page="p1" list="Clientes" />
  )),
  entry(
    'settings-section.tsx',
    'Navegação',
    'Uma seção de Configurações: o título, a frase e o conteúdo.',
    () => (
      <SettingsSection id="perfil" title="Perfil" description="Como você aparece para a equipe.">
        <Input aria-label="Nome" />
      </SettingsSection>
    ),
  ),
  entry(
    'page-header.tsx',
    'Navegação',
    'O cabeçalho de uma página: o caminho, o título com o que ele é, e as ações no fim.',
    () => (
      <PageHeader title="Clientes" actions={<Button variant="primary">Cadastrar cliente</Button>} />
    ),
    [
      [
        'default',
        () => (
          <div className="flex flex-col gap-xl">
            <PageHeader
              path={<span className="text-text-2">Dados</span>}
              title="Todos os projetos"
              description={
                <p className="text-text-2">Os projetos da empresa, do mais novo ao mais antigo.</p>
              }
              actions={<Button variant="primary">Novo projeto</Button>}
            />
            <PageHeader level="settings" title="Pessoas e convites" />
            <PageHeader level="section" title="Suas contas" />
          </div>
        ),
      ],
    ],
  ),
  entry(
    'breadcrumb.tsx',
    'Navegação',
    'O caminho até onde a pessoa está, com um link em cada passo acima.',
    () => (
      <ObjectPath
        links={[
          <Link key="data" to="/">
            Dados
          </Link>,
          <Link key="layer" to="/">
            Prata
          </Link>,
        ]}
        here="Notas fiscais"
      />
    ),
  ),
  entry(
    'object-page.tsx',
    'Navegação',
    'A página de um objeto: o caminho, o cabeçalho e as abas, com a aberta no endereço.',
    () => <ObjectSample />,
    [
      [
        'page.LIST',
        () => (
          <ListPage header={{ title: 'Prata', description: 'As tabelas tratadas.' }}>
            <LayerSample rows={LAYER_ROWS} />
          </ListPage>
        ),
      ],
      [
        'page.OVERVIEW',
        () => (
          <OverviewPage header={{ title: 'Visão geral' }}>
            <Empty>Os blocos do lugar.</Empty>
          </OverviewPage>
        ),
      ],
    ],
  ),
  entry(
    'layer-list.tsx',
    'Navegação',
    'As tabelas de uma camada: as colunas do assunto, o aviso dele no vazio, e a linha que abre a tabela.',
    () => <LayerSample rows={LAYER_ROWS} />,
    [
      ['empty', () => <LayerSample rows={[]} />],
      [
        'default',
        () => (
          <LayerSample
            rows={LAYER_ROWS.slice(0, 1)}
            folders={[
              {
                key: 'vendas',
                plate: <FolderIcon aria-hidden className="size-4 shrink-0 text-text-2" />,
                name: 'vendas',
                count: 3,
                to: '/',
                search: {},
              },
            ]}
          />
        ),
      ],
    ],
  ),
  entry('separator.tsx', 'Navegação', 'Uma linha fina entre dois blocos de uma coluna.', () => (
    <div className="flex w-64 flex-col gap-sm">
      <span>Acima</span>
      <Separator />
      <span>Abaixo</span>
    </div>
  )),
]
