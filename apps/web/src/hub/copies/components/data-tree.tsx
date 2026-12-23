import type { CompanyId, LakeFolder, LakeLayer, listCompanyAppTables } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { ArrowLeftIcon, SquareIcon, TableIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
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
import { companyAppTablesQuery } from '../../apps/api/queries.ts'
import type { TreeLayer, TreeTable } from '../hooks/use-tree-layers.ts'
import { useTreeLayers } from '../hooks/use-tree-layers.ts'
import { useMay } from '../utils/member.ts'
import type { LayerFolders } from './layer-folders.tsx'
import { FolderPlate } from './layer-folders.tsx'
import { NewFolder } from './new-folder.tsx'
import { Branching, useWhere } from './tree-branching.tsx'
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

type CompanyApp = z.infer<typeof listCompanyAppTables.success.body>['apps'][number]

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
          className={ICON}
          title={sql}
          render={<Link to={table.href} activeOptions={{ exact: true }} />}
        >
          {face}
        </SidebarMenuSubButton>
      ) : (
        <SidebarMenuButton className={ICON} title={sql} onClick={() => pick(sql)}>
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
        <SidebarMenuButton room="arrow" onClick={toggle}>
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
  const holds = inside.length > 0 || leaves.length > 0
  return (
    <Branching
      label={t('foldersLabel', { name: face.name })}
      onPath={current !== null && stepsOf(current).includes(folder)}
      render={<SidebarMenuSubItem />}
      item={(toggle) =>
        holds ? link(toggle) : <SidebarMenuSubItem>{link(toggle)}</SidebarMenuSubItem>
      }
      branch={
        holds ? (
          <SidebarMenuSub>
            {inside.map(({ path }) => (
              <FolderItem key={path} {...props} folder={path} />
            ))}
            {leaves.map((table) => (
              <TableLeaf key={table.name} layer={layer} table={table} pick={pick} />
            ))}
          </SidebarMenuSub>
        ) : null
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
      {sign !== null && (
        <span
          role="img"
          aria-label={sign.state}
          title={sign.state}
          className={`size-2 shrink-0 rounded-full ${SIGN[sign.tone]}`}
        />
      )}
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

/** The apps that keep tables, each a line under Apps that opens its Projeto's data. */
function AppBranches({ apps }: { apps: readonly CompanyApp[] }) {
  return (
    <SidebarMenuSub>
      {apps.map(({ project, tables }) => (
        <SidebarMenuSubItem key={project.id}>
          <SidebarMenuSubButton
            render={
              <Link
                from="/$company"
                to="/$company/projects/$project/data"
                params={{ project: project.id }}
              />
            }
          >
            <span className="min-w-0 truncate">{project.name}</span>
            {tables.kind === 'COUNTED' && <span className={TAIL}>{tables.count}</span>}
          </SidebarMenuSubButton>
        </SidebarMenuSubItem>
      ))}
    </SidebarMenuSub>
  )
}

/** How many tables the apps keep; undefined while one did not answer, so it never shows too few. */
function appTableCount(apps: readonly CompanyApp[]): number | undefined {
  let total = 0
  for (const { tables } of apps) {
    if (tables.kind !== 'COUNTED') return undefined
    total += tables.count
  }
  return total
}

/** The apps' tables, drawn as a layer is; with no app it shows 0 and opens nothing. */
function AppsLine({ companyId, pathIsApps }: { companyId: CompanyId; pathIsApps: boolean }) {
  const { t } = useTranslation('copies')
  const apps = useQuery(companyAppTablesQuery(companyId)).data?.apps
  const count = apps === undefined ? undefined : appTableCount(apps)
  const content = (
    <>
      <span className="inline-flex min-w-0 items-center gap-xs">
        <SquareIcon aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{t('appsLayer')}</span>
      </span>
      {SPACE}
      {count !== undefined && <span className={TAIL}>{count}</span>}
    </>
  )
  if (apps?.length === 0) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          room="arrow"
          className={ICON}
          // An anchor with no address, kept out of the Tab order: named and announced as off.
          // biome-ignore lint/a11y/useValidAnchor: there is no app to open
          render={<a role="link" aria-disabled="true" tabIndex={-1} />}
        >
          {content}
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }
  const line = (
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
      {content}
    </SidebarMenuButton>
  )
  return (
    <Branching
      label={t('foldersLabel', { name: t('appsLayer') })}
      onPath={pathIsApps}
      render={<SidebarMenuItem />}
      item={() => (apps === undefined ? <SidebarMenuItem>{line}</SidebarMenuItem> : line)}
      branch={apps === undefined ? null : <AppBranches apps={apps} />}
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
