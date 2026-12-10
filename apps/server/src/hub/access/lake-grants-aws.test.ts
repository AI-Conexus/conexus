import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, LAKE_LAYERS } from '@conexus/hub-api'
import { z } from 'zod'
import { awsRecording } from '../../platform/test-aws.ts'
import type { Received } from '../../platform/test-aws-wire.ts'
import { awsAt, session } from '../../platform/test-aws-wire.ts'
import { DAILY, lakeCopyOn, NOTAS } from '../copies/test-lake-copy.ts'
import { grantsOf, NO_LAKE } from './test-grants.ts'

// What the recordings name (`pnpm run record-aws grants`), made the test's own here.
const RECORDED = {
  company: 'U3P1647CompanyFffffffffffffffff1',
  person: 'PessoaTesteP00000000000000000001',
  table: 'tabela_06',
}
const Entry = z.object({
  Id: z.string(),
  Principal: z.object({ DataLakePrincipalIdentifier: z.string() }),
  Resource: z.object({
    Table: z.object({ DatabaseName: z.string(), Name: z.string().optional() }),
  }),
  Permissions: z.array(z.string()),
  Condition: z.object({ Expression: z.string() }).optional(),
})
const Ask = z.object({
  Resource: z
    .object({ Table: z.object({ DatabaseName: z.string(), Name: z.string().optional() }) })
    .optional(),
  NextToken: z.string().optional(),
  Entries: z.array(Entry).optional(),
})

const AREA_LISTINGS = {
  current: 'list-permissions-current',
  tratado: 'list-permissions-tratado',
  negocio: 'list-permissions-negocio',
} as const

/** What the wire's lake shows: the copied table once sighted, and the areas unless hidden. */
type Lake = { sighted: boolean; areaHidden: boolean }

/** The recorded answer to one call: the lake has only the copied `current` table, which lists its marks once the granter granted itself it. */
function recordingOf({ action, body }: Received, lake: Lake): string {
  const ask = Ask.parse(JSON.parse(body))
  if (action === 'POST /ListPermissions') {
    const table = ask.Resource?.Table
    if (table?.Name === undefined && lake.areaHidden) return 'list-permissions-tabela-ausente'
    if (table?.Name === undefined)
      return AREA_LISTINGS[z.enum(LAKE_LAYERS).parse(table?.DatabaseName)]
    if (table.DatabaseName !== 'current' || table.Name !== NOTAS.name)
      return 'list-permissions-tabela-ausente'
    const [page, end] = lake.sighted
      ? ['list-permissions-tabela', 'list-permissions-tabela-fim']
      : ['list-permissions-tabela-oculta', 'list-permissions-tabela-oculta-fim']
    return ask.NextToken === undefined ? page : end
  }
  if (action === 'POST /BatchRevokePermissions') return 'batch-revoke-permissions'
  assert.equal(action, 'POST /BatchGrantPermissions')
  const self = ask.Entries?.[0]?.Principal.DataLakePrincipalIdentifier.endsWith('-concede')
  if (self === true) lake.sighted = true
  return 'batch-grant-permissions'
}

/**
 * The Hub with the real Lake Formation adapter, its wire answered by the recordings: Lake
 * Formation's lake holds the company's mark on `current`, Carla's on the copied table, the managers'
 * on the three areas, and two that are not the company's; no other table is built, and the
 * granter holds no grant of its own on the copied table until it grants itself one.
 */
