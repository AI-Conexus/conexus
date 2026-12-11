import type { Person } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { BuildingIcon, ChevronsUpDownIcon, LogOutIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Avatar, AvatarFallback } from '../../../components/ui/avatar.tsx'
import { Button } from '../../../components/ui/button.tsx'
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
import { cn } from '../../../platform/cn.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { THEME_LABELS, ThemeChoice, useTheme } from '../../../platform/theme.ts'
import { useCompanies } from '../hooks/use-companies.ts'
import { useSignOut } from '../utils/sign-out.ts'

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/)
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}

/**
 * The account, at the foot of the sidebar: who is in, the theme, the Central and "Sair" (W30).
 * `compact` is the rail's: the avatar alone in a 40px tile, its menu opening to the right.
 */
export function AccountMenu({ person, compact = false }: { person: Person; compact?: boolean }) {
  const { t } = useTranslation('identity')
  const { isMobile } = useSidebar()
  const { choice, choose } = useTheme()
  const signOut = useSignOut()
  // The installation's role comes with the company list, read once more only when it changes;
  // without the role the link is not offered.
  const { data: companies } = useCompanies()

  return (
    <SidebarMenu className={cn(compact && 'items-center')}>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              compact ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-10 data-popup-open:bg-surface-4"
                />
              ) : (
                <SidebarMenuButton size="lg" className="px-0" />
              )
            }
            aria-label={t('accountMenu.accountOf', { name: person.name })}
          >
            <Avatar className="size-8">
              <AvatarFallback>{initialsOf(person.name)}</AvatarFallback>
            </Avatar>
            {!compact && (
              <>
                <span className="grid min-w-0 flex-1 text-left">
                  <span className="truncate text-text">{person.name}</span>
                  <span className="truncate text-fact text-text-2">{person.email}</span>
                </span>
                <ChevronsUpDownIcon aria-hidden="true" className="ml-auto" />
              </>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side={isMobile && !compact ? 'top' : 'right'}>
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
              <DropdownMenuItem
                closeOnClick={false}
                disabled={signOut.pending}
                onClick={signOut.leave}
              >
                <LogOutIcon aria-hidden="true" />
                {signOut.pending ? t('signingOut') : t('signOut')}
              </DropdownMenuItem>
              {signOut.error !== undefined && (
                <Alert tone="danger" className="px-sm py-xs">
                  {sentenceOf(signOut.error)}
                </Alert>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
