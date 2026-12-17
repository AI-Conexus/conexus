import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link, useRouterState } from '@tanstack/react-router'
import { ArrowLeftIcon, TableIcon } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { SearchField } from '../../../components/search-field.tsx'
import { Collapsible, CollapsibleContent } from '../../../components/ui/collapsible.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../../components/ui/sidebar.tsx'
import {
  SidebarMenuArrow,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../../../components/ui/sidebar-tree.tsx'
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
import type { TreeLayer, TreeTable } from '../hooks/use-tree-layers.ts'
import { useTreeLayers } from '../hooks/use-tree-layers.ts'
import { useMay } from '../utils/member.ts'
import type { LayerFolders } from './layer-folders.tsx'
import { FolderPlate } from './layer-folders.tsx'
import { NewFolder } from './new-folder.tsx'
import { LakeFailure, SearchResults } from './tree-search-results.tsx'

const SPACE = ' '

const ICON = '[&_svg]:size-4'
const TAIL = 'ms-auto shrink-0 text-eyebrow tabular-nums text-text-2'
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

/** Where the open page sits in a layer: on it at all, and in which of its folders. */
function useWhere(layer: LakeLayer, tables: readonly TreeTable[]) {
  const { pathname, search } = useRouterState({
    select: (state) => ({
      pathname: state.location.pathname,
      search: DataSearch.parse(state.location.search),
    }),
    structuralSharing: false,
  })
  const open = tables.find((table) => table.href === pathname)
  if (open !== undefined) return { here: true, current: folderOf(open.name) }
  const here = search.layer === layer
  return { here, current: here ? (search.folder ?? null) : null }
}

/** An item whose arrow opens its branch: open while the page is in it, and when a page comes into it. */
function useOpen(onPath: boolean) {
  const [open, setOpen] = useState(onPath)
  const [wasOnPath, setWasOnPath] = useState(onPath)
  if (onPath !== wasOnPath) {
    setWasOnPath(onPath)
    if (onPath) setOpen(true)
  }
  return [open, setOpen] as const
}

/** An item of the tree: with a branch, the arrow before its link opens and closes it. */
function Branching(props: {
  label: string
  onPath: boolean
  item: ReactNode
  branch: ReactNode
  render: ReactElement
}) {
  const [open, setOpen] = useOpen(props.onPath)
  if (props.branch === null) return <>{props.item}</>
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={props.render}>
      <SidebarMenuArrow label={props.label} open={open} />
      {props.item}
      <CollapsibleContent>{props.branch}</CollapsibleContent>
    </Collapsible>
  )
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

/** A folder in the tree: its name opens its list, and the arrow before it shows what it holds. */
function FolderItem(props: Branch & { folder: LakeFolder }) {
  const { t } = useTranslation('copies')
  const { layer, folders, tables, current, folder } = props
  const inside = foldersIn(folders.listed, folder)
  const leaves = tablesIn(tables, folder)
  const face = folders.faceOf(folder)
  const link = (
    <SidebarMenuSubButton
      room="arrow"
      render={
        <Link
          from="/$company"
          to="/$company/data/catalog"
          search={dataSearchOf(layer, folder)}
          activeOptions={{ exact: true }}
        />
      }
    >
      <FolderPlate face={face} />
      <span className="min-w-0 truncate">{face.name}</span>
      <span className={TAIL}>{tableCount(folders.listed, folder)}</span>
    </SidebarMenuSubButton>
  )
  const holds = inside.length > 0 || leaves.length > 0
  return (
    <Branching
      label={t('foldersLabel', { name: face.name })}
      onPath={current !== null && stepsOf(current).includes(folder)}
      render={<SidebarMenuSubItem />}
      item={holds ? link : <SidebarMenuSubItem>{link}</SidebarMenuSubItem>}
      branch={
        holds ? (
          <SidebarMenuSub>
            {inside.map(({ path }) => (
              <FolderItem key={path} {...props} folder={path} />
            ))}
            {leaves.map((table) => (
              <TableLeaf key={table.name} layer={layer} table={table} />
            ))}
          </SidebarMenuSub>
        ) : null
      }
    />
  )
}

/** The folders of a layer under its line, then the tables at its top; null when it holds none. Loading and failure show in the page's content, not here. */
function layerBranches(tree: TreeLayer, current: LakeFolder | null): ReactNode {
  const { layer, folders, tables } = tree
  if (folders.status !== 'ok') return null
  const top = foldersIn(folders.listed, null)
  const leaves = tablesIn(tables, null)
  if (top.length === 0 && leaves.length === 0) return null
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

/** A layer of Dados as a line of the tree: its arrow, its circle, its name, its state and its count. */
function LayerLine(props: { layer: LakeLayer; tree: TreeLayer | undefined }) {
  const { t } = useTranslation('copies')
  const { layer, tree } = props
  const where = useWhere(layer, tree?.tables ?? [])
  const sign =
    tree === undefined || tree.freshness.length === 0 ? null : layerFreshness(layer, tree.freshness)
  const item = (
    <SidebarMenuButton
      room="arrow"
      className={ICON}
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
      <LayerGlyph layer={layer} className="min-w-0 truncate" />
      {SPACE}
      {sign !== null && (
        <span
          role="img"
          aria-label={sign.state}
          title={sign.state}
          className={`size-2 shrink-0 rounded-full ${SIGN[sign.tone]}`}
        />
      )}
      {tree !== undefined && <span className={TAIL}>{tree.count}</span>}
    </SidebarMenuButton>
  )
  const branch = tree === undefined ? null : layerBranches(tree, where.current)
  return (
    <Branching
      label={t('foldersLabel', { name: layerName(layer) })}
      onPath={where.here}
      render={<SidebarMenuItem />}
      item={branch === null ? <SidebarMenuItem>{item}</SidebarMenuItem> : item}
      branch={branch}
    />
  )
}

/** The apps' tables, a layer with no folders of its own. */
function AppsLine() {
  const { t } = useTranslation('copies')
  return (
    <SidebarMenuItem>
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
        <span className="min-w-0 truncate">{t('appsLayer')}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** Where "Nova pasta" at the tree's foot makes a folder: the open layer and folder, or Prata's top. */
function useFolderPlace(): { layer: 'silver' | 'gold'; inside: LakeFolder | null } {
  const search = useRouterState({
    select: (state) => DataSearch.parse(state.location.search),
    structuralSharing: false,
  })
  if (search.layer !== 'silver' && search.layer !== 'gold') return { layer: 'silver', inside: null }
  const inside = search.folder ?? null
  return {
    layer: search.layer,
    inside: inside !== null && stepsOf(inside).length === 1 ? inside : null,
  }
}

/**
 * The tree of Dados in the frame's `nav` (prototype p1): back to Dados' places, a search, then
 * Camadas, Bronze, Prata, Ouro with their folders and tables, and Apps; "Nova pasta" at its foot.
 */
export function DataTree({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const trees = useTreeLayers(companyId)
  const [query, setQuery] = useState('')
  const place = useFolderPlace()
  return (
    <nav aria-label={t('treeLabel')} className="flex min-w-0 flex-col">
      <div className="px-sm">
        <Link
          from="/$company"
          to="/$company/data"
          className="flex min-h-row items-center gap-sm rounded-control px-sm text-text-2 hover:bg-surface-3 hover:text-text"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          {t('backToPlaces')}
        </Link>
      </div>
      <div className="px-sm pt-xs group-data-[collapsible=icon]:hidden">
        <SearchField label={t('search')} value={query} onChange={setQuery} />
      </div>
      {query.trim() === '' ? (
        <SidebarGroup role="group" aria-labelledby="tree-layers">
          <SidebarGroupLabel id="tree-layers">{t('treeLayers')}</SidebarGroupLabel>
          <SidebarMenu>
            {trees.map((tree) => (
              <LayerLine key={tree.layer} layer={tree.layer} tree={tree} />
            ))}
            {may.viewAppData && <AppsLine />}
          </SidebarMenu>
          <LakeFailure companyId={companyId} />
        </SidebarGroup>
      ) : (
        <SearchResults trees={trees} query={query} />
      )}
      <SidebarGroup>
        <NewFolder
          key={`${place.layer}/${place.inside ?? ''}`}
          companyId={companyId}
          layer={place.layer}
          inside={place.inside}
          line
        />
      </SidebarGroup>
    </nav>
  )
}
