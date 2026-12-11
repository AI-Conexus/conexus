import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet, useMatches, useRouter } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Frame } from '../../../../../components/layouts/frame.tsx'
import type {
  SectionMeta,
  SettingsSection,
} from '../../../../../components/layouts/settings-index.tsx'
import { SettingsIndex } from '../../../../../components/layouts/settings-index.tsx'
import { PageHeader } from '../../../../../components/page-header.tsx'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../../../../components/ui/sidebar.tsx'
import { companyQuery } from '../../../../../hub/identity/api/queries.ts'
import { AccountMenu } from '../../../../../hub/identity/components/account-menu.tsx'
import { companyEntry, enterHouse } from '../../../../../hub/identity/utils/enter-company.ts'

const SETTINGS = '/_app/companies/$companyId_/settings'
const INDEX = '/_app/companies/$companyId_/settings/'

// Outside the company's frame (a route that is not nested), Configurações has its own: the index.
export const Route = createFileRoute('/_app/companies/$companyId_/settings')({
  ...companyEntry,
  beforeLoad: ({ context, params }) => enterHouse({ context, companyId: params.companyId }),
  component: SettingsFrame,
})

/**
 * Each child route with `staticData.section` is a section of the index, in its group and order: a
 * new section is one more file (web W32).
 */
function useSections(): SettingsSection[] {
  const { companyId } = Route.useParams()
  const { may } = useSuspenseQuery(companyQuery(companyId)).data
  const { routesById } = useRouter()
  return Object.values(routesById)
    .flatMap((route) => {
      const section = route.options.staticData?.section
      return route.parentRoute?.id === SETTINGS && section ? [{ route, section }] : []
    })
    .filter(({ section }) => {
      const needs: SectionMeta['needs'] = section.needs
      return needs === undefined || may[needs]
    })
    .sort((a, b) => a.section.order - b.section.order)
    .map(({ route, section }) => ({ to: route.fullPath, params: { companyId }, ...section }))
}

/**
 * The index in the sidebar, and a section that opened under its label as the page's title. The
 * index route, only reached on a phone, shows the index itself as a list (web W32). Anything else
 * that takes the content, a not-found or a failure, stands alone in it (web W17, W34).
 */
function SettingsFrame() {
  const { t } = useTranslation('common')
  const { companyId } = Route.useParams()
  const { company } = useSuspenseQuery(companyQuery(companyId)).data
  const { person } = Route.useRouteContext()
  const sections = useSections()
  const { routesById } = useRouter()
  const index = <SettingsIndex sections={sections} groupName={company.name} />
  const opened = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1)
      return leaf?.status === 'success' ? leaf.routeId : undefined
    },
  })
  const section = opened && routesById[opened]?.options.staticData?.section
  return (
    <Frame
      header={
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t('actions.back')}
              render={
                <Link
                  to="/companies/$companyId"
                  params={{ companyId }}
                  activeOptions={{ exact: true }}
                />
              }
            >
              <ArrowLeftIcon aria-hidden="true" />
              <span>{t('actions.back')}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      }
      nav={index}
      footer={<AccountMenu person={person} />}
      compact={false}
    >
      {opened === INDEX ? (
        <>
          <PageHeader className="mb-lg" title={t('nav.settings')} />
          {index}
        </>
      ) : section ? (
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-xl">
          <PageHeader
            level="settings"
            title={section.label}
            description={<p className="text-text-2">{section.summary}</p>}
          />
          <Outlet />
        </div>
      ) : (
        <Outlet />
      )}
    </Frame>
  )
}
