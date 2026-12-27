import type { LakeFolder, LakeLayer } from '@conexus/contracts'
import { LAKE_LAYERS } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { FolderIcon, TableIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LayerRing } from '../../../components/layer-glyph.tsx'
import { folderOf, foldersIn } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import type { Place } from '../utils/reach.ts'
import { samePlace } from '../utils/reach.ts'
import { searchOf } from '../utils/search.ts'

const ITEM =
  'flex min-h-row w-full min-w-0 items-center gap-sm rounded-control px-sm text-label text-text-2 transition-colors duration-row hover:bg-surface-3 hover:text-text data-[status=active]:frame-current data-[status=active]:text-text'

function Item(props: {
  at: Place
  current: Place | undefined
  sign: ReactNode
  children: ReactNode
}) {
  const { at } = props
  return (
    <Link
      from="/$company"
      to="/$company/settings/access"
      search={searchOf(at)}
      activeOptions={{ exact: true }}
      className={ITEM}
      {...(props.current !== undefined && samePlace(at, props.current)
        ? { 'aria-current': 'page', 'data-status': 'active' }
        : {})}
    >
      {props.sign}
      <span className="truncate">{props.children}</span>
    </Link>
  )
}

type Tree = Readonly<{
  data: AccessData
  place: Place | undefined
  /** The folder of the table the address names, null at its layer's top. */
  tableAt: LakeFolder | null
}>

function Branch(props: { tree: Tree; layer: LakeLayer; at: LakeFolder | null }): ReactNode {
  const { tree, layer, at } = props
  const { data, place } = tree
  const inside = foldersIn(data.folders[layer], at)
  const table =
    place?.kind === 'TABLE' && place.layer === layer && tree.tableAt === at ? place : null
  if (inside.length === 0 && table === null) return null
  return (
    <ul className="flex flex-col pl-md">
      {inside.map(({ path }) => (
        <li key={path}>
          <Item
            at={{ kind: 'FOLDER', layer, folder: path }}
            current={place}
            sign={<FolderIcon aria-hidden="true" className="size-4 shrink-0" />}
          >
            {data.folderName(layer, path)}
          </Item>
          <Branch tree={tree} layer={layer} at={path} />
        </li>
      ))}
      {table !== null && (
        <li>
          <Item
            at={table}
            current={place}
            sign={<TableIcon aria-hidden="true" className="size-4 shrink-0" />}
          >
            {data.tableLabel(table)}
          </Item>
        </li>
      )}
    </ul>
  )
}

/** "Onde dar acesso": the layers, their folders and subfolders, and the table the address names. */
export function PlaceTree(props: { data: AccessData; place: Place | undefined }) {
  const { t } = useTranslation('access')
  const { data, place } = props
  // The table the address names sits in its own folder, or at its layer's top when the layer does not list that folder.
  const tableAt =
    place?.kind === 'TABLE'
      ? (data.folders[place.layer].find(({ path }) => path === folderOf(place.name))?.path ?? null)
      : null
  const tree = { data, place, tableAt }
  return (
    <nav
      aria-label={t('whereToGive')}
      className="rounded-object bg-raised p-xs shadow-1 md:w-64 md:shrink-0"
    >
      <ul className="flex flex-col">
        {LAKE_LAYERS.map((layer) => (
          <li key={layer}>
            <Item at={{ kind: 'LAYER', layer }} current={place} sign={<LayerRing layer={layer} />}>
              {layerName(layer)}
            </Item>
            <Branch tree={tree} layer={layer} at={null} />
          </li>
        ))}
      </ul>
    </nav>
  )
}
