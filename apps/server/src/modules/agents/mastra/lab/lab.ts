import type { PersonId } from '@conexus/contracts'
import {
  decideLabComparison,
  estimateLabComparison,
  getLabComparison,
  getLabCurrent,
  startLabComparison,
} from '@conexus/contracts'
import { Mastra } from '@mastra/core/mastra'
import { MastraCompositeStore } from '@mastra/core/storage'
import { ObservabilityStoragePostgresVNext, PostgresStore } from '@mastra/pg'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Config } from '../../../../infra/config/config.ts'
import type { Database, MastraPool } from '../../../../infra/database/database.ts'
import { databaseFailure } from '../../../../infra/database/database.ts'
import type { FailureLog } from '../../../../infra/failure.ts'
import { Failure, logFailure } from '../../../../infra/failure.ts'
import { answer, serve } from '../../../../infra/http/http.ts'
import type { IdentityPorts } from '../../../../platform/identity/index.ts'
import { companyChoices } from '../../model-accounts/index.ts'
import { HubLogger } from '../logger.ts'
import { mountMastra } from '../mount.ts'
import { observabilityOf } from '../observability.ts'
import { LAB_INSTRUCTIONS, LAB_MODEL, labModels } from './agent.ts'
import { createComparisons } from './comparisons.ts'
import { createDecide } from './decide.ts'
import type { CompanyDataOf } from './lake-port.ts'
import type { LabJudgeRecord } from './questions.ts'
import { labJudgeRecord, seedQuestions } from './questions.ts'
import { readComparison } from './read.ts'

const OPEN = [
  // The comparisons, a comparison's answers, and the trace of one of them.
  'GET /experiments',
  'GET /datasets/:datasetId/experiments/:experimentId/results',
  'GET /observability/traces/:traceId',
  'GET /datasets',
  'GET /datasets/:datasetId',
  'GET /datasets/:datasetId/items',
  'GET /datasets/:datasetId/items/:itemId',
] as const

type Deps = {
  mastraPool: MastraPool
  labPool?: MastraPool
  database: Database
  identity: IdentityPorts
  log: FailureLog
  config: Pick<Config, 'lab' | 'sealKeys' | 'version'>
  data: CompanyDataOf
  /** The marks and the judge's record; a test gives its own. */
  labJudgeRecord?: () => Promise<LabJudgeRecord>
}

/** The Lab's guard: the operator only. The read transaction closes before Mastra is called (D22). */
async function admit(deps: Deps, personId: PersonId): Promise<void> {
  const scope = { kind: 'OPERATOR', personId, companyId: null } as const
  await deps.database.read(scope, async (tx) => {
    await deps.identity.admitOperator({ tx, personId, action: 'operateLab' })
  })
}

async function admitOperator(deps: Deps, request: FastifyRequest) {
  const person = request.signedIn?.person
  if (person === undefined) throw new Failure('SESSION_REQUIRED')
  await admit(deps, person.id)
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
  const mastra = createLabMastra(deps.labPool ?? deps.mastraPool, deps.log)
  const comparisons = createComparisons({
    mastra,
    data: deps.data,
    log: deps.log,
    get lab() {
      return deps.config.lab
    },
    version: deps.config.version,
    models: (who, model) =>
      labModels(
        {
          ...{ database: deps.database, identity: deps.identity, log: deps.log },
          sealKeys: deps.config.sealKeys,
        },
        who,
        model,
      ),
    judgeRecord: deps.labJudgeRecord ?? labJudgeRecord,
  })
  const decide = createDecide(mastra, comparisons, deps.log)
  function operations(api: FastifyInstance): void {
    serve(api, getLabCurrent, async ({ person }) => {
      await admit(deps, person.id)
      const who = deps.config.lab
      if (!who) throw new Failure('LAB_NOT_CONFIGURED')
      const providers = await companyChoices(deps, who)
      return answer({ model: LAB_MODEL, instructions: LAB_INSTRUCTIONS, providers })
    })
    serve(api, estimateLabComparison, async ({ person, body }) => {
      await admit(deps, person.id)
      return answer(await comparisons.estimate(body))
    })
    serve(api, startLabComparison, async ({ person, body, attemptKey }) => {
      await admit(deps, person.id)
      const { maximumUsd, ...asked } = body
      return answer({ comparisonId: await comparisons.start(attemptKey, asked, maximumUsd) })
    })
    serve(api, getLabComparison, async ({ person, params }) => {
      await admit(deps, person.id)
      return answer(await readComparison(mastra, comparisons, params.comparisonId))
    })
    serve(api, decideLabComparison, async ({ person, params, body }) => {
      await admit(deps, person.id)
      const made = { ...body, by: person.name }
      return answer(await decide(params.comparisonId, made))
    })
  }
  return Object.freeze({
    routes: (api: FastifyInstance) => {
      operations(api)
      mountMastra(api, {
        mastra,
        prefix: '/api/lab/mastra',
        open: OPEN,
        guard: (request) => admitOperator(deps, request),
      })
    },
    /** Writes the traces still waiting in the exporter, before the pool closes. */
    flush: async () => {
      try {
        await mastra.observability.getDefaultInstance()?.flush()
      } catch (error) {
        logFailure(deps.log, databaseFailure(error))
      }
    },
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
