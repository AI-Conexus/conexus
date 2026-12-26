import { CompanyNickname } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { BellIcon, HomeIcon, PlugIcon, PlusIcon, SettingsIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { ConexusMark } from '../../brand/mark.tsx'
import { PANELS, PLACES } from '../../config/places.ts'
import { AppSidebar } from '../app-sidebar.tsx'
import { AuthLayout } from '../layouts/auth-layout.tsx'
import { EntryArt } from '../layouts/entry/entry-art.tsx'
import { HubLayout } from '../layouts/hub-layout.tsx'
import { SettingsIndex } from '../layouts/settings-index.tsx'
import { WelcomeLayout } from '../layouts/welcome-layout.tsx'
import { NavLink, NavMain } from '../nav-main.tsx'
import { PageHeader } from '../page-header.tsx'
import { SectionPanel } from '../section-panel.tsx'
import { TeamSwitcher, TeamSwitcherFace } from '../team-switcher.tsx'
import { Button } from '../ui/button.tsx'
import { Collapsible, CollapsibleContent } from '../ui/collapsible.tsx'
import { DropdownMenuItem } from '../ui/dropdown-menu.tsx'
import { Input } from '../ui/input.tsx'
import { RailButton, RailLink, TileFace } from '../ui/rail-tile.tsx'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuSkeleton,
  SidebarProvider,
} from '../ui/sidebar.tsx'
import { SidebarBrand, SidebarSections } from '../ui/sidebar-brand.tsx'
import {
  SidebarMenuArrow,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../ui/sidebar-tree.tsx'

import { Boxed, entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

const SECTIONS = [
  { to: '/', group: 'you', label: 'Perfil', icon: HomeIcon, summary: 'Seu nome.', order: 1 },
  {
    to: '/',
    group: 'company',
    label: 'Convites',
    icon: PlusIcon,
    summary: 'Quem entra.',
    order: 2,
  },
] as const

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <Boxed>
      <SidebarProvider open={open} onOpenChange={setOpen}>
        {children}
      </SidebarProvider>
    </Boxed>
  )
}

/** A rail section, as a route gives it to `NavMain`. */
function section(label: string, icon: typeof HomeIcon, current = false) {
  return { id: label, label, icon, link: <Link to="/" />, current }
}

function Mark() {
  return <ConexusMark size={24} />
}

/** The d2 shell's slots, as a company route fills them. */
function shellSlots() {
  return {
    home: <Link to="/" />,
    head: (
      <TeamSwitcher
        label="Trocar de empresa"
        current={{ name: 'Padaria Silva' }}
        heading="Suas empresas"
      />
    ),
    sections: <NavMain items={[section('Início', HomeIcon, true)]} />,
    foot: <NavMain items={[section('Configurações', SettingsIcon)]} />,
  }
}

function Places() {
  return (
    <SidebarMenu>
      <NavLink to="/" label="Início" icon={HomeIcon} current />
      <NavLink to="/" label="Configurações" icon={SettingsIcon} />
    </SidebarMenu>
  )
}

/** A folder open in a tree: its name is a link, and the arrow beside it closes the branch. */
function OpenBranch() {
  return (
    <SidebarMenu>
      <SidebarMenuSub>
        <Collapsible defaultOpen render={<SidebarMenuSubItem />}>
          <SidebarMenuArrow label="Abrir ou fechar vendas" open />
          <SidebarMenuSubButton className="pl-8" render={<Link to="/" />}>
            vendas
          </SidebarMenuSubButton>
          <CollapsibleContent>
            <SidebarMenuSub>
              <SidebarMenuSubItem>
                <SidebarMenuSubButton render={<Link to="/" />}>norte</SidebarMenuSubButton>
              </SidebarMenuSubItem>
            </SidebarMenuSub>
          </CollapsibleContent>
        </Collapsible>
      </SidebarMenuSub>
    </SidebarMenu>
  )
}

/** The art of an entry screen at rest, in a frame of its own. */
function RestingArt() {
  const stage = useRef<HTMLDivElement>(null)
  return (
    <div ref={stage} className="relative h-full overflow-hidden">
      <EntryArt shown={{ scene: 'support', state: 'base', still: true }} stage={stage} />
    </div>
  )
}

