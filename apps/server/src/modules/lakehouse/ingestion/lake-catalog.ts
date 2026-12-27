import type {
  CompanyId,
  LakeCatalog,
  LakeCatalogTable,
  LakeLayer,
  LakeTableName,
  LakeTableSummary,
  LakeTableView,
  PersonId,
} from '@conexus/contracts'
import { getLakeTable, LAKE_LAYERS, listLakeCatalog } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { answer, serve } from '../../../infra/http/http.ts'
import type { IdentityPorts, LakeReach } from '../../../platform/identity/index.ts'
import { reachesTable } from '../../../platform/identity/index.ts'
import { foldersOf, madeTimesOf, seenBy } from './lake-folders.ts'
import type { createLakeList } from './lake-list.ts'
import { lastWritesOf } from './lake-marked.ts'

/** A `silver` or `gold` table as the catalog lists it; the treatment owns it, given by the Hub's start. */
type TreatedCatalogTable = LakeCatalogTable & Readonly<{ layer: Exclude<LakeLayer, 'bronze'> }>

export type TreatedCatalog = (
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
) => Promise<readonly TreatedCatalogTable[]>

/** One `silver` or `gold` table with its columns, size and creation; null when there is none. */
export type TreatedTableFacts = (
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
  layer: Exclude<LakeLayer, 'bronze'>,
  name: LakeTableName,
) => Promise<LakeTableView | null>

function bronzeRow(table: LakeTableSummary, writes: ReadonlyMap<string, Date>): LakeCatalogTable {
  return {
    layer: 'bronze',
    name: table.name,
    label: table.label,
    description: table.description,
    rows: table.rows,
    freshness: table.lastRun === null ? { kind: 'NONE' } : { kind: 'COPY', run: table.lastRun },
    writtenAt: writes.get(table.id)?.toISOString() ?? null,
    connection: table.connection,
    next: table.next,
  }
}

/** A table outside the person's reach and one that does not exist answer the same (S10). */
function noTable(): Failure {
  return new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
}

type Deps = Readonly<{
  identity: Pick<IdentityPorts, 'readAs' | 'mayReadLake'>
  treatedCatalog: TreatedCatalog
  treatedTable: TreatedTableFacts
  copied: ReturnType<typeof createLakeList>['tables']
}>

/** Every layer's folders the person sees, the names' and the made ones, and when each was made. */
async function foldersSeen(
  tx: ReadTx,
  reach: LakeReach,
  lake: readonly Pick<LakeCatalog['tables'][number], 'layer' | 'name'>[],
): Promise<LakeCatalog['folders']> {
  const folders: LakeCatalog['folders'] = []
  for (const layer of LAKE_LAYERS) {
    const names = lake.filter((table) => table.layer === layer).map((table) => table.name)
    const made = await foldersOf(tx, layer, names)
    const times = await madeTimesOf(tx, layer)
    folders.push(
      ...seenBy(reach, layer, { names, folders: made }).map(({ path }) => ({
        layer,
        path,
        createdAt: times.get(path)?.toISOString() ?? null,
      })),
    )
  }
  return folders
}

/**
 * The lake the person reads, in one answer: the three layers' tables and folders, with their
 * freshness. Bronze comes from the copies' own list, which keeps what the person was granted; Prata
 * and Ouro are cut by the same reach the reads of the lake use (C26). Nothing of a treatment is
 * carried: its SQL, versions and tests stay with whoever reads treatments.
 */
export function createLakeCatalog(deps: Deps) {
  async function catalog(person: PersonId, companyId: CompanyId): Promise<LakeCatalog> {
    const copied = await deps.copied({ person, companyId }, () => false)
    return deps.identity.readAs(
      { personId: person, companyId },
      'readConnections',
      async (tx, proof) => {
        const writes = await lastWritesOf(tx)
        const bronze = copied.map((table) => bronzeRow(table, writes))
        const reach = await deps.identity.mayReadLake(tx, proof)
        const treated = await deps.treatedCatalog(tx, companyId, proof.may('readTreatment'))
        const tables = [
          ...bronze,
          ...treated.filter((table) => reachesTable(reach, table.layer, table.name)),
        ]
        const folders = await foldersSeen(tx, reach, [...bronze, ...treated])
        return { folders, tables }
      },
    )
  }

  /** A `bronze` table is found among the copies the person reads; the rest by the reach (C26). */
  async function table(
    person: PersonId,
    companyId: CompanyId,
    layer: LakeLayer,
    name: LakeTableName,
  ): Promise<LakeTableView> {
    if (layer === 'bronze') {
      const copied = await deps.copied({ person, companyId }, (each) => each === name)
      const found = copied.find((each) => each.name === name)
      if (found === undefined) throw noTable()
      const { columns, bytes, created } = found
      const writes = await deps.identity.readAs(
        { personId: person, companyId },
        'readConnections',
        (tx) => lastWritesOf(tx),
      )
      return { ...bronzeRow(found, writes), columns, bytes, created, treating: false }
    }
    return deps.identity.readAs(
      { personId: person, companyId },
      'readConnections',
      async (tx, proof) => {
        const reach = await deps.identity.mayReadLake(tx, proof)
        if (!reachesTable(reach, layer, name)) throw noTable()
        const readsAll = proof.may('readTreatment')
        const found = await deps.treatedTable(tx, companyId, readsAll, layer, name)
        if (found === null) throw noTable()
        return found
      },
    )
  }

  function routes(app: FastifyInstance) {
    serve(app, listLakeCatalog, async ({ person, params }) =>
      answer(await catalog(person.id, params.companyId)),
    )
    serve(app, getLakeTable, async ({ person, params }) =>
      answer(await table(person.id, params.companyId, params.layer, params.table)),
    )
  }

  return Object.freeze({ routes })
}
