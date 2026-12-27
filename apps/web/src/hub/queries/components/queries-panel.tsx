import type { CompanyId } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import type { Edit } from '../utils/edits.ts'
import { askEdit } from '../utils/edits.ts'
import { RecentQueries } from './recent-queries.tsx'
import { SavedQueries } from './saved-queries.tsx'

/**
 * Consultas' panel in the frame's `nav` (prototype r3): back to Dados' places, then the saved
 * queries, and the catalog's tree under its own tab, whose tables write their name in the query.
 * The tree is the catalog's (`copies`), which this subject never imports (web W4), so the route
 * draws it and gets here what to do with a table. Recentes, which the Registro fills from the
 * server, sits below the saved ones.
 */
export function QueriesPanel(props: {
  companyId: CompanyId
  tables: (pick: (sqlName: string) => void) => ReactNode
}) {
  const { t } = useTranslation('queries')
  const sidebar = useSidebar()
  function edit(asked: Edit) {
    askEdit(asked)
    // On a phone the panel is a drawer over the page: the text is only seen once it closes.
    sidebar.setOpenMobile(false)
  }
  function write(sqlName: string) {
    edit({ kind: 'write', text: sqlName })
  }
  return (
    <nav aria-label={t('panel.label')} className="flex min-w-0 flex-col gap-sm">
      <div className="px-sm">
        <Link
          from="/$company"
          to="/$company/data"
          className="flex min-h-row items-center gap-sm rounded-control px-sm text-text-2 hover:bg-surface-3 hover:text-text"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          {t('panel.back')}
        </Link>
      </div>
      <div className="px-sm">
        <Tabs defaultValue="queries">
          <TabsList>
            <TabsTrigger value="queries">{t('panel.queries')}</TabsTrigger>
            <TabsTrigger value="tables">{t('panel.tables')}</TabsTrigger>
          </TabsList>
          <TabsContent value="queries">
            <div className="flex flex-col gap-md">
              <h2 className="px-sm text-eyebrow text-text-2">{t('saved.title')}</h2>
              <SavedQueries companyId={props.companyId} />
              <RecentQueries
                companyId={props.companyId}
                onPick={(sql) => edit({ kind: 'replace', text: sql })}
              />
            </div>
          </TabsContent>
          <TabsContent value="tables">{props.tables(write)}</TabsContent>
        </Tabs>
      </div>
    </nav>
  )
}
