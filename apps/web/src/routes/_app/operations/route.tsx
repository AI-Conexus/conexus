import { createFileRoute, Outlet } from '@tanstack/react-router'
import { ActivityIcon, UsersIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Frame } from '../../../components/layouts/frame.tsx'
import { NavLink } from '../../../components/nav-main.tsx'
import { SidebarGroup, SidebarMenu } from '../../../components/ui/sidebar.tsx'
import { AccountMenu } from '../../../hub/identity/components/account-menu.tsx'
import { CentralHeader } from '../../../hub/operations/components/central-header.tsx'
import { operatorOnly } from '../../../hub/operations/utils/guard.ts'

/** The Central's frame, with its own sidebar; to anyone but the operator it is not found (S11). */
export const Route = createFileRoute('/_app/operations')({
  beforeLoad: operatorOnly,
  component: CentralFrame,
})

function CentralFrame() {
  const { t } = useTranslation('operations')
  const { person } = Route.useRouteContext()
  return (
    <Frame
      header={<CentralHeader />}
      nav={
        <SidebarGroup>
          <SidebarMenu>
            <NavLink to="/operations/clients" icon={UsersIcon} label={t('list.title')} />
            <NavLink to="/operations/status" icon={ActivityIcon} label={t('hubStatus')} />
          </SidebarMenu>
        </SidebarGroup>
      }
      footer={<AccountMenu person={person} />}
      compact={false}
    >
      <Outlet />
    </Frame>
  )
}
