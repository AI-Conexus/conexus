import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  LakeCatalogTable,
  LakeFolder,
  LakeLayer,
  ListedFolder,
} from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useParams, useRouter } from '@tanstack/react-router'
import { FolderIcon } from 'lucide-react'
import type { LayerFolder } from '../../../components/layer-list.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { folderOf, foldersIn, levelName, tableCount } from '../../../platform/lake-folders.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { lakeCatalogQuery } from '../api/lake-queries.ts'

/** How a folder shows: its name, and the connector whose logo stands for it in Bronze. */
export type FolderFace = { name: string; connector?: ConnectorEntry }

/** What Bronze's folders are named from, and its pages list. */
type BronzeSources = Readonly<{
  tables: readonly LakeCatalogTable[]
  connections: readonly Connection[]
  connectors: readonly ConnectorEntry[]
}>

export type LayerFolders =
  | { status: 'pending' }
  | { status: 'error'; retry: () => void }
  | {
      status: 'ok'
      listed: readonly ListedFolder[]
      /** When a person made each folder; null where no time was kept. */
      madeAt: ReadonlyMap<LakeFolder, string | null>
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
  const catalog = useQuery(lakeCatalogQuery(companyId))
  const connections = useQuery({ ...connectionsQuery(companyId), enabled: bronze })
  const reads = bronze ? [catalog, connections] : [catalog]
  const failed = reads.filter((read) => read.isError)
  if (failed.length > 0) {
    return {
      status: 'error',
      retry: () => {
        for (const read of failed) void read.refetch()
      },
    }
  }
  if (catalog.data === undefined || (bronze && connections.data === undefined)) {
    return { status: 'pending' }
  }
  const tables = catalog.data.tables.filter((table) => table.layer === layer)
  const own = catalog.data.folders.filter((folder) => folder.layer === layer)
  const madeAt = new Map(own.map((folder) => [folder.path, folder.createdAt]))
  const listed = own.map(({ path }) => ({
    path,
    tables: tables.map((table) => table.name).filter((name) => folderOf(name) === path),
  }))
  const sources = bronze && connections.data !== undefined ? { tables, ...connections.data } : null
  function faceOf(folder: LakeFolder): FolderFace {
    const source =
      folderOf(folder) === null
        ? sources?.tables.find((table) => folderOf(table.name) === folder)?.connection?.connector
        : undefined
    const connector = sources?.connectors.find((one) => one.id === source)
    return connector === undefined
      ? { name: levelName(folder) }
      : { name: connector.name, connector }
  }
  return { status: 'ok', listed, madeAt, faceOf, sources }
}

export function FolderPlate({ face }: { face: FolderFace }) {
  return face.connector === undefined ? (
    <FolderIcon aria-hidden className="size-4 shrink-0 text-text-2" />
  ) : (
    <ConnectorLogo entry={face.connector} small />
  )
}

/** The plate beside a folder's name at the head of its page, 44px. */
export function FolderHeadPlate({ face }: { face: FolderFace }) {
  return (
    <span className="grid size-11 shrink-0 place-items-center rounded-control bg-surface-3 [&_svg]:size-5">
      <FolderPlate face={face} />
    </span>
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
