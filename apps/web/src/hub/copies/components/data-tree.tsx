import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, TableIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchField } from '../../../components/search-field.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from '../../../components/ui/sidebar.tsx'
import {
  SidebarMenuAction,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../../../components/ui/sidebar-tree.tsx'
import type { DataLayer } from '../../../platform/data-search.ts'
import { DataSearch, dataSearchOf } from '../../../platform/data-search.ts'
import { layerFreshness } from '../../../platform/freshness.ts'
import {
  folderOf,
  foldersIn,
  levelName,
  sqlNameOf,
  stepsOf,
  tableCount,
} from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import type { TreeLayer, TreeTable } from '../hooks/use-tree-layers.ts'
import { useTreeLayers } from '../hooks/use-tree-layers.ts'
import { lakeTablesNoteText } from '../utils/copied-table-sentences.ts'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import type { LayerFolders } from './layer-folders.tsx'
import { FolderPlate } from './layer-folders.tsx'

const SPACE = ' '
const PATH = ' › '

const ICON = '[&_svg]:size-4'
const TAIL = 'ms-auto shrink-0 text-eyebrow tabular-nums text-text-2'
const NOTE = 'px-sm text-text-2'
const SIGN = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-text-2',
} as const

type Listing = Extract<LayerFolders, { status: 'ok' }>

type Branch = {
  layer: LakeLayer
  folders: Listing
  tables: readonly TreeTable[]
  /** The folder of the open page, or of the open table, when it is one of this layer. */
  current: LakeFolder | null
}

function tablesIn(tables: readonly TreeTable[], folder: LakeFolder | null): readonly TreeTable[] {
  return tables
    .filter((table) => folderOf(table.name) === folder)
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** A table in the tree, by the last level of its name: the folders above it say the rest. */
function TableLeaf({ layer, table }: { layer: LakeLayer; table: TreeTable }) {
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        className={ICON}
        title={sqlNameOf(layer, table.name)}
        render={<Link to={table.href} activeOptions={{ exact: true }} />}
      >
        <TableIcon aria-hidden />
        <span className="min-w-0 truncate font-mono text-fact">{levelName(table.name)}</span>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )
}

