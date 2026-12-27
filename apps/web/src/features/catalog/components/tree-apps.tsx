import type { CompanyId, listCompanyAppTables } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { SquareIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import { SidebarMenuButton, SidebarMenuItem } from '../../../components/ui/sidebar.tsx'
import {
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../../../components/ui/sidebar-tree.tsx'
import { companyAppTablesQuery } from '../../apps/api/queries.ts'
import { Branching } from './tree-branching.tsx'
import { SPACE, TAIL } from './tree-line.ts'

const ICON = 'h-row-dense [&_svg]:size-4'

type CompanyApp = z.infer<typeof listCompanyAppTables.success.body>['apps'][number]

/** The apps that keep tables, each a line under Apps that opens its Projeto's data. */
function AppBranches({ apps }: { apps: readonly CompanyApp[] }) {
  return (
    <SidebarMenuSub>
      {apps.map(({ project, tables }) => (
        <SidebarMenuSubItem key={project.id}>
          <SidebarMenuSubButton
            render={
              <Link
                from="/$company"
                to="/$company/projects/$project/data"
                params={{ project: project.id }}
              />
            }
          >
            <span className="min-w-0 truncate">{project.name}</span>
            {tables.kind === 'COUNTED' && <span className={TAIL}>{tables.count}</span>}
          </SidebarMenuSubButton>
        </SidebarMenuSubItem>
      ))}
    </SidebarMenuSub>
  )
}

/** How many tables the apps keep; undefined while one did not answer, so it never shows too few. */
function appTableCount(apps: readonly CompanyApp[]): number | undefined {
  let total = 0
  for (const { tables } of apps) {
    if (tables.kind !== 'COUNTED') return undefined
    total += tables.count
  }
  return total
}

/** The apps' tables, drawn as a layer is; with no app it shows 0 and opens nothing. */
export function AppsLine({ companyId, pathIsApps }: { companyId: CompanyId; pathIsApps: boolean }) {
  const { t } = useTranslation('copies')
  const apps = useQuery(companyAppTablesQuery(companyId)).data?.apps
  const count = apps === undefined ? undefined : appTableCount(apps)
  const content = (
    <>
      <span className="inline-flex min-w-0 items-center gap-xs">
        <SquareIcon aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{t('appsLayer')}</span>
      </span>
      {SPACE}
      {count !== undefined && <span className={TAIL}>{count}</span>}
    </>
  )
  if (apps?.length === 0) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          room="arrow"
          className={ICON}
          // An anchor with no address, kept out of the Tab order: named and announced as off.
          // biome-ignore lint/a11y/useValidAnchor: there is no app to open
          render={<a role="link" aria-disabled="true" tabIndex={-1} />}
        >
          {content}
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  const line = (
    <SidebarMenuButton
      room="arrow"
      className={ICON}
      render={
        <Link
          from="/$company"
          to="/$company/data/catalog"
          search={{ layer: 'apps' }}
          activeOptions={{ exact: true }}
        />
      }
    >
      {content}
    </SidebarMenuButton>
  )
  return (
    <Branching
      label={t('foldersLabel', { name: t('appsLayer') })}
      onPath={pathIsApps}
      render={<SidebarMenuItem />}
      item={() => (apps === undefined ? <SidebarMenuItem>{line}</SidebarMenuItem> : line)}
      branch={apps === undefined ? null : <AppBranches apps={apps} />}
    />
  )
}