async function recordedLakeOn(t: TestContext) {
  const as = { company: '', person: '' }
  const lake: Lake = { sighted: false, areaHidden: false }
  const wire = await awsAt(t, (received) => {
    if (received.action === 'AssumeRole') return session()
    const { status, body, contentType } = awsRecording(recordingOf(received, lake))
    const ours = body
      .replaceAll(RECORDED.company, as.company)
      .replaceAll(RECORDED.person, as.person)
      .replaceAll(RECORDED.table, NOTAS.name)
    return { status, body: ours, ...(contentType === undefined ? {} : { contentType }) }
  })
  const on = await lakeCopyOn(t, { lakeGrants: wire.grants })
  const carla = await on.member('Carla', 'member')
  Object.assign(as, { company: on.companyId, person: carla.id })
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS], ...DAILY })
  assert.equal(put.statusCode, 200, put.body)
  const [notas] = await on.rows(`select id from copies.lake_table where name = $1`, [NOTAS.name])
  const table = { kind: 'TABLES', tables: [String(notas?.id)] }
  const grants = grantsOf(on.hub, on.companyId)
  async function marked(to: object, lake: object) {
    const answered = await grants.lake(on.ana, to, lake)
    assert.equal(answered.statusCode, 204, answered.body)
    await on.hub.lakeGrantRuns.idle()
  }
  const from = wire.received.length
  await marked({ kind: 'COMPANY' }, { ...NO_LAKE, current: { kind: 'LAYER' }, tratado: table })
  const first = wire.received.slice(from)
  await marked({ kind: 'PERSON', personId: carla.id }, { ...NO_LAKE, current: table })
  return { ...on, wire, lake, carla, marked, first, from: wire.received.length }
}

function lastReconcile(on: Awaited<ReturnType<typeof recordedLakeOn>>) {
  const lines = on.hub.lines.filter(({ message }) => message === 'LAKE_GRANTS_RECONCILED')
  return lines.at(-1)?.fields
}

function entriesOf(received: readonly Received[], action: string) {
  return received
    .filter((each) => each.action === action)
    .flatMap((each) => Ask.parse(JSON.parse(each.body)).Entries ?? [])
}

test('uma tabela que o concedente ainda não vê: ele concede a si só ela e então lê as marcas dela', async (t) => {
  const on = await recordedLakeOn(t)
  const selves = entriesOf(on.first, 'POST /BatchGrantPermissions').filter(({ Principal }) =>
    Principal.DataLakePrincipalIdentifier.endsWith('-concede'),
  )
  assert.deepEqual(
    selves.map(({ Resource }) => `${Resource.Table.DatabaseName}.${Resource.Table.Name}`),
    [`current.${NOTAS.name}`],
    'only the copied table it did not see; the treated table the lake lacks is never asked',
  )
  assert.equal(lastReconcile(on)?.failed, 0)
})

test('nada mudou: o lago que já tem as marcas não recebe chamada de concessão nem de revogação', async (t) => {
  const on = await recordedLakeOn(t)
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  await on.hub.lakeGrantRuns.idle()
  const calls = on.wire.received.slice(on.from)
  assert.ok(
    calls.some(({ action }) => action === 'POST /ListPermissions'),
    'the reconcile ran',
  )
  assert.deepEqual(
    calls.filter(({ action }) => action.startsWith('POST /Batch')),
    [],
  )
  assert.deepEqual(lastReconcile(on), {
    ...{ companyId: on.companyId, granted: 0, revoked: 0, failed: 0 },
    ...{ tables: 4, seen: 1 },
  })
})

test('tirar a marca de uma pessoa revoga só a dela; a de outra empresa e a sem empresa ficam', async (t) => {
  const on = await recordedLakeOn(t)
  await on.marked({ kind: 'PERSON', personId: on.carla.id }, NO_LAKE)
  const revoked = entriesOf(on.wire.received.slice(on.from), 'POST /BatchRevokePermissions')
  assert.deepEqual(
    revoked.map(({ Resource, Permissions, Condition }) => ({
      table: Resource.Table.Name,
      permissions: Permissions,
      person: Condition?.Expression.includes(`== "${on.carla.id}"`),
    })),
    [{ table: NOTAS.name, permissions: ['SELECT', 'DESCRIBE'], person: true }],
  )
  assert.deepEqual(lastReconcile(on), {
    ...{ companyId: on.companyId, granted: 0, revoked: 1, failed: 0 },
    ...{ tables: 4, seen: 1 },
  })
})

test('uma área cujas marcas o concedente não vê conta como falha, e nada nela é revogado', async (t) => {
  const on = await recordedLakeOn(t)
  on.lake.areaHidden = true
  on.hub.lakeGrantRuns.askReconcile(CompanyId.parse(on.companyId))
  await on.hub.lakeGrantRuns.idle()
  assert.equal(lastReconcile(on)?.failed, 3, 'each of the three areas')
  assert.deepEqual(entriesOf(on.wire.received.slice(on.from), 'POST /BatchRevokePermissions'), [])
})
