import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { i18n } from '../../../platform/i18n.ts'
import { foldersIn } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import type { Place } from '../utils/reach.ts'
import { samePlace } from '../utils/reach.ts'
import { searchOf } from '../utils/search.ts'

const ITEM =
  'flex min-h-row w-full min-w-0 items-center rounded-control px-sm text-label text-text-2 transition-colors duration-row hover:bg-surface-3 hover:text-text data-[status=active]:frame-current data-[status=active]:text-text'

/** "Onde dar acesso": the layers, their folders and subfolders, and the table the address names. */
export function PlaceTree(props: { companyId: CompanyId; data: AccessData; place: Place }) {
  const { companyId, data, place } = props
  function Item({ at, children }: { at: Place; children: ReactNode }) {
    return (
      <Link
        to="/companies/$companyId/settings/access"
        params={{ companyId }}
        search={searchOf(at)}
        activeOptions={{ exact: true }}
        className={ITEM}
        {...(samePlace(at, place) ? { 'aria-current': 'page', 'data-status': 'active' } : {})}
      >
        <span className="truncate">{children}</span>
      </Link>
    )
  }
  function Branch({ layer, at }: { layer: LakeLayer; at: LakeFolder | null }): ReactNode {
    const inside = foldersIn(data.folders[layer], at)
    if (inside.length === 0) return null
    return (
      <ul className="flex flex-col pl-md">
        {inside.map(({ path }) => (
          <li key={path}>
            <Item at={{ kind: 'FOLDER', layer, folder: path }}>{data.folderName(layer, path)}</Item>
            <Branch layer={layer} at={path} />
          </li>
        ))}
      </ul>
    )
  }
  return (
    <nav
      aria-label={i18n.t('access:whereToGive')}
      className="rounded-object bg-raised p-xs shadow-1 md:w-64 md:shrink-0"
    >
      <ul className="flex flex-col">
        {LAKE_LAYERS.map((layer) => (
          <li key={layer}>
            <Item at={{ kind: 'LAYER', layer }}>{layerName(layer)}</Item>
            <Branch layer={layer} at={null} />
          </li>
        ))}
        {place.kind === 'TABLE' && (
          <li className="pl-lg">
            <Item at={place}>{data.tableLabel(place)}</Item>
          </li>
        )}
      </ul>
    </nav>
  )
}
