import type { CatalogTable, CompanyId } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchField } from '../../../components/search-field.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import { cn } from '../../../platform/cn.ts'
import { layerName } from '../../../platform/lake-layers.ts'

function matches(table: CatalogTable, text: string): boolean {
  return `${table.label}\n${table.table}`.toLocaleLowerCase().includes(text)
}

/** The tables the person reads, by layer, filtered by what is typed against the label and the name. */
export function TableList(props: {
  companyId: CompanyId
  tables: readonly CatalogTable[]
  chosen: string | undefined
}) {
  const { companyId, chosen } = props
  const { t } = useTranslation('explorer')
  const [search, setSearch] = useState('')
  const text = search.trim().toLocaleLowerCase()
  const shown = props.tables.filter((table) => matches(table, text))
  return (
    <nav aria-label={t('title')} className="flex min-w-0 flex-col gap-md">
      <SearchField label={t('list.search')} value={search} onChange={setSearch} />
      {LAKE_LAYERS.map((layer) => {
        const tables = shown.filter((table) => table.area === layer)
        return (
          <Collapsible key={layer} defaultOpen className="flex flex-col gap-xs">
            <CollapsibleTrigger className="group flex items-center gap-xs font-medium">
              <ChevronRightIcon
                aria-hidden="true"
                className="size-4 group-data-panel-open:rotate-90"
              />
              {t('list.layer', { layer: layerName(layer), total: tables.length })}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="flex flex-col">
                {tables.map((table) => (
                  <li key={table.table}>
                    <Link
                      to="/companies/$companyId/data/explorer"
                      params={{ companyId }}
                      search={{ table: table.table }}
                      aria-current={table.table === chosen ? 'true' : undefined}
                      className={cn(
                        'block rounded-control px-md py-sm wrap-anywhere hover:bg-surface-3',
                        table.table === chosen && 'bg-surface-3 font-medium',
                      )}
                    >
                      {table.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </nav>
  )
}
