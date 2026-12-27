import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/contracts'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleIcon,
  CircleXIcon,
  TableIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LayerGlyph } from '../../../components/layer-glyph.tsx'
import { SearchField } from '../../../components/search-field.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../../components/ui/sidebar.tsx'
import {
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '../../../components/ui/sidebar-tree.tsx'
import { cn } from '../../../platform/cn.ts'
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
import { AppsLine } from './tree-apps.tsx'
import { Branching, useWhere } from './tree-branching.tsx'
import { SPACE, TAIL } from './tree-line.ts'
import { LakeFailure, SearchResults } from './tree-search-results.tsx'

// A row of the tree is `row-dense` (design V58); under a finger it keeps its 44.
const ICON = 'h-row-dense [&_svg]:size-4'
// A table's icon sits past its folder's, as a level below it, and in line with the folders beside it.
const LEAF = cn(ICON, '[&>svg]:ml-5')

const SIGN = {
  success: { Icon: CircleCheckIcon, color: 'text-success-text' },
  warning: { Icon: CircleAlertIcon, color: 'text-warning-text' },
  danger: { Icon: CircleXIcon, color: 'text-danger-text' },
  neutral: { Icon: CircleIcon, color: 'text-text-2' },
} as const

type Listing = Extract<LayerFolders, { status: 'ok' }>

/** What choosing a table does when the tree is not a way to its page: it gets the table's SQL name. */
type Pick = (sqlName: string) => void

type Branch = {
  /** Set, a table is a button that picks it and a folder only opens, so the tree is no way out of the page it sits beside. */
  pick: Pick | undefined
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
function TableLeaf({
  layer,
  table,
  pick,
}: {
  layer: LakeLayer
  table: TreeTable
  pick: Pick | undefined
}) {
  const sql = sqlNameOf(layer, table.name)
  const face = (
    <>
      <TableIcon aria-hidden />
      <span className="min-w-0 truncate font-mono text-fact">{levelName(table.name)}</span>
    </>
  )
  return (
    <SidebarMenuSubItem>
      {pick === undefined ? (
        <SidebarMenuSubButton
          className={LEAF}
          title={sql}
          render={<Link to={table.href} activeOptions={{ exact: true }} />}
        >
          {face}
        </SidebarMenuSubButton>
      ) : (
        <SidebarMenuButton className={LEAF} title={sql} onClick={() => pick(sql)}>
          {face}
        </SidebarMenuButton>
      )}
    </SidebarMenuSubItem>
  )
}

/** A folder in the tree: its name opens its list, and the arrow before it shows what it holds. */
function FolderItem(props: Branch & { folder: LakeFolder }) {
  const { t } = useTranslation('copies')
  const { layer, folders, tables, current, folder, pick } = props
  const inside = foldersIn(folders.listed, folder)
  const leaves = tablesIn(tables, folder)
  const face = folders.faceOf(folder)
  const content = (
    <>
      <FolderPlate face={face} />
      <span className="min-w-0 truncate">{face.name}</span>
      <span className={TAIL}>{tableCount(folders.listed, folder)}</span>
    </>
  )
  function link(toggle: () => void) {
    if (pick !== undefined) {
      return (
        <SidebarMenuButton room="arrow" className={ICON} onClick={toggle}>
          {content}
        </SidebarMenuButton>
      )
    }
    return (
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
        {content}
      </SidebarMenuSubButton>
    )
  }
  return (
    <Branching
      label={t('foldersLabel', { name: face.name })}
      onPath={current !== null && stepsOf(current).includes(folder)}
      render={<SidebarMenuSubItem />}
      item={link}
      branch={
        <SidebarMenuSub>
          {inside.map(({ path }) => (
            <FolderItem key={path} {...props} folder={path} />
          ))}
          {leaves.map((table) => (
            <TableLeaf key={table.name} layer={layer} table={table} pick={pick} />
          ))}
          {inside.length === 0 && leaves.length === 0 && (
            <SidebarMenuSubItem className="py-xs pr-sm pl-2xl text-label text-text-2">
              {t('emptyFolder')}
            </SidebarMenuSubItem>
          )}
        </SidebarMenuSub>
      }
    />
  )
}

/** The folders of a layer under its line, then the tables at its top; null when it holds none. Loading and failure show in the page's content, not here. */
function layerBranches(
  tree: TreeLayer,
  current: LakeFolder | null,
  pick: Pick | undefined,
): ReactNode {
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
          pick={pick}
        />
      ))}
      {leaves.map((table) => (
        <TableLeaf key={table.name} layer={layer} table={table} pick={pick} />
      ))}
    </SidebarMenuSub>
  )
}

