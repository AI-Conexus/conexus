import type { CompanyId, Connection, ConnectorEntry } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { DatabaseIcon, ZapIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchField } from '../../../components/search-field.tsx'
import { Empty } from '../../../components/states.tsx'
import { SystemCard, systemCardLink } from '../../../components/system-card.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { ToggleGroup, ToggleGroupItem } from '../../../components/ui/toggle-group.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import type { CatalogFilter, TypeFilter } from '../utils/catalog.ts'
import { connectionsOf, filterCatalog } from '../utils/catalog.ts'
import { ConnectorState } from './connector-state.tsx'
import { Linking } from './linking.tsx'
import { ConnectorLogo } from './logo.tsx'

/** How many of its subjects a card names before it counts the rest. */
const NAMED = 3

const NO_FILTER: CatalogFilter = { query: '', type: null, copies: false }

function TypePills(props: {
  types: readonly TypeFilter[]
  total: number
  value: string | null
  onChange: (type: string | null) => void
}) {
  const { t } = useTranslation('connectors')
  return (
    <ToggleGroup
      variant="pills"
      aria-label={t('catalog.types')}
      value={[props.value ?? 'all']}
      onValueChange={(value) => {
        const [next] = value
        props.onChange(next === undefined || next === 'all' ? null : String(next))
      }}
    >
      {[{ id: 'all', label: t('catalog.all'), count: props.total }, ...props.types].map((type) => (
        <ToggleGroupItem key={type.id} value={type.id} size="pill">
          {type.label}
          <span className="tabular-nums">{type.count}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function ConnectorCard(props: {
  entry: ConnectorEntry
  connection: Connection | undefined
  mayManage: boolean
  onLink: () => void
}) {
  const { t } = useTranslation('connectors')
  const { entry, connection } = props
  const tags = entry.subjects.map((subject) => textOf(subject.label))
  const copies = entry.lakeUnavailable === null
  return (
    <SystemCard
      dimmed={!entry.available}
      logo={<ConnectorLogo entry={entry} />}
      name={
        <Link
          from="/$company"
          to="/$company/data/connectors/$connector"
          params={{ connector: entry.id }}
          className={systemCardLink}
        >
          {entry.name}
        </Link>
      }
      type={textOf(entry.category.label)}
      tags={[
        ...(entry.database === null ? tags.slice(0, NAMED) : [t('catalog.yourTables')]),
        ...(tags.length > NAMED ? [t('catalog.more', { count: tags.length - NAMED })] : []),
      ]}
      state={<ConnectorState entry={entry} connection={connection} />}
      action={<CardAction {...props} />}
    >
      {entry.available ? (
        <p className="flex items-center gap-sm text-text-2">
          {copies ? (
            <DatabaseIcon aria-hidden="true" className="size-4" />
          ) : (
            <ZapIcon aria-hidden="true" className="size-4" />
          )}
          {t(copies ? 'catalog.copies' : 'catalog.live')}
        </p>
      ) : undefined}
    </SystemCard>
  )
}

/** A connected system opens; one on offer links, for who may. */
function CardAction(props: {
  entry: ConnectorEntry
  connection: Connection | undefined
  mayManage: boolean
  onLink: () => void
}) {
  const { t } = useTranslation('connectors')
  const { entry, connection } = props
  if (!entry.available || (connection === undefined && !props.mayManage)) return null
  if (connection !== undefined) {
    return (
      <Link
        from="/$company"
        to="/$company/data/sources/$connection"
        params={{ connection: connection.slug }}
        aria-label={t('catalog.openOf', { name: entry.name })}
        className={buttonVariants({ variant: 'ghost', size: 'sm' })}
      >
        {t('catalog.open')}
      </Link>
    )
  }
  return (
    <Button size="sm" aria-label={t('link.system', { name: entry.name })} onClick={props.onLink}>
      {t('link')}
    </Button>
  )
}

/**
 * The "Conectores" view of Fontes: every system of the catalog, filtered by its type, by whether it
 * copies to Dados and by a search. A member sees all of it, with no way to link and who may (V29).
 */
export function ConnectorsCatalog({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('connectors')
  const { connectors, connections, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [linking, setLinking] = useState<ConnectorEntry>()
  const [filter, setFilter] = useState(NO_FILTER)
  const { found, types, shown } = filterCatalog(connectors, filter)
  return (
    <div className="flex flex-col gap-lg">
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      <div className="flex flex-wrap items-center justify-end gap-sm">
        <div className="w-full md:w-80">
          <SearchField
            label={t('catalog.search')}
            value={filter.query}
            onChange={(query) => setFilter({ ...filter, query })}
          />
        </div>
        <Button
          variant={filter.copies ? 'default' : 'ghost'}
          aria-pressed={filter.copies}
          onClick={() => setFilter({ ...filter, copies: !filter.copies })}
        >
          <DatabaseIcon aria-hidden="true" />
          {t('catalog.copies')}
        </Button>
      </div>
      <TypePills
        types={types}
        total={found}
        value={filter.type}
        onChange={(type) => setFilter({ ...filter, type })}
      />
      {shown.length === 0 ? (
        <Empty>
          <p>{t('catalog.none')}</p>
          <Button onClick={() => setFilter(NO_FILTER)}>{t('catalog.clear')}</Button>
        </Empty>
      ) : (
        <ul className="grid gap-md md:grid-cols-2 lg:grid-cols-3">
          {shown.map((entry) => (
            <li key={entry.id} className="flex">
              <ConnectorCard
                entry={entry}
                connection={connectionsOf(entry, connections)[0]}
                mayManage={mayManage}
                onLink={() => setLinking(entry)}
              />
            </li>
          ))}
        </ul>
      )}
      {linking && (
        <Linking
          companyId={companyId}
          entry={linking}
          connections={connections}
          onClose={() => setLinking(undefined)}
        />
      )}
    </div>
  )
}
