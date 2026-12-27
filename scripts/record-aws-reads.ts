// `pnpm run record-aws reads` records the Athena answers of the lake's reads
// (`apps/server/src/infra/aws/aws-athena.ts`, card #1647): StartQueryExecution, GetQueryExecution,
// GetQueryResults and StopQueryExecution, each called as a reader session entered as the Hub enters
// it: the Hub's session tagged with the company and the lake, then the lake's reader role with the
// company, the person and the session policy of the person's reach.
//
// It needs a throwaway lake made from the recipe in the test account (profile `conexus-teste`) with
// invented tables (`concedida` and `retida` in `bronze` and in `silver`, `grande` in `bronze` with
// 250 rows). The policy reaches `concedida` and `grande` only. It names the lake by RECORD_LAKE,
// RECORD_COMPANY, RECORD_PERSON, RECORD_HUB_ROLE and RECORD_ACCOUNT. It makes nothing in the lake:
// every query it starts reads, and the one it stops is a read.
import { setTimeout as sleep } from 'node:timers/promises'
import type { GetQueryExecutionCommandOutput } from '@aws-sdk/client-athena'
import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
} from '@aws-sdk/client-athena'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { LakeTableName } from '@conexus/contracts'
import { z } from 'zod'
import { athenaCatalogName, LakeId, workgroupName } from '../apps/server/src/infra/aws/aws-names.ts'
import { policyOf } from '../apps/server/src/infra/aws/aws-reader.ts'
import type { Captured, World } from './record-aws-wire.ts'
import { CapturingHandler, Inventor, keep, recorded } from './record-aws-wire.ts'

const Environment = z.object({
  AWS_PROFILE: z.literal('conexus-teste'),
  AWS_REGION: z.literal('us-east-2'),
  RECORD_ACCOUNT: z.string().regex(/^\d{12}$/),
  RECORD_LAKE: z.string().regex(/^[a-z0-9]{12}$/),
  RECORD_COMPANY: z.string().regex(/^[A-Za-z0-9]{32}$/),
  RECORD_PERSON: z.string().min(1),
  RECORD_HUB_ROLE: z.string().min(1),
})
type Lake = z.infer<typeof Environment>

type Recorder = Readonly<{
  world: Pick<World, 'handler' | 'inventor' | 'recordedAt'>
  athena: AthenaClient
  lake: Lake
}>

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED'])
const GRANTED = 'concedida'
const WITHHELD = 'retida'
const MISSING = 'ausente'

function reachedPolicy(): string {
  const policy = policyOf(
    (
      [
        ['bronze', GRANTED],
        ['bronze', 'grande'],
        ['silver', GRANTED],
      ] as const
    ).map(([layer, name]) => ({ kind: 'TABLE', layer, name: LakeTableName.parse(name) })),
  )
  if (policy.kind !== 'FITS') throw new Error('the policy does not fit')
  return policy.text
}

function startOf(lake: Lake, sql: string) {
  const id = LakeId.parse(lake.RECORD_LAKE)
  return new StartQueryExecutionCommand({
    QueryString: sql,
    WorkGroup: workgroupName(id),
    QueryExecutionContext: { Catalog: athenaCatalogName(id), Database: 'bronze' },
  })
}

function call(api: string) {
  return { service: 'athena' as const, api }
}

/** The probes of EST M3 (#1647), each with `X` the table it asks of. */
function probes(lake: Lake): readonly (readonly [string, (table: string) => string])[] {
  const catalog = `"s3tablescatalog/conexus-${lake.RECORD_LAKE}"`
  return [
    ['select', (x) => `select * from ${x} limit 1`],
    ['describe', (x) => `describe ${x}`],
    ['show-columns', (x) => `show columns from ${x}`],
    ['show-create', (x) => `show create table ${x}`],
    ['explain', (x) => `explain select * from ${x}`],
    ['snapshots', (x) => `select * from "${x}$snapshots"`],
    ['files', (x) => `select * from "${x}$files"`],
    ['history', (x) => `select * from "${x}$history"`],
    ['partitions', (x) => `select * from "${x}$partitions"`],
    [
      'information-schema',
      (x) => `select * from information_schema.columns where table_name='${x}'`,
    ],
    ['with', (x) => `with ${x} as (select 1 a) select * from ${x}`],
    ['current', (x) => `select * from bronze.${x}`],
    ['qualificada', (x) => `select * from ${catalog}.silver.${x}`],
  ]
}

function terminalOf(state: GetQueryExecutionCommandOutput): boolean {
  return TERMINAL.has(state.QueryExecution?.Status?.State ?? '')
}

type Started = { id: string } | { refused: unknown }

