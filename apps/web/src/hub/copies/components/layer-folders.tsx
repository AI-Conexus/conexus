import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  LakeFolder,
  LakeLayer,
  LakeTableSummary,
  ListedFolder,
} from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import { FolderIcon } from 'lucide-react'
import type { LayerFolder } from '../../../components/layer-list.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { folderOf, foldersIn, levelName, tableCount } from '../../../platform/lake-folders.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { lakeFoldersQuery, lakeTablesListQuery } from '../api/lake-queries.ts'

/** How a folder shows: its name, and the connector whose logo stands for it in Bronze. */
export type FolderFace = { name: string; connector?: ConnectorEntry }

/** What Bronze's folders are named from, and its pages list. */
export type BronzeSources = Readonly<{
  tables: readonly LakeTableSummary[]
  readAt: number
  connections: readonly Connection[]
  connectors: readonly ConnectorEntry[]
}>

export type LayerFolders =
  | { status: 'pending' }
  | { status: 'error'; retry: () => void }
  | {
      status: 'ok'
      listed: readonly ListedFolder[]
      faceOf: (folder: LakeFolder) => FolderFace
      /** Null outside Bronze. */
      sources: BronzeSources | null
    }

/**
 * The folders of a layer the person reaches, and how each one shows. A Bronze folder is a source's
 * (E2 A), so its face waits for the tables and the connectors that name it.
 */
export function useLayerFolders(companyId: CompanyId, layer: LakeLayer): LayerFolders {
  const bronze = layer === 'bronze'
  const folders = useQuery(lakeFoldersQuery(companyId, layer))
  const lake = useQuery({ ...lakeTablesListQuery(companyId), enabled: bronze })
  const connections = useQuery({ ...connectionsQuery(companyId), enabled: bronze })
  const reads = bronze ? [folders, lake, connections] : [folders]
  const failed = reads.filter((read) => read.isError)
  if (failed.length > 0) {
    return {
      status: 'error',
      retry: () => {
        for (const read of failed) void read.refetch()
      },
    }
  }
  const sources =
    bronze && lake.data !== undefined && connections.data !== undefined
      ? { tables: lake.data, readAt: lake.dataUpdatedAt, ...connections.data }
      : null
  if (folders.data === undefined || (bronze && sources === null)) return { status: 'pending' }
  function faceOf(folder: LakeFolder): FolderFace {
    const source =
      folderOf(folder) === null
        ? sources?.tables.find((table) => folderOf(table.name) === folder)?.connection.connector
        : undefined
    const connector = sources?.connectors.find((one) => one.id === source)
    return connector === undefined
      ? { name: levelName(folder) }
      : { name: connector.name, connector }
  }
  return { status: 'ok', listed: folders.data, faceOf, sources }
}

export function FolderPlate({ face }: { face: FolderFace }) {
  return face.connector === undefined ? (
    <FolderIcon aria-hidden className="size-4 shrink-0 text-text-2" />
  ) : (
    <ConnectorLogo entry={face.connector} small />
  )
}

/** The rows of a list for the folders directly inside `at`. */
export function useFolderRows(
  layer: LakeLayer,
  folders: LayerFolders,
  at: LakeFolder | null,
): readonly LayerFolder[] {
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  if (folders.status !== 'ok') return []
  const to = router.buildLocation({ to: '/$company/data/catalog', params: { company } }).pathname
  return foldersIn(folders.listed, at).map(({ path }) => {
    const face = folders.faceOf(path)
    return {
      key: path,
      plate: <FolderPlate face={face} />,
      name: face.name,
      count: tableCount(folders.listed, path),
      to,
      search: dataSearchOf(layer, path),
    }
  })
}