/** The frame and the pieces of its sidebar. */
export const SHELL: readonly ShowcaseEntry[] = [
  entry(
    'sidebar.tsx',
    'Navegação',
    'O trilho e o painel ao lado da página; num celular vira a gaveta de 352px.',
    () => (
      <Shell>
        <Sidebar label="Navegação">
          <SidebarHeader>Comercial</SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Lugares</SidebarGroupLabel>
              <Places />
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
      </Shell>
    ),
    [
      [
        'loading',
        () => (
          <Shell>
            <SidebarMenuSkeleton />
          </Shell>
        ),
      ],
    ],
  ),
  entry(
    'section-panel.tsx',
    'Navegação',
    'O painel de uma seção lido da sua declaração: a cabeça com Nova conversa e a busca, os lugares em blocos, o planejado apagado e sem endereço, o título do bloco aberto aceso.',
    () => (
      <Shell>
        <Sidebar label="Navegação">
          <SidebarContent>
            <SectionPanel
              label="Dados"
              spec={PANELS.data ?? { head: { newConversation: false, search: false } }}
              places={PLACES.filter((place) => place.section === 'data')}
              current="queries"
              company={CompanyNickname.parse('empresa')}
              counts={{ treatmentsWaiting: { value: 2, label: '2 propostas à espera' } }}
              bodies={{}}
              onSearch={() => undefined}
            />
          </SidebarContent>
        </Sidebar>
      </Shell>
    ),
  ),
  entry(
    'sidebar-tree.tsx',
    'Navegação',
    'Um ramo de árvore na barra, sem linha: a seta antes do nome abre e fecha só o que há dentro, e o nome leva à página.',
    () => (
      <Shell>
        <OpenBranch />
      </Shell>
    ),
  ),
  entry(
    'sidebar-brand.tsx',
    'Navegação',
    'A marca no alto do trilho: leva ao Início; com um painel aberto, o botão de recolher espera ao fim da linha do painel até o ponteiro ou o teclado chegar perto; recolhido, o de expandir toma o lugar da marca.',
    () => (
      <Shell>
        <SidebarBrand render={<Link to="/" />} collapsible>
          <Mark />
        </SidebarBrand>
        <SidebarSections>
          <NavMain items={[section('Início', HomeIcon, true)]} />
        </SidebarSections>
      </Shell>
    ),
    [
      [
        'empty',
        () => (
          <Shell>
            <SidebarBrand render={<Link to="/" />} collapsible={false}>
              <Mark />
            </SidebarBrand>
          </Shell>
        ),
      ],
    ],
  ),
  entry(
    'rail-tile.tsx',
    'Navegação',
    'O ladrilho do trilho: o ícone numa caixa e o nome embaixo; o do lugar atual acende o ícone, e um botão leva o mesmo desenho.',
    () => (
      <Shell>
        <div className="flex w-14 flex-col items-center gap-sm">
          <RailLink link={<Link to="/" />} icon={HomeIcon} label="Início" current />
          <RailLink
            link={<Link to="/" />}
            icon={SettingsIcon}
            label="Configurações"
            current={false}
          />
          <RailButton>
            <TileFace icon={BellIcon} label="Avisos" />
          </RailButton>
        </div>
      </Shell>
    ),
  ),
  entry(
    'app-sidebar.tsx',
    'Navegação',
    'A barra da casca: a marca, a empresa, as seções e o pé no trilho, e o painel da área ao lado.',
    () => (
      <Boxed tall>
        <Shell>
          <AppSidebar
            {...shellSlots()}
            panel={{ head: 'Comercial', body: <Places /> }}
            onSearch={() => undefined}
          />
        </Shell>
      </Boxed>
    ),
    [
      [
        'empty',
        () => (
          <Boxed tall>
            <Shell>
              <AppSidebar {...shellSlots()} onSearch={() => undefined} />
            </Shell>
          </Boxed>
        ),
      ],
    ],
  ),
  entry(
    'team-switcher.tsx',
    'Navegação',
    'A empresa no trilho, sob a marca, com o menu para trocar; a mesma cara abre a lista de um Projeto.',
    () => (
      <Shell>
        <TeamSwitcher
          label="Trocar de empresa"
          current={{ name: 'Padaria Silva' }}
          heading="Suas empresas"
        >
          <DropdownMenuItem>Outra empresa</DropdownMenuItem>
        </TeamSwitcher>
      </Shell>
    ),
    [
      [
        'TeamSwitcherFace.WIDE',
        () => (
          <Shell>
            <TeamSwitcherFace plate="P" title="Padaria Silva" />
          </Shell>
        ),
      ],
    ],
  ),
  entry(
    'hub-layout.tsx',
    'Navegação',
    'A casca de toda página com sessão: o trilho aberto pela marca, o painel da área e a página.',
    () => (
      <Boxed tall>
        <HubLayout
          {...shellSlots()}
          panel={{ head: 'Comercial', body: <Places /> }}
          search={{ open: false, onOpenChange: () => undefined, groups: [] }}
          compact={false}
        >
          <PageHeader title="Início" />
        </HubLayout>
      </Boxed>
    ),
  ),
  entry(
    'auth-layout.tsx',
    'Navegação',
    'As páginas sem barra (entrar, convite, sem empresa): a coluna sob a marca.',
    () => (
      <Boxed tall>
        <AuthLayout>
          <PageHeader className="text-center" title="Entrar" />
        </AuthLayout>
      </Boxed>
    ),
  ),
  entry(
    'entry-art.tsx',
    'Navegação',
    'A arte das telas de entrada, atrás do formulário; sem placa de vídeo, uma imagem pronta.',
    () => (
      <Boxed tall>
        <RestingArt />
      </Boxed>
    ),
  ),
  entry(
    'welcome-layout.tsx',
    'Navegação',
    'Os passos da primeira entrada do dono, sem barra, numa coluna só.',
    () => (
      <Boxed tall>
        <WelcomeLayout step={2} title="Como se chama a empresa?" exit={<Button>Sair</Button>}>
          <Input aria-label="Empresa" />
        </WelcomeLayout>
      </Boxed>
    ),
  ),
  entry(
    'settings-index.tsx',
    'Navegação',
    'O índice de Configurações, com busca, no painel de Configurações.',
    () => (
      <Shell>
        <SettingsIndex
          sections={SECTIONS}
          groupName="Padaria Silva"
          loose={[
            {
              id: 'integrations',
              label: 'Integrações',
              icon: PlugIcon,
              link: <Link to="/" />,
              current: false,
            },
          ]}
        />
      </Shell>
    ),
  ),
]
