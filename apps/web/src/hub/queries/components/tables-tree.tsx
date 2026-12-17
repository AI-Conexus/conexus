import type { CatalogTable, CompanyId } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { TableIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchField } from '../../../components/search-field.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { answerSentence } from '../../../platform/lake-read.ts'
import { catalogQuery, inScreenLanguage } from '../api/queries.ts'
import { askEdit } from '../utils/edits.ts'

function matches(table: CatalogTable, text: string): boolean {
  return `${table.label}\n${table.table}`.toLocaleLowerCase().includes(text)
}

/** The tables the person reads, by layer; choosing one writes its name where the cursor is. */
export function TablesTree({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('queries')
  const catalog = useQuery(catalogQuery(companyId))
  const [search, setSearch] = useState('')
  if (catalog.isPending) return <Skeleton className="h-24 w-full" />
  if (catalog.isError) {
    return <ReadFailure text={sentenceOf(catalog.error)} onRetry={() => void catalog.refetch()} />
  }
  if (catalog.data.kind === 'CATALOG_UNAVAILABLE') {
    return (
      <ReadFailure
        text={answerSentence(catalog.data, 'TABLE')}
        onRetry={() => void catalog.refetch()}
      />
    )
  }
  const tables = inScreenLanguage(catalog.data.tables)
  if (tables.length === 0) return <Empty>{t('tables.empty')}</Empty>
  const text = search.trim().toLocaleLowerCase()
  const shown = tables.filter((table) => matches(table, text))
  return (
    <div className="flex min-w-0 flex-col gap-md">
      <SearchField label={t('tables.search')} value={search} onChange={setSearch} />
      {LAKE_LAYERS.map((layer) => {
        const inLayer = shown.filter((table) => table.area === layer)
        return (
          <section key={layer} className="flex flex-col gap-xs">
            <h3 className="px-sm text-eyebrow text-text-2">
              {t('tables.layer', { layer: layerName(layer), total: inLayer.length })}
            </h3>
            <ul aria-label={layerName(layer)} className="flex flex-col">
              {inLayer.map((table) => (
                <li key={table.table}>
                  <button
                    type="button"
                    title={table.label}
                    aria-label={t('tables.write', { name: table.table })}
                    onClick={() => askEdit({ kind: 'write', text: table.table })}
                    className="flex min-h-row w-full items-center gap-sm rounded-control px-sm text-left hover:bg-surface-3 [&_svg]:size-4 [&_svg]:shrink-0"
                  >
                    <TableIcon aria-hidden="true" />
                    <span className="min-w-0 truncate font-mono text-fact">{table.table}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
