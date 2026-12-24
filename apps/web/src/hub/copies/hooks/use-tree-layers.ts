import type { CompanyId, LakeLayer, LakeTableName } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { TableFreshness } from '../../../platform/freshness.ts'
import { freshnessOf } from '../../../platform/freshness.ts'
import type { LayerFolders } from '../components/layer-folders.tsx'
import { useLayerFolders } from '../components/layer-folders.tsx'
import { useOpensTable } from '../utils/table-access.ts'
import { useLakeCatalog } from './use-lake-catalog.ts'

/** `href` is undefined when the person gets no link to the table. */
export type TreeTable = { name: LakeTableName; href: string | undefined }

/** What the tree draws of one lake layer: its folders, and the tables the person reads in it. */
export type TreeLayer = {
  layer: LakeLayer
  folders: LayerFolders
  tables: readonly TreeTable[]
  /** How many tables the layer holds; undefined while that read is not in, so it never shows as zero. */
  count: number | undefined
  /** The last round of each table, for the layer's state sign. */
  freshness: readonly TableFreshness[]
}

/** Bronze, Prata and Ouro as the tree of Dados reads them. */
export function useTreeLayers(companyId: CompanyId): readonly [TreeLayer, TreeLayer, TreeLayer] {
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const catalog = useLakeCatalog(companyId)
  const opens = useOpensTable()
  const bronze = useLayerFolders(companyId, 'bronze')
  const silver = useLayerFolders(companyId, 'silver')
  const gold = useLayerFolders(companyId, 'gold')
  function layerOf(layer: LakeLayer, folders: LayerFolders): TreeLayer {
    const tables = catalog.data?.tables.filter((table) => table.layer === layer)
    return {
      layer,
      folders,
      tables: (tables ?? []).map((table) => ({
        name: table.name,
        href: opens(layer)
          ? router.buildLocation({
              to: '/$company/data/$layer/$table',
              params: { company, layer, table: table.name },
            }).href
          : undefined,
      })),
      count: tables?.length,
      freshness: (tables ?? []).map(freshnessOf),
    }
  }
  return [layerOf('bronze', bronze), layerOf('silver', silver), layerOf('gold', gold)]
}
