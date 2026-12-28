import { Mastra } from '@mastra/core/mastra'
import { MastraCompositeStore } from '@mastra/core/storage'
import { ObservabilityStoragePostgresVNext, PostgresStore } from '@mastra/pg'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database, MastraPool } from '../../../../infra/database/database.ts'
import { databaseFailure } from '../../../../infra/database/database.ts'
import type { FailureLog } from '../../../../infra/failure.ts'
import { Failure, logFailure } from '../../../../infra/failure.ts'
import type { IdentityPorts } from '../../../../platform/identity/index.ts'
import { HubLogger } from '../logger.ts'
import { mountMastra } from '../mount.ts'
import { observabilityOf } from '../observability.ts'
import { seedQuestions } from './seed.ts'

const OPEN = [
  'GET /datasets',
  'GET /datasets/:datasetId',
  'GET /datasets/:datasetId/items',
  'GET /datasets/:datasetId/items/:itemId',
] as const

type Deps = { labPool: MastraPool; database: Database; identity: IdentityPorts; log: FailureLog }

/** The Lab's guard: the operator only. The read transaction closes before Mastra is called (D22). */
async function admitOperator(deps: Deps, request: FastifyRequest) {
  const person = request.signedIn?.person
  if (person === undefined) throw new Failure('SESSION_REQUIRED')
  const scope = { kind: 'OPERATOR', personId: person.id, companyId: null } as const
  await deps.database.read(scope, async (tx) => {
    await deps.identity.admitOperator({ tx, personId: person.id, action: 'operateLab' })
  })
  return {}
}

/**
 * The Lab's own Mastra, apart from the Hub's, in schema `mastra_lab` (decision 0102). Its traces and token metrics
 * are stored there too, so a turn has a price; no prune drops them, since a comparison is read long after it ran.
 */
export function createLabMastra(pool: MastraPool, log: FailureLog): Mastra {
  const schemaName = 'mastra_lab'
  return new Mastra({
    storage: new MastraCompositeStore({
      id: 'conexus-lab',
      default: new PostgresStore({ id: 'conexus-lab-default', pool, schemaName }),
      domains: { observability: new ObservabilityStoragePostgresVNext({ pool, schemaName }) },
    }),
    logger: new HubLogger(log),
    observability: observabilityOf('conexus-lab'),
  })
}

export function createLab(deps: Deps) {
  const mastra = createLabMastra(deps.labPool, deps.log)
  return Object.freeze({
    routes: (api: FastifyInstance) =>
      mountMastra(api, {
        mastra,
        prefix: '/api/lab/mastra',
        open: OPEN,
        guard: (request) => admitOperator(deps, request),
      }),
    /** Writes the traces still waiting in the exporter, before the pool closes. */
    flush: async () => mastra.observability.getDefaultInstance()?.flush(),
    /** Never rejects: the next start tries again. */
    seed: async () => {
      try {
        const { added, unchanged } = await seedQuestions(mastra)
        deps.log.info({ added, unchanged }, 'LAB_SEEDED')
      } catch (error) {
        logFailure(deps.log, databaseFailure(error), {}, 'LAB_SEED_FAILED')
      }
    },
  })
}
