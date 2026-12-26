import type { LakeFolder, LakeLayer, LakeTableName } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { LayerFolder } from '../../../components/layer-list.tsx'
import { LayerList } from '../../../components/layer-list.tsx'
import { folderOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { useMoveWindow } from '../../treatment/components/move-table.tsx'
import { RowMoveMenu } from '../../treatment/components/move-table.tsx'
import { useMay } from '../utils/member.ts'
import type { CatalogRow } from './layer-rows.tsx'
import { columnsOf } from './layer-rows.tsx'
import { MoveHere } from './move-here.tsx'

/** The folders and tables of one list of the layer, each table with its Mover. */
export function LayerTable(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  folders: readonly LayerFolder[]
  rows: readonly CatalogRow[]
  /** Every table of the layer, one of which an empty folder takes. */
  layerRows: readonly CatalogRow[]
  empty: (action: ReactNode) => ReactNode
  onMove: ReturnType<typeof useMoveWindow>['moveInto']
}) {
  const { layer, folder, rows } = props
  const may = useMay()
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  function moveInto(table: LakeTableName, into?: LakeFolder) {
    const tableId = props.layerRows.find((row) => row.name === table)?.tableId
    if (tableId != null) props.onMove(table, tableId, into)
  }
  function menu(name: LakeTableName) {
    return (
      <RowMoveMenu
        layer={layer === 'gold' ? 'gold' : 'silver'}
        table={name}
        onMove={() => moveInto(name)}
      />
    )
  }
  const movable = layer !== 'bronze' && may.proposeTreatment
  const others = props.layerRows.map((row) => row.name).filter((name) => folderOf(name) !== folder)
  // Who may not move sees the button off, whatever tables they read; who may, only with one to bring.
  const offered = !may.manageDataGrants || others.length > 0
  const moveHere = layer !== 'bronze' && folder !== null && offered && (
    <MoveHere layer={layer} tables={others} onPick={(table) => moveInto(table, folder)} />
  )
  return (
    <LayerList
      label={layerName(layer)}
      folders={props.folders}
      rows={rows}
      columns={columnsOf(layer, movable ? menu : null)}
      rowKey={(row) => row.name}
      rowHref={(row) =>
        router.buildLocation({
          to: '/$company/data/$layer/$table',
          params: { company, layer, table: row.name },
        }).href
      }
      empty={props.empty(moveHere)}
    />
  )
}
