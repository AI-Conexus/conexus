import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { ConnectionId, LakeRunMachine } from '@conexus/contracts'
import {
  CompanyId as CompanyIdSchema,
  ConnectionId as ConnectionIdSchema,
  LakeRunId,
  LakeTableName,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { z } from 'zod'
import type { CopyTasks, LakeReads, LakeStacks, LakeTables, Where } from '../../../infra/aws/aws.ts'
import { createAws, LakeId } from '../../../infra/aws/aws.ts'
import { testAws } from '../../../infra/aws/test-aws.ts'
import { awsServer } from '../../../infra/aws/test-aws-server.ts'
import { TemplateVersion } from '../../../infra/config/aws.ts'
import { MailApiUrl } from '../../../infra/config/config.ts'
import { memberOn, plantCompany } from '../../../platform/identity/test-library.ts'
import { silent } from '../../../testing/test-database.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { ANA_OWNER, call, hubWithLog, personOn, post } from '../../../testing/test-hub.ts'
import type { Connector } from '../../connectors/index.ts'
import { appsOf, linkSankhya } from '../../connectors/test-connections.ts'
import { sankhyaFake } from '../../connectors/test-copy-source.ts'
import type { StartClock } from '../orchestration/index.ts'
import { CopyTaskSpec } from './index.ts'
import { companyScope } from './lake-close.ts'
import { TEST_LAKE } from './test-lake-run.ts'

/** A recipe of the lake older than the image's, for a test of the set that still treats (F15). */
export const EARLIER_TEMPLATE = TemplateVersion.parse('a'.repeat(64))

type Options = {
  /** The Hub's clock, for "today" in the date's check; a function lets a test move it. */
  now?: Date | (() => Date)
  /** The stack port the Hub reads the lake with, given the real one on the double. */
  stacks?: (real: LakeStacks) => LakeStacks
  /** The tables port the Hub drops with, given the real one on the double. */
  tables?: (real: LakeTables) => LakeTables
  /** The tasks port the Hub stops with, given the real one on the double. */
  tasks?: (real: CopyTasks) => CopyTasks
  /** The database pool's timings a test shortens (`createTestDatabase`). */
  timings?: { readDeadlineMs: number }
  /** A company with no lake row. */
  noLake?: boolean
  /** The clock a disconnection waits for its task's stop on. */
  stopWait?: StartClock
  /** The clock the start's pass over the left parameters paces itself on. */
  startPace?: StartClock
  /** The lake's reads, so a test reads the engine's recorded answers. */
  lakeReads?: LakeReads
  catalog?: readonly Connector[]
  /** One OAuth connector also served by its double, with the double's app. */
  oauth?: Readonly<{ id: string; origin: string; app: Parameters<typeof appsOf>[1] }>
  /** Earlier recipes whose lakes still treat, as `TREATABLE_BEFORE` lists them (card F15). */
  treatableBefore?: readonly TemplateVersion[]
  /** The mail provider's double the Hub sends to (`mailServer`), for a test that reads the e-mails. */
  mailUrl?: string
}

type Double = Awaited<ReturnType<typeof awsServer>>

function awsOf(double: Double, options: Options) {
  const aws = testAws(double.endpoint.href, double.credentialsFile)
  const before = options.treatableBefore ?? []
  return { ...aws, treatable: new Set([...aws.treatable, ...before]) }
}

function hubOf(t: TestContext, doubles: { aws: Double; origin: string }, options: Options) {
  const { now, oauth } = options
  return hubWithLog(
    t,
    (config) => ({
      ...config,
      connectorOrigins: new Map([
        ['sankhya', doubles.origin],
        ...(oauth === undefined ? [] : [[oauth.id, oauth.origin] as const]),
      ]),
      ...(oauth === undefined ? {} : { connectorApps: appsOf(oauth.id, oauth.app) }),
      aws: awsOf(doubles.aws, options),
      ...(options.mailUrl === undefined ? {} : { mailApiUrl: MailApiUrl.parse(options.mailUrl) }),
    }),
    {
      ...(now === undefined ? {} : { now: typeof now === 'function' ? now : () => now }),
      ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
      ...(options.timings === undefined ? {} : { timings: options.timings }),
      outside: (config, log) => {
        const real = createAws({ config, log })
        return {
          lakeStacks: options.stacks?.(real.stacks) ?? real.stacks,
          copyTasks: options.tasks?.(real.tasks) ?? real.tasks,
          copyQueue: real.queue,
          lakeTables: options.tables?.(real.tables) ?? real.tables,
          ...(options.stopWait === undefined ? {} : { copyStopWait: options.stopWait }),
          ...(options.startPace === undefined ? {} : { copyStartPace: options.startPace }),
          ...(options.lakeReads === undefined ? {} : { lakeReads: options.lakeReads }),
        }
      },
    },
  )
}

type Hub = Awaited<ReturnType<typeof hubOf>>

const NEVER_SAVED = { tables: [], interval: null, startDate: null, fullRead: null }

async function plantLake(hub: Hub, where: Where) {
  const real = createAws({ config: hub.config, log: silent })
  const created = await real.stacks.create(where, {
    id: LakeId.parse(TEST_LAKE),
    template: hub.config.aws.templateVersion,
  })
  assert.equal(created.kind, 'DONE')
  if (created.kind !== 'DONE') return undefined
  for (let read = 0; read < 2; read += 1) await real.stacks.status(where, created.value)
  const { account, region, templateVersion } = hub.config.aws
  await hub.test.asOwner(
    `insert into lake.company_lake (company_id, lake_id, state, account, region, template, stack_id, since)
     values ($1, $2, 'ready', $3, $4, $5, $6, now())`,
    [where.company, TEST_LAKE, account, region, templateVersion, created.value],
  )
  return { stack: created.value, stacks: real.stacks }
}

function urlsOf(base: string, connection: string) {
  return {
    list: `${base}/${connection}/lake-tables`,
    copy: `${base}/${connection}/lake-copy`,
    run: `${base}/${connection}/lake-copy/run`,
  }
}

/**
 * Empresa Teste on a Hub whose Sankhya is the kit's double and whose AWS is the double of recorded
 * answers (T29), its lake ready with a stack the double holds; the copy's routes of a connection
 * called as a person does.
 */
export async function lakeCopyOn(t: TestContext, options: Options = {}) {
  const aws = await awsServer(t)
  const fake = sankhyaFake()
  const served = await fake.serve()
  t.after(() => served.close())
  const hub = await hubOf(t, { aws, origin: served.origin }, options)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyIdSchema.parse(await plantCompany(hub.test, ana.id))
  const { config } = hub
  const where = { company: companyId, account: config.aws.account, region: config.aws.region }
  const lake = options.noLake === true ? undefined : await plantLake(hub, where)
  const base = `/api/companies/${companyId}/connections`

  /** A Sankhya connection, named, with no copy. */
  async function linked(name = 'Matriz'): Promise<ConnectionId> {
    const made = await linkSankhya(hub, ana, base, fake.credential, undefined, name)
    assert.equal(made.statusCode, 201, made.body)
    return ConnectionIdSchema.parse(Object(made.json()).connection.id)
  }
  /** The body a screen that just read the copy sends for `wanted`: each named part as seen and as wanted. */
  async function fromSaved(connection: string, wanted: object) {
    const read = await call(hub, ana, 'GET', urlsOf(base, connection).list)
    const saved =
      read.statusCode === 200 ? LakeTablesOfConnection.parse(read.json()).saved : NEVER_SAVED
    const from = Object.fromEntries(Object.keys(wanted).map((part) => [part, Object(saved)[part]]))
    return { from, set: wanted }
  }
  /** "Atualizar lista", waited to its end: the dictionary is read from the source and kept. */
  async function readDictionary(connection: string) {
    const list = urlsOf(base, connection).list
    const asked = await post(hub, ana, `${list}/refresh`, {})
    assert.equal(asked.statusCode, 202, asked.body)
    for (;;) {
      const read = LakeTablesOfConnection.parse((await call(hub, ana, 'GET', list)).json())
      if (read.dictionary?.reading !== true) return read
      await sleep(20)
    }
  }
  return {
    ...{ hub, aws, ana, companyId, config, linked, base, where, fromSaved, readDictionary },
    ...{ stack: lake?.stack, stacks: lake?.stacks },
    fake,
    served,
    at: companyScope(companyId),
    /** Another member of the company, at a role. */
    member: (name: string, role: string) =>
      memberOn(hub, companyId, { name, email: `${name.toLowerCase()}@example.test` }, role),
    get: (connection: string, who: Person = ana) =>
      call(hub, who, 'GET', urlsOf(base, connection).list),
    /** Saves the parts named in `wanted`, from the copy as it stands now. */
    put: async (connection: string, wanted: object, who: Person = ana) =>
      call(hub, who, 'PUT', urlsOf(base, connection).copy, await fromSaved(connection, wanted)),
    /** Sends a body as it is, for a screen that read before someone else saved. */
    send: (connection: string, body: object, who: Person = ana) =>
      call(hub, who, 'PUT', urlsOf(base, connection).copy, body),
    run: (connection: string, body: object = {}, who: Person = ana) =>
      post(hub, who, urlsOf(base, connection).run, body),
    rows: (statement: string, values: unknown[] = []) => hub.test.asOwner(statement, values),
    /** The answer, parsed as the contract states it. */
    viewOf: (response: { statusCode: number; body: string; json(): unknown }) => {
      assert.equal(response.statusCode, 200, response.body)
      return LakeTablesOfConnection.parse(response.json())
    },
  }
}

export type LakeCopyOn = Awaited<ReturnType<typeof lakeCopyOn>>

export const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas' }
export const PARCEIROS = { source: 'TGFPAR', name: 'sankhya__parceiros' }
export const PRODUTOS = { source: 'TGFPRO', name: 'sankhya__produtos' }
/** The list of what Sankhya deleted from "Notas e pedidos": a copy that keeps `NOTAS` keeps it. */
export const EXCLUIDAS = { source: 'TGFCAB_EXC', name: 'sankhya__notas_excluidas' }
export const DAILY = { interval: '24h', startDate: null }

export function runsOf(on: LakeCopyOn, connection: string) {
  return on.rows(
    `select id, whole, task_arn from copies.lake_run where connection_id = $1 order by started_at`,
    [connection],
  )
}

/** The copy's next scheduled time, or null: under MANUAL, or with no copy. */
export async function nextDueOf(on: LakeCopyOn, connection: string): Promise<Date | null> {
  const [row] = await on.rows(`select next_due_at from copies.lake_copy where connection_id = $1`, [
    connection,
  ])
  return z
    .date()
    .nullable()
    .parse(row?.next_due_at ?? null)
}

export function specOf(on: LakeCopyOn, run: unknown) {
  const value = on.aws.parameter(`/conexus/copia/${on.companyId}/${String(run)}`)
  assert.ok(value !== undefined, 'the round has its parameter')
  return CopyTaskSpec.parse(JSON.parse(value))
}

export function wholeOf(on: LakeCopyOn, run: unknown) {
  return Object.fromEntries(specOf(on, run).tables.map((table) => [table.name, table.whole]))
}

export async function counts(on: LakeCopyOn) {
  const [row] = await on.rows(
    `select (select count(*) from copies.lake_copy)::int as copies,
            (select count(*) from copies.lake_table)::int as tables,
            (select count(*) from copies.lake_run)::int as runs`,
  )
  return { ...row, parameters: on.aws.parameters().length }
}

/** The one round of a connection, closed as the task's result would, so its tables are no first load. */
export async function finished(
  on: LakeCopyOn,
  connection: string,
  names: readonly string[],
  machine?: LakeRunMachine,
  /** The size each table's result carries; left out, the result has none (an older image). */
  bytes?: number | null,
) {
  await on.hub.lakeRuns.idle()
  const [run] = (await runsOf(on, connection)).slice(-1)
  assert.ok(run !== undefined)
  await on.hub.lakeRuns.closeLakeRun(on.at, {
    run: LakeRunId.parse(run.id),
    end: { kind: 'COMPLETE' },
    tables: names.map((name) => ({
      name: LakeTableName.parse(name),
      read: 3,
      written: 3,
      rounded: 0,
      rows: 3,
      whole: true,
      ...(bytes === undefined ? {} : { bytes }),
    })),
    cause: 'RESULT',
    machine,
  })
  await on.hub.treatment.idle()
}

export const NOTAS_E_PARCEIROS = [
  'sankhya__notas',
  'sankhya__notas_excluidas',
  'sankhya__parceiros',
]
/** Whether each table of `NOTAS_E_PARCEIROS` is read whole, with this answer for the notes. */
export function wholeWith(notas: boolean) {
  return { sankhya__notas: notas, sankhya__notas_excluidas: true, sankhya__parceiros: true }
}

export async function openRound(on: LakeCopyOn) {
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const [round] = await runsOf(on, connection)
  const [task] = on.aws.tasks()
  assert.ok(round !== undefined && task !== undefined, 'the round is open with its task')
  return { connection, run: LakeRunId.parse(round.id), arn: task.arn }
}

export async function rowOf(on: LakeCopyOn, run: string) {
  const [row] = await on.rows(
    `select outcome, code, system_message, stopped_by from copies.lake_run where id = $1`,
    [run],
  )
  return row
}
