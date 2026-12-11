import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, PersonId } from '@conexus/hub-api'
import { READ_DEADLINES } from './aws-session.ts'
import { awsRecording, TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import type { Probe, Script } from './test-aws-reads.ts'
import { OK, PROBES, RUNNING, scripted, withReason } from './test-aws-reads.ts'
import { awsAt, session, TEST_LAKE_ID } from './test-aws-wire.ts'

// The lake and the invented company and person the recordings name (`pnpm run record-aws reads`).
const COMPANY = CompanyId.parse('U5P1647CompanyGgggggggggggggggg1')
const AT = {
  company: COMPANY,
  account: TEST_AWS_ACCOUNT,
  region: TEST_AWS_REGION,
  lake: TEST_LAKE_ID,
}
const PERSON = PersonId.parse('PessoaTesteG0000000000000000001')
const ALL = { kind: 'ALL' } as const
type World = Awaited<ReturnType<typeof awsAt>>
type LakeReadAnswer = Awaited<ReturnType<World['reads']['read']>>
type Read = Parameters<World['reads']['read']>[3]
const READ: Read = {
  screen: 'NONE',
  verb: 'TABLE',
  database: 'bronze',
  sql: 'select * from "concedida" limit 201',
}

const BRIEF = { TABLE: 600, QUERY: 600 }
const SHORT = { requestMs: 2_000, callMs: { NONE: BRIEF, EXPLORER: BRIEF } }

async function asked(t: TestContext, script: Script, read = READ, deadlines?: typeof SHORT) {
  const world = await awsAt(t, scripted(script), undefined, deadlines)
  return { ...world, answer: await world.reads.read(AT, PERSON, ALL, read) }
}

function rowsOf(answer: LakeReadAnswer) {
  assert.equal(answer.kind, 'ROWS', JSON.stringify(answer))
  if (answer.kind !== 'ROWS') throw new Error('unreachable')
  return answer
}

test('athena: o pedido começa no workgroup e no catálogo do lago, no banco que a leitura diz', async (t) => {
  const { of } = await asked(t, OK, { ...READ, verb: 'QUERY', database: 'silver', sql: 'select 1' })
  const [start] = of('StartQueryExecution')
  // The SDK's idempotency token makes its own repeat of the start one query.
  const { ClientRequestToken, ...sent } = JSON.parse(start?.body ?? '{}')
  assert.match(ClientRequestToken, /^[0-9a-f-]{36}$/)
  assert.deepEqual(sent, {
    QueryString: 'select 1',
    WorkGroup: `conexus-${TEST_LAKE_ID}`,
    QueryExecutionContext: {
      Catalog: `s3tablescatalog/conexus-${TEST_LAKE_ID}`,
      Database: 'silver',
    },
  })
})

test('athena: uma consulta que passa por fila e execução chega ao fim com o resultado dela', async (t) => {
  const { answer } = await asked(t, RUNNING)
  assert.equal(answer.kind, 'ROWS')
})

test('athena: olha a consulta até acabar e traz as colunas e as linhas, sem a linha de cabeçalho', async (t) => {
  const { answer, of } = await asked(t, OK)
  assert.equal(of('GetQueryExecution').length, 2, 'it looked while the query ran')
  assert.deepEqual(rowsOf(answer), {
    kind: 'ROWS',
    columns: [
      { name: 'id', type: 'bigint' },
      { name: 'nome', type: 'varchar' },
    ],
    rows: [
      ['1', 'nome-1'],
      ['2', 'nome-2'],
      ['3', 'nome-3'],
    ],
    more: false,
  })
})

test('athena: pede 202 linhas, 201 de dados e o cabeçalho, e devolve 200 com "mais" quando há a 201ª', async (t) => {
  const { answer, of } = await asked(t, {
    ...OK,
    GetQueryExecution: ['athena-leitura-201-execucao'],
    GetQueryResults: ['athena-leitura-201-resultado'],
  })
  assert.equal(JSON.parse(of('GetQueryResults')[0]?.body ?? '{}').MaxResults, 202)
  const read = rowsOf(answer)
  assert.equal(read.rows.length, 200)
  assert.equal(read.more, true)
  assert.equal(read.rows[0]?.length, 6, 'the columns of the table')
})

test('athena: exatamente 200 linhas não tem "mais"', async (t) => {
  const { answer } = await asked(t, {
    ...OK,
    GetQueryExecution: ['athena-leitura-200-execucao'],
    GetQueryResults: ['athena-leitura-200-resultado'],
  })
  const read = rowsOf(answer)
  assert.equal(read.rows.length, 200)
  assert.equal(read.more, false)
})

test('athena: o que o motor mesmo executa (show tables) não traz cabeçalho, e a primeira linha fica', async (t) => {
  const { answer } = await asked(t, {
    ...OK,
    GetQueryExecution: ['athena-show-tables-execucao'],
    GetQueryResults: ['athena-show-tables-resultado'],
  })
  assert.deepEqual(rowsOf(answer).rows, [['concedida'], ['grande']])
})

test('athena: no prazo a consulta é parada e a leitura volta DEADLINE; a parada que falha imprime o tipo do erro', async (t) => {
  const running = { ...OK, GetQueryExecution: ['athena-execucao-andamento'] }
  const stopped = await asked(t, { ...running, StopQueryExecution: ['athena-parar'] }, READ, SHORT)
  assert.deepEqual(stopped.answer, { kind: 'DEADLINE' })
  assert.equal(stopped.of('StopQueryExecution').length, 1)
  assert.equal(stopped.lines.filter(({ message }) => message === 'LAKE_READ_STOP_FAILED').length, 0)
  const failed = await asked(
    t,
    { ...running, StopQueryExecution: ['athena-parar-falhou'] },
    READ,
    SHORT,
  )
  assert.deepEqual(failed.answer, { kind: 'DEADLINE' })
  const [line] = failed.lines.filter(({ message }) => message === 'LAKE_READ_STOP_FAILED')
  assert.deepEqual(line?.fields, { code: 'InvalidRequestException' })
})

test('athena: quem pede cancela e a consulta é parada', async (t) => {
  const world = await awsAt(
    t,
    scripted({
      ...OK,
      GetQueryExecution: ['athena-execucao-andamento'],
      StopQueryExecution: ['athena-parar'],
    }),
  )
  const abort = new AbortController()
  setTimeout(() => abort.abort(), 300)
  const answer = await world.reads.read(AT, PERSON, ALL, { ...READ, signal: abort.signal })
  assert.deepEqual(answer, { kind: 'DEADLINE' })
  assert.equal(world.of('StopQueryExecution').length, 1)
})

test('athena: uma consulta cancelada por outro não traz linhas', async (t) => {
  const { answer } = await asked(t, { ...OK, GetQueryExecution: ['athena-execucao-cancelada'] })
  assert.deepEqual(answer, { kind: 'UNREACHABLE' })
})

test('athena: o limite da AWS é BUSY, depois das tentativas do SDK, e imprime a chamada e o erro', async (t) => {
  const { answer, lines, of } = await asked(t, { StartQueryExecution: ['athena-limitado'] })
  assert.deepEqual(answer, { kind: 'BUSY' })
  assert.equal(of('StartQueryExecution').length, 3, 'the SDK tried three times')
  assert.deepEqual(lines.find(({ message }) => message === 'AWS_CALL_FAILED')?.fields, {
    call: 'StartQueryExecution',
    code: 'TooManyRequestsException',
  })
})

test('athena: o erro 500 que a repetição não limpa é UNREACHABLE e não pede linhas', async (t) => {
  const internal = {
    status: 500,
    body: '{"__type":"InternalServerException","Message":"x"}',
    contentType: 'application/x-amz-json-1.1',
  }
  const world = await awsAt(t, ({ action }) => (action === 'AssumeRole' ? session() : internal))
  assert.deepEqual(await world.reads.read(AT, PERSON, ALL, READ), { kind: 'UNREACHABLE' })
  assert.equal(world.of('GetQueryResults').length, 0)
})

test('athena: um resultado maior que o teto é recusado com o pedido de escolher menos, sem segurar o corpo', async (t) => {
  const { body, contentType } = awsRecording('athena-leitura-3-resultado')
  const cell = 'x'.repeat(1024)
  const huge = JSON.stringify({
    ...JSON.parse(body),
    ResultSet: {
      ...JSON.parse(body).ResultSet,
      Rows: Array.from({ length: 20_000 }, () => ({ Data: [{ VarCharValue: cell }] })),
    },
  })
  const rest = scripted(OK)
  const world = await awsAt(t, (received) =>
    received.action === 'GetQueryResults'
      ? { status: 200, body: huge, contentType }
      : rest(received),
  )
  const answer = await world.reads.read(AT, PERSON, ALL, READ)
  assert.deepEqual(answer, {
    kind: 'QUERY_REFUSED',
    message: 'The result is too large to return: select fewer columns or fewer rows.',
  })
})

test('athena: o erro do mesmo tipo de uma tabela não encontrada, com outras palavras, é uma recusa, e a conta some do texto', async (t) => {
  const world = await awsAt(t, ({ action }) => {
    if (action === 'AssumeRole') return session()
    if (action === 'StartQueryExecution') return awsRecording('athena-inicio')
    return withReason('athena-select-retida-execucao', 'SYNTAX_ERROR: account 111122223333 cannot')
  })
  assert.deepEqual(await world.reads.read(AT, PERSON, ALL, READ), {
    kind: 'QUERY_REFUSED',
    message: 'SYNTAX_ERROR: account <account> cannot',
  })
})

// How Athena says it shows no such table, of one that is missing and of one the reader is refused.
const NOT_FOUND = [
  ['começar a descrever uma tabela retida', 'StartQueryExecution', 'athena-describe-retida-inicio'],
  [
    'começar a descrever uma tabela que não existe',
    'StartQueryExecution',
    'athena-describe-ausente-inicio',
  ],
  [
    'a tabela não encontrada (1301) que a consulta retida deu',
    'GetQueryExecution',
    'athena-select-retida-execucao',
  ],
  [
    'a tabela não encontrada (1301) que a ausente deu',
    'GetQueryExecution',
    'athena-select-ausente-execucao',
  ],
  ['o catálogo que não existe (1006)', 'GetQueryExecution', 'athena-catalogo-execucao'],
  ['a área que o leitor não vê', 'GetQueryExecution', 'athena-area-execucao'],
  [
    'o show create table de uma tabela retida',
    'GetQueryExecution',
    'athena-show-create-retida-execucao',
  ],
  [
    'o show create table de uma ausente',
    'GetQueryExecution',
    'athena-show-create-ausente-execucao',
  ],
] as const

for (const [what, action, recording] of NOT_FOUND)
  test(`athena: ${what} dá NOT_FOUND, sem mensagem`, async (t) => {
    const script: Script =
      action === 'StartQueryExecution'
        ? { StartQueryExecution: [recording] }
        : { ...OK, GetQueryExecution: [recording] }
    const { answer } = await asked(t, script)
    assert.deepEqual(answer, { kind: 'NOT_FOUND' })
  })

async function probed(t: TestContext, { start, run, result }: Probe) {
  const world = await awsAt(t, ({ action }) => {
    if (action === 'AssumeRole') return session()
    if (action === 'StartQueryExecution') return awsRecording(start ?? 'athena-inicio')
    if (action === 'GetQueryExecution') return awsRecording(run ?? 'athena-leitura-3-execucao')
    return awsRecording(result ?? 'athena-leitura-3-resultado')
  })
  return world.reads.read(AT, PERSON, ALL, { ...READ, verb: 'QUERY', sql: 'x' })
}

for (const [name, granted, withheld, missing] of PROBES)
  test(`athena: ${name}: o que o leitor não alcança não traz linha nem coluna`, async (t) => {
    assert.equal(rowsOf(await probed(t, granted)).kind, 'ROWS')
    for (const answer of [await probed(t, withheld), await probed(t, missing)]) {
      if (name === 'information-schema') assert.deepEqual(rowsOf(answer).rows, [])
      else if (name !== 'with') assert.deepEqual(answer, { kind: 'NOT_FOUND' })
    }
  })

test('athena: a lista de tabelas do banco traz só as que a leitora tem', async (t) => {
  const { answer } = await asked(t, {
    ...OK,
    GetQueryExecution: ['athena-information-schema-tables-execucao'],
    GetQueryResults: ['athena-information-schema-tables-resultado'],
  })
  assert.deepEqual(rowsOf(answer).rows, [['concedida'], ['grande']])
})

const REFUSED = [
  ['uma sintaxe errada, recusada no começo', 'StartQueryExecution', 'athena-sintaxe-inicio'],
  ['uma coluna que não existe numa tabela lida', 'GetQueryExecution', 'athena-coluna-execucao'],
  ['uma história que o catálogo nomeia', 'GetQueryExecution', 'athena-historia-execucao'],
  ['uma escrita que o papel nega e nomeia', 'GetQueryExecution', 'athena-escrita-execucao'],
] as const

test('athena: a recusa que não é de nome leva o texto do Athena sem a conta, o catálogo, o lago nem o papel', async (t) => {
  const messages: string[] = []
  for (const [, action, recording] of REFUSED) {
    const script: Script =
      action === 'StartQueryExecution'
        ? { StartQueryExecution: [recording] }
        : { ...OK, GetQueryExecution: [recording] }
    const { answer } = await asked(t, script)
    assert.equal(answer.kind, 'QUERY_REFUSED', recording)
    if (answer.kind === 'QUERY_REFUSED') messages.push(answer.message)
  }
  for (const message of messages) {
    assert.ok(message.length > 0)
    assert.doesNotMatch(
      message,
      new RegExp(`\\d{12}|catalog:|s3tablescatalog|arn:|awsdatacatalog|${TEST_LAKE_ID}`),
    )
  }
  assert.deepEqual(messages, [
    "line 1:21: mismatched input 'here'. Expecting: ',', 'EXCEPT', 'FETCH', 'FROM', 'GROUP', 'HAVING', 'INTERSECT', 'LIMIT', 'OFFSET', 'ORDER', 'UNION', 'WHERE', 'WINDOW', <EOF>",
    "COLUMN_NOT_FOUND: line 1:8: Column 'nope' cannot be resolved or requester is not authorized to access requested resources",
    'INVALID_ARGUMENTS: No version history table current.concedida at or before 2020-01-01T00:00:00Z',
    'Iceberg cannot access the requested resource: Forbidden: User: <arn> is not authorized to perform: glue:DeleteTable on resource: <arn> because no identity-based policy allows the glue:DeleteTable action',
  ])
})

test('athena: em produção a consulta tem 5 s sem tela esperando e 30 s no Explorer', () => {
  assert.deepEqual(READ_DEADLINES.callMs, {
    NONE: { TABLE: 10_000, QUERY: 5_000 },
    EXPLORER: { TABLE: 10_000, QUERY: 30_000 },
  })
})

test('athena: o prazo é o da tela que espera e do verbo, e uma consulta parada responde DEADLINE nele', async (t) => {
  const held = {
    ...OK,
    GetQueryExecution: ['athena-execucao-andamento'],
    StopQueryExecution: ['athena-parar'],
  }
  const callMs = { NONE: { TABLE: 5_000, QUERY: 400 }, EXPLORER: { TABLE: 400, QUERY: 5_000 } }
  const deadlines = { requestMs: 2_000, callMs }
  const started = performance.now()
  const query = await asked(t, held, { ...READ, verb: 'QUERY' }, deadlines)
  const table = await asked(t, held, { ...READ, screen: 'EXPLORER' }, deadlines)
  assert.deepEqual([query.answer, table.answer], [{ kind: 'DEADLINE' }, { kind: 'DEADLINE' }])
  assert.ok(performance.now() - started < 4_000, 'each stopped at its own deadline')
})
