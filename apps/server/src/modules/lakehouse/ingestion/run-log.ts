import type { CompanyId, DataRun, DataRunLog, PersonId, RunLogLine } from '@conexus/contracts'
import {
  getDataRunLog,
  LakeRunId,
  listDataRuns,
  RunLogCode,
  TreatmentRunId,
} from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { TaskLogLine } from '../../../infra/aws/aws.ts'
import { TaskArn } from '../../../infra/aws/aws.ts'
import { Failure } from '../../../infra/failure.ts'
import { answer, serve } from '../../../infra/http/http.ts'
import { lakeOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import type { DayRunsDeps } from './lake-day-runs.ts'
import { lakeDayRunsOf, runAsSeen } from './lake-day-runs.ts'
import { COPY_TIMEZONE } from './lake-due.ts'
import { lakeRun } from './schema.ts'

export type RunLogDeps = DayRunsDeps & Pick<LakeCopyDeps, 'tasks'>
type Asked = Readonly<{
  person: PersonId
  companyId: CompanyId
  kind: DataRun['kind']
  runId: LakeRunId | TreatmentRunId
}>

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: COPY_TIMEZONE })

const Written = z.object({ event: RunLogCode }).catchall(z.unknown())
/** A name, a code or a count: never a sentence, which could quote a cell (S41). */
const Said = z.union([z.string().regex(/^[A-Za-z0-9_.,-]{1,200}$/), z.int()])
const FIELDS = [
  'table',
  'model',
  'schema',
  'area',
  'field',
  'error',
  'code',
  'tests',
  'outcome',
  'cause',
  'reason',
  'sqlstate',
]
/** The fields that name a table or a model, which only its readers may see. */
const NAMING = ['table', 'model']

/** A task's line with a known code; null for any other text. */
function writtenOf(message: string) {
  try {
    const line = Written.safeParse(JSON.parse(message))
    return line.success ? line.data : null
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

/** The swap names a table `layer.table`; the reader's names are `layer__table`. */
function isNamed(names: ReadonlySet<string>, value: unknown): boolean {
  return names.has(String(value).replace('.', '__'))
}

function lineOf(written: TaskLogLine, names: ReadonlySet<string> | null): RunLogLine[] {
  const line = writtenOf(written.message)
  if (line === null) return []
  const { event, ...said } = line
  if (names !== null && NAMING.some((key) => key in said && !isNamed(names, said[key]))) return []
  const fields: RunLogLine['fields'] = {}
  for (const [key, value] of Object.entries(said)) {
    const read = Said.safeParse(value)
    if (read.success && (FIELDS.includes(key) || typeof read.data === 'number'))
      fields[key] = read.data
  }
  return [{ at: new Date(written.at).toISOString(), code: event, fields }]
}

/** The run's start, task and company's AWS, in the reader's transaction. */
function keptOf(deps: RunLogDeps, asked: Asked) {
  const who = { personId: asked.person, companyId: asked.companyId }
  return deps.identity.readAs(who, 'readConnections', async (tx) => {
    const [kept] =
      asked.kind === 'copy'
        ? await tx
            .select({ startedAt: lakeRun.startedAt, task: lakeRun.taskArn })
            .from(lakeRun)
            .where(and(eq(lakeRun.companyId, asked.companyId), eq(lakeRun.id, asked.runId)))
        : [await deps.treatment().taskOf(tx, asked.companyId, asked.runId)]
    if (!kept) return null
    return { ...kept, lake: await lakeOf(tx, asked.companyId) }
  })
}

/**
 * What a run's task wrote, as the viewer reads the run: the known codes only, never a message.
 * A run the viewer does not see is the same not-found as one that is not there (S10).
 */
async function runLogOf(deps: RunLogDeps, asked: Asked): Promise<DataRunLog> {
  const kept = await keptOf(deps, asked)
  if (kept === null) throw new Failure('NOT_FOUND', { details: { reason: 'RUN' } })
  const day = DAY.format(kept.startedAt)
  const seen = await runAsSeen(
    deps,
    { person: asked.person, companyId: asked.companyId },
    { day, kind: asked.kind, runId: asked.runId },
  )
  if (seen === null) throw new Failure('NOT_FOUND', { details: { reason: 'RUN' } })
  if (kept.task === null || kept.lake === null) return { kind: 'UNAVAILABLE' }
  const written = await deps.tasks.log(kept.lake.where, TaskArn.parse(kept.task))
  if (written.kind !== 'DONE') return { kind: 'UNAVAILABLE' }
  return { kind: 'LINES', lines: written.value.flatMap((line) => lineOf(line, seen.names)) }
}

/** The routes of the company's runs: a day's list and one run's log. */
export function serveDataRuns(app: FastifyInstance, deps: RunLogDeps) {
  serve(app, listDataRuns, async ({ person, params, query }) =>
    answer(await lakeDayRunsOf(deps, { person: person.id, ...params }, query.day)),
  )
  serve(app, getDataRunLog, async ({ person, params }) => {
    const { kind, runId } = params
    const id = kind === 'copy' ? LakeRunId.parse(runId) : TreatmentRunId.parse(runId)
    return answer(await runLogOf(deps, { ...params, person: person.id, runId: id }))
  })
}
