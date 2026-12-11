import type { ReactNode } from 'react'
import { Avatar, AvatarFallback } from './ui/avatar.tsx'
import { Button } from './ui/button.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu.tsx'
import { SidebarMenu, SidebarMenuItem } from './ui/sidebar.tsx'

/** The first letters of the first and the last name, as the avatar shows them. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/)
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : ''
  return `${first}${last}`.toUpperCase()
}

/**
 * The account at the rail's foot (shadcn `sidebar-07`'s `NavUser`): the avatar in a 40px tile,
 * named by `label`, opening to the right the menu the subject gives as `children` (web W30).
 */
export function NavUser({
  user,
  label,
  children,
}: {
  user: { name: string; email: string }
  label: string
  children: ReactNode
}) {
  return (
    <SidebarMenu className="items-center">
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="size-10 data-popup-open:bg-surface-4"
              />
            }
            aria-label={label}
          >
            <Avatar className="size-8">
              <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="right">
            {children}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
