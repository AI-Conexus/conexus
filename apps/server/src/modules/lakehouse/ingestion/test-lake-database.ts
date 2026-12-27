import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { LakeRunFailureCode, LakeRunId } from '@conexus/contracts'
import {
  CompanyId,
  ConnectionId,
  LakeRunId as LakeRunIdSchema,
  SourceTableId,
} from '@conexus/contracts'
import { createAws, LakeId } from '../../../infra/aws/aws.ts'
import { testAws } from '../../../infra/aws/test-aws.ts'
import { awsServer } from '../../../infra/aws/test-aws-server.ts'
import { fakeBridges } from '../../../infra/cloudflare/test-cloudflare-bridges.ts'
import { plantCompany } from '../../../platform/identity/test-library.ts'
import { silent } from '../../../testing/test-database.ts'
import { ANA_OWNER, call, hubWithLog, personOn, post } from '../../../testing/test-hub.ts'
import type { Discovered } from '../../connectors/index.ts'
import { NAMES, PASSWORD_SENTINEL } from '../../connectors/test-database-connections.ts'
import { companyScope } from './lake-close.ts'
import { plantLake, TEST_LAKE } from './test-lake-run.ts'

type Ending =
  | Readonly<{ kind: 'COMPLETE'; tables: readonly Discovered[] }>
  | Readonly<{ kind: 'ERROR'; code: LakeRunFailureCode }>

/** The company's lake, planted with its stack, so that the Hub reads it as ready. */
async function readyLake(hub: Awaited<ReturnType<typeof hubWithLog>>, companyId: CompanyId) {
  await plantLake(hub, companyId, hub.config.aws)
  const { account, region, templateVersion } = hub.config.aws
  const { stacks } = createAws({ config: hub.config, log: silent })
  const at = { company: companyId, account, region }
  const stack = await stacks.create(at, { id: LakeId.parse(TEST_LAKE), template: templateVersion })
  assert.ok(stack.kind === 'DONE')
  // The double answers a new stack as in progress once, then as ready.
  await stacks.status(at, stack.value)
}

/** A database connection, through the bridge unless said otherwise, on a Hub whose AWS is the double and whose lake is ready. */
export async function discovering(t: TestContext, reach: 'CLOUDFLARE' | 'DIRECT' = 'CLOUDFLARE') {
  const aws = await awsServer(t)
  const cloudflare = await fakeBridges(t)
  const hub = await hubWithLog(
    t,
    (config) => ({ ...config, aws: testAws(aws.endpoint.href, aws.credentialsFile) }),
    {
      // The stacks of the served double, where the lake's stack is created below.
      outside: (config, log) => ({
        bridges: cloudflare.bridges,
        lakeStacks: createAws({ config, log }).stacks,
      }),
      lookup4: async (host) => NAMES[host] ?? [],
    },
  )
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id))
  await readyLake(hub, companyId)
  const base = `/api/companies/${companyId}/connections`
  const made = await post(hub, ana, base, {
    connector: 'postgresql',
    name: 'Banco',
    reach,
    credential: {
      host: reach === 'DIRECT' ? 'db.exemplo.test' : '10.0.0.5',
      port: '5432',
      database: 'vendas',
      user: 'leitor',
      password: PASSWORD_SENTINEL,
    },
  })
  assert.equal(made.statusCode, 201, made.body)
  const id = ConnectionId.parse(Object(made.json()).connection.id)
  function discover() {
    return post(hub, ana, `${base}/${id}/discover`, {})
  }
  function rows(statement: string, values: unknown[] = []) {
    return hub.test.asOwner(statement, values)
  }
  function rounds() {
    return rows(
      'select id, discovery, code, outcome from copies.lake_run where connection_id = $1 order by started_at',
      [id],
    )
  }
  async function detail() {
    const read = await call(hub, ana, 'GET', `${base}/${id}`)
    return Object(read.json()).connection
  }
  async function started() {
    const answer = await discover()
    assert.equal(answer.statusCode, 202, answer.body)
    const all = await rounds()
    return LakeRunIdSchema.parse(Object(all.at(-1)).id)
  }
  function ended(run: LakeRunId, end: Ending, cause: 'RESULT' | 'SWEEP' = 'RESULT') {
    return hub.lakeRuns.closeLakeRun(companyScope(companyId), {
      run,
      end:
        end.kind === 'COMPLETE'
          ? { kind: 'COMPLETE' }
          : { kind: 'ERROR', code: end.code, table: null, system: null },
      tables: [],
      ...(end.kind === 'COMPLETE' ? { discovered: end.tables } : {}),
      cause,
    })
  }
  return {
    ...{ hub, aws, ana, base, id, discover, rows, rounds, detail, started, ended, companyId },
    password: PASSWORD_SENTINEL,
  }
}

export function table(name: string, key: readonly string[], source = `public__${name}`) {
  return { schema: 'public', table: name, source: SourceTableId.parse(source), key }
}
export const VENDAS = table('vendas', ['id'])
export const LOG = table('log', [])
export const TABLES = [
  VENDAS,
  LOG,
  { schema: 'public', table: 'Itens Pedido', source: null, key: [] },
]

export async function discovered(t: Parameters<typeof discovering>[0]) {
  const on = await discovering(t)
  await on.ended(await on.started(), { kind: 'COMPLETE', tables: TABLES })
  const lake = `${on.base}/${on.id}/lake-tables`
  async function read() {
    return Object((await call(on.hub, on.ana, 'GET', lake)).json())
  }
  async function mark(sources: readonly string[]) {
    const { saved } = await read()
    const set = {
      tables: sources.map((source) => ({
        source,
        name: `postgresql__${source.replace('__', '_')}`,
      })),
      interval: '24h',
      startDate: null,
      fullRead: 'WEEKLY',
    }
    return call(on.hub, on.ana, 'PUT', `${on.base}/${on.id}/lake-copy`, { from: saved, set })
  }
  async function finish() {
    await on.rows(
      `update copies.lake_run set ended_at = now(), outcome = 'COMPLETE', parameter_left = false where ended_at is null`,
    )
  }
  return { ...on, read, mark, finish }
}

/** A copy of one table with its round open. */
export async function copying(t: Parameters<typeof discovering>[0]) {
  const on = await discovered(t)
  assert.equal((await on.mark(['public__vendas'])).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const run = LakeRunIdSchema.parse(Object((await on.rounds()).at(-1)).id)
  return { ...on, run }
}
