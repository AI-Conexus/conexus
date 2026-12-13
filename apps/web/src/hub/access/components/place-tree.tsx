import type { LakeFolder, LakeLayer } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { folderOf, foldersIn } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import type { Place } from '../utils/reach.ts'
import { samePlace } from '../utils/reach.ts'
import { searchOf } from '../utils/search.ts'

const ITEM =
  'flex min-h-row w-full min-w-0 items-center rounded-control px-sm text-label text-text-2 transition-colors duration-row hover:bg-surface-3 hover:text-text data-[status=active]:frame-current data-[status=active]:text-text'

/** "Onde dar acesso": the layers, their folders and subfolders, and the table the address names. */
export function PlaceTree(props: { data: AccessData; place: Place }) {
  const { t } = useTranslation('access')
  const { data, place } = props
  function Item({ at, children }: { at: Place; children: ReactNode }) {
    return (
      <Link
        from="/$company"
        to="/$company/settings/access"
        search={searchOf(at)}
        activeOptions={{ exact: true }}
        className={ITEM}
        {...(samePlace(at, place) ? { 'aria-current': 'page', 'data-status': 'active' } : {})}
      >
        <span className="truncate">{children}</span>
      </Link>
    )
  }
  // The table the address names sits in its own folder, or at its layer's top when the layer does not list that folder.
  const tableAt =
    place.kind === 'TABLE'
      ? (data.folders[place.layer].find(({ path }) => path === folderOf(place.name))?.path ?? null)
      : null
  function Branch({ layer, at }: { layer: LakeLayer; at: LakeFolder | null }): ReactNode {
    const inside = foldersIn(data.folders[layer], at)
    const table = place.kind === 'TABLE' && place.layer === layer && tableAt === at ? place : null
    if (inside.length === 0 && table === null) return null
    return (
      <ul className="flex flex-col pl-md">
        {inside.map(({ path }) => (
          <li key={path}>
            <Item at={{ kind: 'FOLDER', layer, folder: path }}>{data.folderName(layer, path)}</Item>
            <Branch layer={layer} at={path} />
          </li>
        ))}
        {table !== null && (
          <li>
            <Item at={table}>{data.tableLabel(table)}</Item>
          </li>
        )}
      </ul>
    )
  }
  return (
    <nav
      aria-label={t('whereToGive')}
      className="rounded-object bg-raised p-xs shadow-1 md:w-64 md:shrink-0"
    >
      <ul className="flex flex-col">
        {LAKE_LAYERS.map((layer) => (
          <li key={layer}>
            <Item at={{ kind: 'LAYER', layer }}>{layerName(layer)}</Item>
            <Branch layer={layer} at={null} />
          </li>
        ))}
      </ul>
    </nav>
  )
}
