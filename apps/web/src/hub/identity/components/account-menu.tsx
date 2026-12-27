import type { Person } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { BuildingIcon, ChevronsUpDownIcon, LogOutIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { initialsOf, NavUser } from '../../../components/nav-user.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Avatar, AvatarFallback } from '../../../components/ui/avatar.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '../../../components/ui/sidebar.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { THEME_LABELS, ThemeChoice, useTheme } from '../../../platform/theme.ts'
import { useCompanies } from '../hooks/use-companies.ts'
import { useSignOut } from '../utils/sign-out.ts'

/**
 * The account, at the foot of the sidebar: who is in, the theme, the Central and "Sair" (W30).
 * `compact` is the rail's (`NavUser`): the avatar alone in a 40px tile, its menu opening to the right.
 */
export function AccountMenu({ person, compact = false }: { person: Person; compact?: boolean }) {
  const { t } = useTranslation('identity')
  const { isMobile } = useSidebar()
  const { choice, choose } = useTheme()
  const signOut = useSignOut()
  // The installation's role comes with the company list, read once more only when it changes;
  // without the role the link is not offered.
  const { data: companies } = useCompanies()

  const menu = (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>
          <span className="truncate text-label text-text">{person.name}</span>
          <span className="truncate text-label text-text-2">{person.email}</span>
        </DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>{t('accountMenu.theme')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={choice}
          onValueChange={(value: unknown) => choose(ThemeChoice.parse(value))}
        >
          {ThemeChoice.options.map((value) => (
            <DropdownMenuRadioItem key={value} value={value} closeOnClick={false}>
              {THEME_LABELS[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      {companies?.mayOperate && (
        <DropdownMenuGroup>
          <DropdownMenuLinkItem render={<Link to="/operations" />}>
            <BuildingIcon aria-hidden="true" />
            {t('accountMenu.central')}
          </DropdownMenuLinkItem>
        </DropdownMenuGroup>
      )}
      <DropdownMenuGroup>
        <DropdownMenuItem closeOnClick={false} disabled={signOut.pending} onClick={signOut.leave}>
          <LogOutIcon aria-hidden="true" />
          {signOut.pending ? t('signingOut') : t('signOut')}
        </DropdownMenuItem>
        {signOut.error !== undefined && (
          <Alert tone="danger" className="px-sm py-xs">
            {sentenceOf(signOut.error)}
          </Alert>
        )}
      </DropdownMenuGroup>
    </>
  )
  const label = t('accountMenu.accountOf', { name: person.name })
  if (compact) {
    return (
      <NavUser user={person} label={label}>
        {menu}
      </NavUser>
    )
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton size="lg" className="px-0" />}
            aria-label={label}
          >
            <Avatar className="size-8">
              <AvatarFallback>{initialsOf(person.name)}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 text-left">
              <span className="truncate text-text">{person.name}</span>
              <span className="truncate text-fact text-text-2">{person.email}</span>
            </span>
            <ChevronsUpDownIcon aria-hidden="true" className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side={isMobile ? 'top' : 'right'}>
            {menu}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
