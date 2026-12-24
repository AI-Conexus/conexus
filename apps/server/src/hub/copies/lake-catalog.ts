import type {
  CompanyId,
  LakeCatalog,
  LakeCatalogTable,
  LakeLayer,
  PersonId,
} from '@conexus/hub-api'
import { LAKE_LAYERS, listLakeCatalog } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../platform/database.ts'
import { answer, serve } from '../../platform/http.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { reachesTable } from '../identity/public.ts'
import { foldersOf, seenBy } from './lake-folders.ts'
import type { createLakeList } from './lake-list.ts'

/** A `silver` or `gold` table as the catalog lists it; the treatment owns it, given by the Hub's start. */
type TreatedCatalogTable = LakeCatalogTable & Readonly<{ layer: Exclude<LakeLayer, 'bronze'> }>

export type TreatedCatalog = (
  tx: ReadTx,
  companyId: CompanyId,
  readsTreatments: boolean,
) => Promise<readonly TreatedCatalogTable[]>

type Deps = Readonly<{
  identity: Pick<IdentityPorts, 'readAs' | 'mayReadLake'>
  treatedCatalog: TreatedCatalog
  copied: ReturnType<typeof createLakeList>['tables']
}>

/**
 * The lake the person reads, in one answer: the three layers' tables and folders, with their
 * freshness. Bronze comes from the copies' own list, which keeps what the person was granted; Prata
 * and Ouro are cut by the same reach the reads of the lake use (C26). Nothing of a treatment is
 * carried: its SQL, versions and tests stay with whoever reads treatments.
 */
export function createLakeCatalog(deps: Deps) {
  async function catalog(person: PersonId, companyId: CompanyId): Promise<LakeCatalog> {
    const copied = await deps.copied({ person, companyId })
    const bronze = copied.map(
      (table): LakeCatalogTable => ({
        layer: 'bronze',
        name: table.name,
        label: table.label,
        description: table.description,
        rows: table.rows,
        freshness: table.lastRun === null ? { kind: 'NONE' } : { kind: 'COPY', run: table.lastRun },
        connection: table.connection,
        next: table.next,
      }),
    )
    return deps.identity.readAs(
      { personId: person, companyId },
      'readConnections',
      async (tx, proof) => {
        const reach = await deps.identity.mayReadLake(tx, proof)
        const treated = await deps.treatedCatalog(tx, companyId, proof.may('readTreatment'))
        const tables = [
          ...bronze,
          ...treated.filter((table) => reachesTable(reach, table.layer, table.name)),
        ]
        const folders: LakeCatalog['folders'] = []
        for (const layer of LAKE_LAYERS) {
          const names = (layer === 'bronze' ? bronze : treated)
            .filter((table) => table.layer === layer)
            .map((table) => table.name)
          const made = await foldersOf(tx, layer, names)
          folders.push(
            ...seenBy(reach, layer, { names, folders: made }).map(({ path }) => ({ layer, path })),
          )
        }
        return { folders, tables }
      },
    )
  }

  function routes(app: FastifyInstance) {
    serve(app, listLakeCatalog, async ({ person, params }) =>
      answer(await catalog(person.id, params.companyId)),
    )
  }

  return Object.freeze({ routes })
}