/** Starts a read; a refusal is kept under `refused`, and an answer that went through under `accepted`. */
async function started(
  { world, athena, lake }: Recorder,
  sql: string,
  names: Readonly<{ refused: string | null; accepted?: string }>,
) {
  const answer = await recorded(world, null, call('StartQueryExecution'), () =>
    athena.send(startOf(lake, sql)),
  )
  if (!answer.ok) {
    if (names.refused !== null) keep(world, names.refused, call('StartQueryExecution'))
    return { refused: answer.error } satisfies Started
  }
  if (names.accepted !== undefined) keep(world, names.accepted, call('StartQueryExecution'))
  const id = answer.value.QueryExecutionId
  if (id === undefined) throw new Error('no query id')
  return { id } satisfies Started
}

/** Looks at the query until it ends and keeps its end under `end`, and the first look that found it running under `running`. */
async function ended(
  { world, athena }: Recorder,
  id: string,
  names: Readonly<{ end: string | null; running?: string }>,
) {
  let seenRunning = false
  for (;;) {
    const look = await recorded(
      world,
      (value: GetQueryExecutionCommandOutput) => {
        if (terminalOf(value)) return names.end
        if (names.running !== undefined && !seenRunning) {
          seenRunning = true
          return names.running
        }
        return null
      },
      call('GetQueryExecution'),
      () => athena.send(new GetQueryExecutionCommand({ QueryExecutionId: id })),
    )
    if (!look.ok) throw look.error
    if (terminalOf(look.value)) return look.value
    await sleep(250)
  }
}

/** One read through to its rows: the start, the end, and the results of one that succeeded. */
async function readOf(
  recorder: Recorder,
  sql: string,
  name: string,
  more: Readonly<{ running?: string; start?: string }> = {},
) {
  const start = await started(recorder, sql, { refused: more.start ?? `${name}-inicio` })
  if ('refused' in start) return 'START_REFUSED'
  const end = await ended(recorder, start.id, { end: `${name}-execucao`, running: more.running })
  const state = end.QueryExecution?.Status?.State
  if (state !== 'SUCCEEDED') return state
  const { world, athena } = recorder
  await recorded(world, `${name}-resultado`, call('GetQueryResults'), () =>
    athena.send(new GetQueryResultsCommand({ QueryExecutionId: start.id, MaxResults: 202 })),
  )
  return state
}

/** A refused start keeps its refusal under the name; the start that went through is the same for every read. */
async function probeEach(recorder: Recorder) {
  for (const [probe, sqlOf] of probes(recorder.lake)) {
    for (const table of [GRANTED, WITHHELD, MISSING]) {
      const name = `athena-${probe}-${table}`
      const outcome = await readOf(recorder, sqlOf(table), name)
      console.log(name, outcome)
    }
  }
  for (const [probe, sql] of [
    ['show-tables', 'show tables'],
    [
      'information-schema-tables',
      "select table_name from information_schema.tables where table_schema = 'bronze'",
    ],
  ] as const)
    console.log(probe, await readOf(recorder, sql, `athena-${probe}`))
}

/** The reads a table of the Hub makes: 3 rows, 200 rows (no more), 201 (more), and the ends the Hub maps. */
async function readsOfTheHub(recorder: Recorder) {
  const list = [
    ['athena-leitura-3', `select * from "${GRANTED}" limit 201`],
    ['athena-leitura-200', 'select * from "grande" limit 200'],
    ['athena-leitura-201', 'select * from "grande" limit 201'],
  ] as const
  for (const [name, sql] of list) console.log(name, await readOf(recorder, sql, name))
  console.log(
    'athena-inicio',
    await started(recorder, `select * from "${GRANTED}" limit 201`, {
      ...{ refused: null, accepted: 'athena-inicio' },
    }),
  )
  await readOf(recorder, `select * from "${GRANTED}" limit 201`, 'athena-andamento', {
    running: 'athena-execucao-andamento',
  })
  console.log(
    'athena-sintaxe',
    await readOf(recorder, 'select syntax error here', 'athena-sintaxe'),
  )
  console.log(
    'athena-coluna',
    await readOf(recorder, `select nope from ${GRANTED}`, 'athena-coluna'),
  )
  const catalogName = `s3tablescatalog/conexus-${recorder.lake.RECORD_LAKE}`
  console.log(
    'athena-historia',
    await readOf(
      recorder,
      `select * from "${catalogName}".bronze.${GRANTED} for timestamp as of timestamp '2020-01-01 00:00:00 UTC'`,
      'athena-historia',
    ),
  )
  console.log('athena-escrita', await readOf(recorder, `drop table ${GRANTED}`, 'athena-escrita'))
}