/** A layer's state as a sign, with its words for who does not see it. */
function LayerSign({ state, tone }: { state: string; tone: keyof typeof SIGN }) {
  const { Icon, color } = SIGN[tone]
  return (
    <span role="img" aria-label={state} title={state} className="flex shrink-0">
      <Icon aria-hidden="true" className={`size-3.5 ${color}`} />
    </span>
  )
}

/** A layer of Dados as a line of the tree: its arrow, its circle, its name, its state and its count. */
function LayerLine(props: {
  layer: LakeLayer
  tree: TreeLayer | undefined
  pick: Pick | undefined
}) {
  const { t } = useTranslation('copies')
  const { layer, tree, pick } = props
  const where = useWhere(layer, tree?.tables ?? [])
  const sign =
    tree === undefined || tree.freshness.length === 0 ? null : layerFreshness(layer, tree.freshness)
  const content = (
    <>
      <LayerGlyph layer={layer} className="min-w-0 truncate" />
      {SPACE}
      {sign !== null && <LayerSign state={sign.state} tone={sign.tone} />}
      {tree !== undefined && <span className={TAIL}>{tree.count}</span>}
    </>
  )
  function item(toggle: () => void) {
    const line =
      pick === undefined ? (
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
          {content}
        </SidebarMenuButton>
      ) : (
        <SidebarMenuButton room="arrow" className={ICON} onClick={toggle}>
          {content}
        </SidebarMenuButton>
      )
    return branch === null ? <SidebarMenuItem>{line}</SidebarMenuItem> : line
  }
  const branch = tree === undefined ? null : layerBranches(tree, where.current, pick)
  return (
    <Branching
      label={t('foldersLabel', { name: layerName(layer) })}
      onPath={where.here}
      render={<SidebarMenuItem />}
      item={item}
      branch={branch}
    />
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
 * The catalog's layers as a tree under a search: Bronze, Prata and Ouro with their folders and
 * tables, and Apps. With `pick`, a table is chosen instead of opened, and Apps, which holds no
 * lake table to read, is left out.
 */
export function CatalogTree({ companyId, pick }: { companyId: CompanyId; pick?: Pick }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const trees = useTreeLayers(companyId)
  const onApps = useRouterState({
    select: (state) => DataSearch.parse(state.location.search).layer === 'apps',
  })
  const [query, setQuery] = useState('')
  return (
    <>
      <div className="px-sm pt-xs group-data-[collapsible=icon]:hidden">
        <SearchField label={t('search')} value={query} onChange={setQuery} />
      </div>
      {query.trim() === '' ? (
        <SidebarGroup role="group" aria-labelledby="tree-layers">
          <SidebarGroupLabel id="tree-layers">{t('treeLayers')}</SidebarGroupLabel>
          <SidebarMenu>
            {trees.map((tree) => (
              <LayerLine key={tree.layer} layer={tree.layer} tree={tree} pick={pick} />
            ))}
            {may.viewAppData && pick === undefined && (
              <AppsLine companyId={companyId} pathIsApps={onApps} />
            )}
          </SidebarMenu>
          <LakeFailure companyId={companyId} />
        </SidebarGroup>
      ) : (
        <SearchResults trees={trees} query={query} pick={pick} />
      )}
    </>
  )
}

/**
 * The tree of Dados in the frame's `nav` (prototype p1): back to Dados' places, a search, then
 * Camadas, Bronze, Prata, Ouro with their folders and tables, and Apps; "Nova pasta" at its foot.
 */
export function DataTree({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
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
      <CatalogTree companyId={companyId} />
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
