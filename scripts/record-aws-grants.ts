// `pnpm run record-aws grants` records the Lake Formation answers of the lake's marks
// (`apps/server/src/platform/aws-lake-grants.ts`, card #1647): BatchGrantPermissions,
// ListPermissions and BatchRevokePermissions, each called as the lake's granter from a session of
// the Hub-shaped role tagged with the company and the lake, as the Hub enters it.
//
// It needs a lake made from the recipe in the test account (profile `conexus-teste`), with a table
// in `current` that `tratado` lacks, and names it by RECORD_LAKE, RECORD_COMPANY, RECORD_HUB_ROLE
// and RECORD_TABLE. It leaves the lake as it found it: every grant it makes, it revokes.
import type { BatchPermissionsRequestEntry, Resource } from '@aws-sdk/client-lakeformation'
import {
  BatchGrantPermissionsCommand,
  BatchRevokePermissionsCommand,
  LakeFormationClient,
  ListPermissionsCommand,
} from '@aws-sdk/client-lakeformation'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { z } from 'zod'
import type { World } from './record-aws-wire.ts'
import { CapturingHandler, Inventor, recorded } from './record-aws-wire.ts'

const Environment = z.object({
  AWS_PROFILE: z.literal('conexus-teste'),
  AWS_REGION: z.literal('us-east-2'),
  RECORD_ACCOUNT: z.string().regex(/^\d{12}$/),
  RECORD_LAKE: z.string().regex(/^[a-z0-9]{12}$/),
  RECORD_COMPANY: z.string().regex(/^[A-Za-z0-9]{32}$/),
  RECORD_HUB_ROLE: z.string().min(1),
  RECORD_TABLE: z.string().regex(/^[a-z][a-z0-9_]*$/),
})
type Lake = z.infer<typeof Environment>

// An invented person, read only by the marks' conditions.
const PERSON = 'PessoaTesteP00000000000000000001'
const OTHER_COMPANY = 'EmpresaTesteB0000000000000000002'
const TAGS = 'context.iam.principalTags'

function is(key: string, value: string) {
  return `${TAGS}.hasTag("${key}") && ${TAGS}.getTag("${key}") == "${value}"`
}

function call(api: string) {
  return { service: 'lakeformation' as const, api }
}

function places(lake: Lake) {
  const at = {
    CatalogId: `${lake.RECORD_ACCOUNT}:s3tablescatalog/conexus-${lake.RECORD_LAKE}`,
  }
  return {
    area: (area: string): Resource => ({
      Table: { ...at, DatabaseName: area, TableWildcard: {} },
    }),
    table: (area: string): Resource => ({
      Table: { ...at, DatabaseName: area, Name: lake.RECORD_TABLE },
    }),
  }
}

/** The marks the recordings show standing: the Hub's and two that are not the Hub's to revoke. */
function marksOf(lake: Lake) {
  const at = places(lake)
  const company = is('conexus-empresa', lake.RECORD_COMPANY)
  const everyone = { DataLakePrincipalIdentifier: `${lake.RECORD_ACCOUNT}:IAMPrincipals` }
  function mark(resource: Resource, expression: string): Omit<BatchPermissionsRequestEntry, 'Id'> {
    return {
      Principal: everyone,
      Resource: resource,
      Permissions: ['SELECT', 'DESCRIBE'],
      Condition: { Expression: expression },
    }
  }
  const person = mark(at.table('current'), `${company} && ${is('conexus-leitor', PERSON)}`)
  // More marks than one page of a table's listing holds (about 80 entries, two per mark).
  const many = Array.from({ length: 42 }, (_, index) =>
    mark(
      at.table('current'),
      `${company} && ${is('conexus-leitor', `PessoaTesteM${String(index).padStart(20, '0')}`)}`,
    ),
  )
  return {
    person,
    many,
    all: [
      ...['current', 'tratado', 'negocio'].map((area) =>
        mark(at.area(area), `${company} && ${TAGS}.hasTag("conexus-gestor")`),
      ),
      mark(at.area('current'), company),
      mark(at.area('current'), `${TAGS}.hasTag("conexus-leitor")`),
      mark(at.table('current'), is('conexus-empresa', OTHER_COMPANY)),
      person,
    ],
  }
}

type Entries = readonly Omit<BatchPermissionsRequestEntry, 'Id'>[]

function numbered(entries: Entries) {
  return entries.map((entry, index) => ({ ...entry, Id: String(index) }))
}

/** Lake Formation's batches take 20 entries. */
function inTwenties(entries: Entries) {
  const batches = []
  for (let start = 0; start < entries.length; start += 20)
    batches.push(numbered(entries.slice(start, start + 20)))
  return batches
}

async function granterOf(lake: Lake, handler: CapturingHandler) {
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
      RoleArn: `arn:aws:iam::${lake.RECORD_ACCOUNT}:role/conexus-${lake.RECORD_LAKE}-concede`,
      RoleSessionName: 'gravacao',
      Tags: [{ Key: 'conexus-empresa', Value: lake.RECORD_COMPANY }],
    },
    masterCredentials: hub,
    clientConfig: { region },
  })
  return new LakeFormationClient({ region, maxAttempts: 1, requestHandler: handler, credentials })
}

