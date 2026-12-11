import { Link } from '@tanstack/react-router'
import { HomeIcon, PlugIcon, PlusIcon, SettingsIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { ConexusMark } from '../../brand/mark.tsx'
import { AppSidebar } from '../app-sidebar.tsx'
import { Frame } from '../layouts/frame.tsx'
import { HubLayout } from '../layouts/hub-layout.tsx'
import { SettingsIndex } from '../layouts/settings-index.tsx'
import { WelcomeFrame } from '../layouts/welcome-frame.tsx'
import { NavLink } from '../nav-main.tsx'
import { PageHeader } from '../page-header.tsx'
import { SidebarRailButton } from '../sidebar-rail-button.tsx'
import { SidebarSelector } from '../sidebar-selector.tsx'
import { SidebarTrigger } from '../sidebar-trigger.tsx'
import { TeamSwitcher, TeamSwitcherFace } from '../team-switcher.tsx'
import { Button } from '../ui/button.tsx'
import { DropdownMenuItem } from '../ui/dropdown-menu.tsx'
import { Input } from '../ui/input.tsx'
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
    sections: (
      <SidebarRailButton to="/" label="Início" icon={HomeIcon} activeOptions={{ exact: true }} />
    ),
    foot: <SidebarRailButton to="/" label="Ajustes" icon={SettingsIcon} />,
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

/** The frame and the pieces of its sidebar. */
export const SHELL: readonly ShowcaseEntry[] = [
  entry(
    'sidebar.tsx',
    'Navegação',
    'O trilho e o painel ao lado da página; num celular vira a gaveta de 312px.',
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
    'sidebar-brand.tsx',
    'Navegação',
    'A marca no alto do trilho: leva ao Início; com o painel recolhido, o botão de expandir toma o lugar dela quando o ponteiro chega perto.',
    () => (
      <Shell>
        <SidebarBrand render={<Link to="/" />} collapsible>
          <Mark />
        </SidebarBrand>
        <SidebarSections>
          <SidebarRailButton to="/" label="Início" icon={HomeIcon} />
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
    'app-sidebar.tsx',
    'Navegação',
    'A barra da casca: a marca, a empresa, as seções e o pé no trilho, e o painel da área ao lado.',
    () => (
      <Boxed tall>
        <Shell>
          <AppSidebar {...shellSlots()} panel={{ head: 'Comercial', body: <Places /> }} />
        </Shell>
      </Boxed>
    ),
    [
      [
        'empty',
        () => (
          <Boxed tall>
            <Shell>
              <AppSidebar {...shellSlots()} />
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
          compact={false}
        >
          <PageHeader title="Início" />
        </HubLayout>
      </Boxed>
    ),
  ),
  entry('sidebar-trigger.tsx', 'Navegação', 'O botão que abre e fecha a lista de lugares.', () => (
    <Shell>
      <SidebarTrigger label="Abrir navegação">
        <PlusIcon aria-hidden="true" />
      </SidebarTrigger>
    </Shell>
  )),
  entry(
    'sidebar-selector.tsx',
    'Navegação',
    'Trocar de empresa ou de Projeto no alto da lista.',
    () => (
      <Shell>
        <SidebarSelector
          icon={<HomeIcon aria-hidden="true" />}
          title="Padaria Silva"
          label="Empresa"
        >
          <DropdownMenuItem>Outra empresa</DropdownMenuItem>
        </SidebarSelector>
      </Shell>
    ),
  ),
  entry(
    'sidebar-rail-button.tsx',
    'Navegação',
    'Um lugar no trilho de ícones, com o nome na dica.',
    () => (
      <Shell>
        <SidebarRailButton to="/" label="Início" icon={HomeIcon} />
      </Shell>
    ),
  ),
  entry(
    'frame.tsx',
    'Navegação',
    'O quadro da Central até ir para a casca: a lista e o conteúdo.',
    () => (
      <Boxed tall>
        <Frame header="Comercial" nav={<Places />} compact={false}>
          <PageHeader title="Início" />
        </Frame>
      </Boxed>
    ),
  ),
  entry(
    'welcome-frame.tsx',
    'Navegação',
    'Os passos da primeira entrada do dono, numa coluna só.',
    () => (
      <Boxed tall>
        <WelcomeFrame step={2} title="Como se chama a empresa?" exit={<Button>Sair</Button>}>
          <Input aria-label="Empresa" />
        </WelcomeFrame>
      </Boxed>
    ),
  ),
  entry(
    'settings-index.tsx',
    'Navegação',
    'O índice de Configurações, com busca, no painel de Ajustes.',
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
