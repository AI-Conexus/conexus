import type { CompanyId, LakeLayer, LakeTableName, TreatedTable } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import type { TableFreshness } from '../../../platform/freshness.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import type { LayerFolders } from '../components/layer-folders.tsx'
import { useLayerFolders } from '../components/layer-folders.tsx'
import { useMay } from '../utils/member.ts'

export type TreeTable = { name: LakeTableName; href: string }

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
  const may = useMay()
  const lake = useQuery(lakeTablesListQuery(companyId))
  // Prata and Ouro open no table to who may not propose a treatment, so the tree asks for none.
  const treated = useTreatedTables(companyId, may.proposeTreatment)
  const bronze = useLayerFolders(companyId, 'bronze')
  const silver = useLayerFolders(companyId, 'silver')
  const gold = useLayerFolders(companyId, 'gold')
  function hrefOf(layer: LakeLayer, table: LakeTableName): string {
    return router.buildLocation({
      to: '/$company/data/$layer/$table',
      params: { company, layer, table },
    }).href
  }
  function treatedIn(layer: TreatedTable['layer']): TreeTable[] {
    return (treated.data?.tables ?? [])
      .filter((table) => table.layer === layer)
      .map((table) => ({ name: table.name, href: hrefOf(table.layer, table.name) }))
  }
  function freshnessIn(layer: TreatedTable['layer']): TableFreshness[] {
    return (treated.data?.tables ?? [])
      .filter((table) => table.layer === layer)
      .map((table) => ({ kind: layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt }))
  }
  const copied = (lake.data ?? []).map((table) => ({
    name: table.name,
    href: hrefOf('bronze', table.name),
  }))
  return [
    {
      layer: 'bronze',
      folders: bronze,
      tables: copied,
      count: lake.data?.length,
      freshness: (lake.data ?? []).map((table) => ({ kind: 'bronze', lastRun: table.lastRun })),
    },
    {
      layer: 'silver',
      folders: silver,
      tables: treatedIn('silver'),
      count: treated.data === undefined ? undefined : treatedIn('silver').length,
      freshness: freshnessIn('silver'),
    },
    {
      layer: 'gold',
      folders: gold,
      tables: treatedIn('gold'),
      count: treated.data === undefined ? undefined : treatedIn('gold').length,
      freshness: freshnessIn('gold'),
    },
  ]
}
