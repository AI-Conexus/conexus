import type { CompanyId, LakeLayer, LakeTableName, TreatedTable } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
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
  function hrefOf(table: TreatedTable): string {
    return table.layer === 'silver'
      ? router.buildLocation({
          to: '/$company/data/treated/$name',
          params: { company, name: table.name },
        }).href
      : router.buildLocation({
          to: '/$company/data/business/$modelId',
          params: { company, modelId: table.id },
        }).href
  }
  function treatedIn(layer: TreatedTable['layer']): TreeTable[] {
    return (treated.data?.tables ?? [])
      .filter((table) => table.layer === layer)
      .map((table) => ({ name: table.name, href: hrefOf(table) }))
  }
  const copied = (lake.data ?? []).map((table) => ({
    name: table.name,
    href: router.buildLocation({
      to: '/$company/data/lake/$tableId',
      params: { company, tableId: table.id },
    }).href,
  }))
  return [
    { layer: 'bronze', folders: bronze, tables: copied },
    { layer: 'silver', folders: silver, tables: treatedIn('silver') },
    { layer: 'gold', folders: gold, tables: treatedIn('gold') },
  ]
}