/** A stop of a read that has not ended, the end it leaves, and a stop of one the service does not know. */
async function readsOfStopped(recorder: Recorder) {
  const { world, athena } = recorder
  const heavy = await started(
    recorder,
    'select count(*) from grande a cross join grande b cross join grande c cross join grande d',
    { refused: null },
  )
  if ('refused' in heavy) throw heavy.refused
  await recorded(world, 'athena-parar', call('StopQueryExecution'), () =>
    athena.send(new StopQueryExecutionCommand({ QueryExecutionId: heavy.id })),
  )
  await ended(recorder, heavy.id, { end: 'athena-execucao-cancelada' })
  await recorded(world, 'athena-parar-falhou', call('StopQueryExecution'), () =>
    athena.send(
      new StopQueryExecutionCommand({ QueryExecutionId: '00000000-0000-4000-8000-000000000000' }),
    ),
  )
}

/** The names that are not in the area, a catalog that does not exist and a read that was stopped. */
async function readsOfNothing(recorder: Recorder) {
  for (const [name, sql] of [
    ['athena-catalogo', `select * from "s3tablescatalog/conexus-zzzzzzzzzzzz".bronze.${MISSING}`],
    ['athena-area', `select * from naoexiste.${MISSING}`],
  ] as const)
    console.log(name, await readOf(recorder, sql, name))
}

/** The first throttled answer of many looks made at once, kept. */
class FirstThrottle extends CapturingHandler {
  throttled: Captured | null = null

  override async handle(...args: Parameters<CapturingHandler['handle']>) {
    const answer = await super.handle(...args)
    const kept = this.last
    if (
      this.throttled === null &&
      kept !== null &&
      /Throttl|TooManyRequests/.test(`${kept.errorType ?? ''}${kept.body}`)
    )
      this.throttled = kept
    return answer
  }
}

async function readerOf(lake: Lake, handler: CapturingHandler, maxAttempts: number) {
  const region = 'us-east-2'
  const hub = fromTemporaryCredentials({
    params: {
      RoleArn: `arn:aws:iam::${lake.RECORD_ACCOUNT}:role/${lake.RECORD_HUB_ROLE}`,
      RoleSessionName: 'gravacao',
      Tags: [
        { Key: 'conexus-empresa', Value: lake.RECORD_COMPANY },
        { Key: 'conexus-lago', Value: lake.RECORD_LAKE },
      ],
    },
    clientConfig: { region },
  })
  const credentials = fromTemporaryCredentials({
    params: {
      RoleArn: `arn:aws:iam::${lake.RECORD_ACCOUNT}:role/conexus-${lake.RECORD_LAKE}-leitor`,
      RoleSessionName: 'gravacao',
      Tags: [
        { Key: 'conexus-empresa', Value: lake.RECORD_COMPANY },
        { Key: 'conexus-leitor', Value: lake.RECORD_PERSON },
      ],
      Policy: reachedPolicy(),
    },
    masterCredentials: hub,
    clientConfig: { region },
  })
  return new AthenaClient({ region, maxAttempts, requestHandler: handler, credentials })
}

/** Starts many reads at once until Athena says it is being asked too much, and keeps its first such answer. */
async function recordThrottling(world: Recorder['world'], lake: Lake) {
  const handler = new FirstThrottle({ httpsAgent: { maxSockets: 400 } })
  const athena = await readerOf(lake, handler, 1)
  for (let wave = 0; wave < 3 && handler.throttled === null; wave += 1)
    await Promise.allSettled(
      Array.from({ length: 150 }, () => athena.send(startOf(lake, 'select 1'))),
    )
  if (handler.throttled === null) console.log('athena-limitado NOT PROVOKED')
  else keep(world, 'athena-limitado', call('StartQueryExecution'), handler.throttled)
}

/** The answers of the lake's reads in one lake. */
export async function recordReads(): Promise<void> {
  const lake = Environment.parse(process.env)
  const handler = new CapturingHandler({})
  const world = {
    handler,
    inventor: new Inventor([lake.RECORD_LAKE]),
    recordedAt: new Date().toISOString().slice(0, 10),
  }
  if (process.argv[3] === 'throttling') return recordThrottling(world, lake)
  const recorder = { world, athena: await readerOf(lake, handler, 1), lake }
  if (process.argv[3] === 'nothing') return readsOfNothing(recorder)
  if (process.argv[3] === 'stopped') return readsOfStopped(recorder)
  await readsOfNothing(recorder)
  await readsOfStopped(recorder)
  await readsOfTheHub(recorder)
  await probeEach(recorder)
  await recordThrottling(world, lake)
}