type Recorder = Readonly<{
  world: Pick<World, 'handler' | 'inventor' | 'recordedAt'>
  grants: LakeFormationClient
  at: ReturnType<typeof places>
}>

/** Each area's listing, and the table's in its two pages. */
async function recordListings({ world, grants, at }: Recorder) {
  for (const area of ['current', 'tratado', 'negocio'])
    await recorded(world, `list-permissions-${area}`, call('ListPermissions'), () =>
      grants.send(new ListPermissionsCommand({ Resource: at.area(area) })),
    )
  const first = await recorded(world, 'list-permissions-tabela', call('ListPermissions'), () =>
    grants.send(new ListPermissionsCommand({ Resource: at.table('current') })),
  )
  if (!first.ok) throw first.error
  const next = first.value.NextToken
  if (next !== undefined)
    await recorded(world, 'list-permissions-tabela-fim', call('ListPermissions'), () =>
      grants.send(new ListPermissionsCommand({ Resource: at.table('current'), NextToken: next })),
    )
}

/**
 * What the granter's listing shows before it grants itself a table: the copied table, hidden, in
 * its two pages; and the table `tratado` lacks, in one.
 */
async function recordSight({ world, grants, at }: Recorder) {
  const hidden = await recorded(
    world,
    'list-permissions-tabela-oculta',
    call('ListPermissions'),
    () => grants.send(new ListPermissionsCommand({ Resource: at.table('current') })),
  )
  if (!hidden.ok) throw hidden.error
  const next = hidden.value.NextToken
  if (next !== undefined)
    await recorded(world, 'list-permissions-tabela-oculta-fim', call('ListPermissions'), () =>
      grants.send(new ListPermissionsCommand({ Resource: at.table('current'), NextToken: next })),
    )
  await recorded(world, 'list-permissions-tabela-ausente', call('ListPermissions'), () =>
    grants.send(new ListPermissionsCommand({ Resource: at.table('tratado') })),
  )
}

/** The table's listing once it holds more marks than one page shows, every page kept. */
async function recordLongListing({ world, grants, at }: Recorder, many: Entries) {
  for (const Entries of inTwenties(many))
    await grants.send(new BatchGrantPermissionsCommand({ Entries }))
  let NextToken: string | undefined
  for (let page = 1; page === 1 || NextToken !== undefined; page += 1) {
    const listed = await recorded(
      world,
      `list-permissions-tabela-longa-${page}`,
      call('ListPermissions'),
      () => grants.send(new ListPermissionsCommand({ Resource: at.table('current'), NextToken })),
    )
    if (!listed.ok) throw listed.error
    NextToken = listed.value.NextToken
  }
}

/** The answers of the marks' calls in one lake, every grant made here revoked at the end. */
export async function recordGrants(): Promise<void> {
  const lake = Environment.parse(process.env)
  const handler = new CapturingHandler({})
  const world = {
    handler,
    inventor: new Inventor([lake.RECORD_LAKE]),
    recordedAt: new Date().toISOString().slice(0, 10),
  }
  const recorder = { world, grants: await granterOf(lake, handler), at: places(lake) }
  const { grants, at } = recorder
  const granter = {
    DataLakePrincipalIdentifier: `arn:aws:iam::${lake.RECORD_ACCOUNT}:role/conexus-${lake.RECORD_LAKE}-concede`,
  }
  const selves: Entries = ['current', 'tratado'].map((area) => ({
    Principal: granter,
    Resource: at.table(area),
    Permissions: ['SELECT', 'DESCRIBE'],
    PermissionsWithGrantOption: ['SELECT', 'DESCRIBE'],
  }))
  const marks = marksOf(lake)
  const person = numbered([marks.person])
  try {
    await recordSight(recorder)
    await recorded(
      world,
      'batch-grant-permissions-tabela-ausente',
      call('BatchGrantPermissions'),
      () => grants.send(new BatchGrantPermissionsCommand({ Entries: numbered(selves) })),
    )
    const made = await recorded(
      world,
      'batch-grant-permissions',
      call('BatchGrantPermissions'),
      () => grants.send(new BatchGrantPermissionsCommand({ Entries: numbered(marks.all) })),
    )
    if (!made.ok) throw made.error
    await recordListings(recorder)
    await recorded(world, 'batch-revoke-permissions', call('BatchRevokePermissions'), () =>
      grants.send(new BatchRevokePermissionsCommand({ Entries: person })),
    )
    await recorded(
      world,
      'batch-revoke-permissions-inexistente',
      call('BatchRevokePermissions'),
      () => grants.send(new BatchRevokePermissionsCommand({ Entries: person })),
    )
    await recordLongListing(recorder, marks.many)
  } finally {
    const rest = [...marks.all.filter((entry) => entry !== marks.person), ...marks.many, ...selves]
    for (const Entries of inTwenties(rest))
      await grants.send(new BatchRevokePermissionsCommand({ Entries }))
  }
}