/** A folder in the tree: its name opens its list, and the arrow beside it shows what it holds. */
function FolderItem(props: Branch & { folder: LakeFolder }) {
  const { t } = useTranslation('copies')
  const { layer, folders, tables, current, folder } = props
  const inside = foldersIn(folders.listed, folder)
  const leaves = tablesIn(tables, folder)
  const holds = inside.length > 0 || leaves.length > 0
  const onPath = current !== null && stepsOf(current).includes(folder)
  const [open, setOpen] = useState(onPath)
  // A page reached from outside the tree opens its branch too.
  const [wasOnPath, setWasOnPath] = useState(onPath)
  if (onPath !== wasOnPath) {
    setWasOnPath(onPath)
    if (onPath) setOpen(true)
  }
  const face = folders.faceOf(folder)
  const link = (
    <SidebarMenuSubButton
      render={
        <Link
          from="/$company"
          to="/$company/data/catalog"
          search={dataSearchOf(layer, folder)}
          activeOptions={{ exact: true }}
        />
      }
    >
      {holds && <span aria-hidden="true" className="w-5 shrink-0" />}
      <FolderPlate face={face} />
      <span className="min-w-0 truncate">{face.name}</span>
      <span className={TAIL}>{tableCount(folders.listed, folder)}</span>
    </SidebarMenuSubButton>
  )
  if (!holds) return <SidebarMenuSubItem>{link}</SidebarMenuSubItem>
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<SidebarMenuSubItem />}>
      {link}
      <CollapsibleTrigger
        render={<SidebarMenuAction className="right-auto left-0" />}
        aria-label={t('foldersLabel', { name: face.name })}
      >
        <ChevronRightIcon aria-hidden className={open ? 'rotate-90' : undefined} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub>
          {inside.map(({ path }) => (
            <FolderItem key={path} {...props} folder={path} />
          ))}
          {leaves.map((table) => (
            <TableLeaf key={table.name} layer={layer} table={table} />
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The folders of a layer under its line, then the tables at its top. Loading and failure show in the page's content, not here. */
function LayerBranches({ tree }: { tree: TreeLayer }) {
  const { layer, folders, tables } = tree
  const { pathname, search } = useRouterState({
    select: (state) => ({
      pathname: state.location.pathname,
      search: DataSearch.parse(state.location.search),
    }),
    structuralSharing: false,
  })
  if (folders.status !== 'ok') return null
  const top = foldersIn(folders.listed, null)
  const leaves = tablesIn(tables, null)
  if (top.length === 0 && leaves.length === 0) return null
  const open = tables.find((table) => table.href === pathname)
  const inAddress = dataSearchOf(layer).layer === search.layer ? search.folder : undefined
  const current = open === undefined ? (inAddress ?? null) : folderOf(open.name)
  return (
    <SidebarMenuSub>
      {top.map(({ path }) => (
        <FolderItem
          key={path}
          layer={layer}
          folders={folders}
          tables={tables}
          current={current}
          folder={path}
        />
      ))}
      {leaves.map((table) => (
        <TableLeaf key={table.name} layer={layer} table={table} />
      ))}
    </SidebarMenuSub>
  )
}

/** The folders and tables of every layer whose name has the text, each by its whole name. */
function SearchResults(props: { trees: readonly TreeLayer[]; query: string }) {
  const { t } = useTranslation('copies')
  const { trees, query } = props
  const wanted = query.trim().toLocaleLowerCase()
  function has(name: string) {
    return name.toLocaleLowerCase().includes(wanted)
  }
  const found = trees.flatMap(({ layer, folders, tables }) => {
    if (folders.status !== 'ok') return []
    const named = folders.listed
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
        }
      })
    const matched = tables
      .filter((table) => has(sqlNameOf(layer, table.name)))
      .map((table) => ({
        key: sqlNameOf(layer, table.name),
        icon: <TableIcon aria-hidden />,
        text: sqlNameOf(layer, table.name),
        link: <Link to={table.href} activeOptions={{ exact: true }} />,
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
            <SidebarMenuButton className={ICON} title={one.text} render={one.link}>
              {one.icon}
              <span className="min-w-0 truncate">{one.text}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}

/** A layer of Dados as a line of the tree. Bronze is the page without `layer`, the layer the address means when it says none. */
function LayerGroup(props: { layer: DataLayer; tree?: TreeLayer | undefined }) {
  const { t } = useTranslation('copies')
  const { layer, tree } = props
  const count = tree?.count
  const lake = layer === 'apps' ? null : layer
  const sign =
    lake === null || tree === undefined || tree.freshness.length === 0
      ? null
      : layerFreshness(lake, tree.freshness)
  return (
    <SidebarGroup>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            className={`${ICON} font-semibold text-text`}
            render={
              <Link
                from="/$company"
                to="/$company/data/catalog"
                search={{ layer }}
                // A folder's page is the folder's place, not the layer's.
                activeOptions={{ exact: true }}
              />
            }
          >
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-text-2" />
            <span className="min-w-0 truncate">
              {lake === null ? t('appsLayer') : layerName(lake)}
            </span>
            {SPACE}
            {sign !== null && (
              <span
                role="img"
                aria-label={sign.state}
                title={sign.state}
                className={`size-2 shrink-0 rounded-full ${SIGN[sign.tone]}`}
              />
            )}
            {count !== undefined && <span className={TAIL}>{count}</span>}
          </SidebarMenuButton>
          {tree !== undefined && <LayerBranches tree={tree} />}
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  )
}

function RawGroup({ companyId, tree }: { companyId: CompanyId; tree: TreeLayer | undefined }) {
  return (
    <>
      <LayerGroup layer="bronze" tree={tree} />
      <SidebarGroup className="pt-0">
        <RawNote companyId={companyId} />
      </SidebarGroup>
    </>
  )
}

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

/** How many lake tables the person reads; with none, why. */
function RawNote({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const { manageCopies } = useMay()
  const lake = useQuery(lakeTablesListQuery(companyId))
  if (lake.isPending) return <NoteLoading />
  if (lake.isError) return <NoteFailure onRetry={() => void lake.refetch()} />
  if (lake.data.length > 0) return <p className={NOTE}>{lakeTablesNoteText(lake.data.length)}</p>
  if (!manageCopies) return <p className={NOTE}>{t('noTableOfRoleShort')}</p>
  return <NothingCopiedNote companyId={companyId} />
}

/** For who manages copies, with an empty lake: whether a system is still to link or only to choose from. */
function NothingCopiedNote({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const connections = useQuery(connectionsQuery(companyId))
  if (connections.isPending) return <NoteLoading />
  if (connections.isError) return <NoteFailure onRetry={() => void connections.refetch()} />
  const { connections: held, connectors } = connections.data
  const linked = connectionsOfData(held, connectors, [], true).length > 0
  return <p className={NOTE}>{linked ? t('noTableCopied') : t('noSystem')}</p>
}

/** The tree of Dados in the frame's `nav`: a search, then Bronze, Prata, Ouro with their folders and tables, and Apps. */
export function DataTree({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const trees = useTreeLayers(companyId)
  const [query, setQuery] = useState('')
  const [bronze, silver, gold] = trees
  return (
    <nav aria-label={t('treeLabel')} className="flex min-w-0 flex-col">
      <div className="px-sm pt-sm">
        <Link
          from="/$company"
          to="/$company/data"
          className="flex min-h-row items-center gap-sm rounded-control px-sm text-text-2 hover:bg-surface-3 hover:text-text"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          {t('backToPlaces')}
        </Link>
      </div>
      <div className="px-sm pt-sm group-data-[collapsible=icon]:hidden">
        <SearchField label={t('search')} value={query} onChange={setQuery} />
      </div>
      {query.trim() === '' ? (
        <>
          <RawGroup companyId={companyId} tree={bronze} />
          <LayerGroup layer="silver" tree={silver} />
          <LayerGroup layer="gold" tree={gold} />
          {may.viewAppData && <LayerGroup layer="apps" />}
        </>
      ) : (
        <SearchResults trees={trees} query={query} />
      )}
    </nav>
  )
}
