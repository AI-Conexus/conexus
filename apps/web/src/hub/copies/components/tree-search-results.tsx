import type { CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { TableIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '../../../components/ui/sidebar.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { sqlNameOf, stepsOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { lakeCatalogQuery } from '../api/lake-queries.ts'
import type { TreeLayer } from '../hooks/use-tree-layers.ts'
import { FolderPlate } from './layer-folders.tsx'

// What the catalog tree's search finds, in place of the tree while the search has text.

const PATH = ' › '
const ICON = '[&_svg]:size-4'
const NOTE = 'px-sm text-text-2'

function NoteLoading() {
  const { t } = useTranslation('copies')
  return (
    <div role="status">
      <span className="sr-only">{t('loading')}</span>
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
      <SidebarMenuSkeleton />
    </div>
  )
}

function NoteFailure({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation('copies')
  return (
    <div className="px-sm">
      <ReadFailure text={t('catalogFailed')} onRetry={onRetry} />
    </div>
  )
}

/** The lake's read failed: the tree says so under its layers, with Tentar de novo. */
export function LakeFailure({ companyId }: { companyId: CompanyId }) {
  const lake = useQuery(lakeCatalogQuery(companyId))
  if (!lake.isError) return null
  return <NoteFailure onRetry={() => void lake.refetch()} />
}

function tableLink(href: string | undefined) {
  return href === undefined ? <span /> : <Link to={href} activeOptions={{ exact: true }} />
}

/** The folders and tables of every layer whose name has the text, each by its whole name. */
export function SearchResults(props: {
  trees: readonly TreeLayer[]
  query: string
  pick: ((sqlName: string) => void) | undefined
}) {
  const { t } = useTranslation('copies')
  const { trees, query, pick } = props
  const wanted = query.trim().toLocaleLowerCase()
  function has(name: string) {
    return name.toLocaleLowerCase().includes(wanted)
  }
  const found = trees.flatMap(({ layer, folders, tables }) => {
    if (folders.status !== 'ok') return []
    const named = (pick === undefined ? folders.listed : [])
      .filter(({ path }) => has(folders.faceOf(path).name))
      .map(({ path }) => {
        const steps = stepsOf(path).map((step) => folders.faceOf(step).name)
        return {
          key: `${layer}/${path}`,
          icon: <FolderPlate face={folders.faceOf(path)} />,
          text: [layerName(layer), ...steps].join(PATH),
          link: (
            <Link
              from="/$company"
              to="/$company/data/catalog"
              search={dataSearchOf(layer, path)}
              activeOptions={{ exact: true }}
            />
          ),
          choose: undefined,
        }
      })
    const matched = tables
      .filter((table) => has(sqlNameOf(layer, table.name)))
      .map((table) => ({
        key: sqlNameOf(layer, table.name),
        icon: <TableIcon aria-hidden />,
        text: sqlNameOf(layer, table.name),
        link: pick === undefined ? tableLink(table.href) : undefined,
        choose: pick === undefined ? undefined : () => pick(sqlNameOf(layer, table.name)),
      }))
    return [...named, ...matched]
  })
  if (found.length === 0) {
    const failed = trees.flatMap(({ folders }) => (folders.status === 'error' ? [folders] : []))
    if (failed.length > 0) {
      return (
        <NoteFailure
          onRetry={() => {
            for (const { retry } of failed) retry()
          }}
        />
      )
    }
    if (trees.some(({ folders }) => folders.status === 'pending')) return <NoteLoading />
    return <p className={NOTE}>{t('searchNone', { query: query.trim() })}</p>
  }
  return (
    <SidebarGroup>
      <SidebarMenu aria-label={t('searchResults')}>
        {found.map((one) => (
          <SidebarMenuItem key={one.key}>
            <SidebarMenuButton
              className={ICON}
              title={one.text}
              render={one.link}
              onClick={one.choose}
            >
              {one.icon}
              <span className="min-w-0 truncate">{one.text}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
