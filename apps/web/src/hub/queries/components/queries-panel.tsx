import type { CompanyId } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { SavedQueries } from './saved-queries.tsx'
import { TablesTree } from './tables-tree.tsx'

/**
 * Consultas' panel in the frame's `nav` (prototype r3): back to Dados' places, then the saved
 * queries, and the lake's tables under their own tab. The place of Recentes, which the Registro
 * fills from the server (#2234), is held below the saved ones.
 */
export function QueriesPanel({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('queries')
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
              <SavedQueries companyId={companyId} />
              <div data-slot="recent-queries" />
            </div>
          </TabsContent>
          <TabsContent value="tables">
            <TablesTree companyId={companyId} />
          </TabsContent>
        </Tabs>
      </div>
    </nav>
  )
}
