// The tables each account has of its own (#1876 criteria 6 and 7), through the adapter: the
// discovery lists them beside the declared ones, a run copies them, and a list that fails stops it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caderno, cadernoFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { Double } from './test-tap.ts'
import { activated, recordsOf, selected, tap } from './test-tap.ts'

function cadernoDouble(fake = cadernoFake()): Double {
  return { connector: caderno, fake, secret: { ...fake.credential } }
}

const Streams = z.object({
  streams: z.array(z.looseObject({ stream: z.string(), table_name: z.string() })),
})

test('a descoberta lista as tabelas da conta depois das fixas', async () => {
  const run = await tap(cadernoDouble(), { args: ['--discover', '--config', '<config>'] })
  assert.equal(run.code, 0)
  const { streams } = Streams.parse(JSON.parse(run.lines.join('')))
  assert.deepEqual(
    streams.map(({ stream, table_name }) => [stream, table_name]),
    [
      ['caderno__notas', 'NOTAS'],
      ['caderno__c1_f1', 'C1_F1'],
      ['caderno__c1_f2', 'C1_F2'],
      ['caderno__c2_f1', 'C2_F1'],
    ],
  )
})

test('a rodada copia a tabela da conta marcada, com as colunas que a conta deu', async () => {
  const run = await tap(cadernoDouble(), { streams: [selected('C1_F1', 'precos_atual')] })
  assert.equal(run.code, 0)
  assert.deepEqual(recordsOf(run, 'precos_atual'), [
    { linha: 2, produto: 'Pão', preco: '1.5' },
    { linha: 3, produto: 'Leite', preco: '4.25' },
  ])
})

const LIST = '/cadernos'

function failingList(fake: ReturnType<typeof cadernoFake>, status: number) {
  let asked = 0
  return {
    asked: () => asked,
    async fetch(request: Request) {
      if (new URL(request.url).pathname !== LIST) return fake.handle(request)
      asked += 1
      return Response.json({ code: 'X', message: 'Recusado.', details: 'Pela lista.' }, { status })
    },
  }
}

test('a lista falha: o 401 para a descoberta e a rodada com COPY_SOURCE_NEEDS_REAUTH, sem corpo, e o tap sai com 1', async () => {
  for (const args of [['--discover', '--config', '<config>'], undefined]) {
    const fake = cadernoFake()
    const list = failingList(fake, 401)
    const run = await tap(cadernoDouble(fake), {
      ...(args === undefined ? { streams: [selected('C1_F1', 'precos_atual')] } : { args }),
      fetch: list.fetch,
    })
    assert.equal(run.code, 1)
    assert.equal(list.asked(), 1, 'a refused login is never asked again')
    assert.deepEqual(
      run.messages.filter(({ type }) => type === 'RECORD'),
      [],
    )
    assert.deepEqual(Object.keys(z.record(z.string(), z.unknown()).parse(run.result)).sort(), [
      'code',
      'system',
      'table',
    ])
    assert.partialDeepStrictEqual(run.result, {
      code: 'COPY_SOURCE_NEEDS_REAUTH',
      system: { status: 401 },
      table: '',
    })
  }
})

test('a lista fora do ar é pedida de novo como a descoberta, e para com COPY_SOURCE_UNREACHABLE', async () => {
  const fake = cadernoFake()
  const list = failingList(fake, 503)
  const run = await tap(cadernoDouble(fake), {
    streams: [selected('C1_F1', 'precos_atual')],
    fetch: list.fetch,
  })
  assert.equal(run.code, 1)
  assert.equal(list.asked(), 5)
  assert.partialDeepStrictEqual(run.result, { code: 'COPY_SOURCE_UNREACHABLE', table: '' })
})

const BOTH = [selected('C1_F1', 'precos_atual'), selected('C2_F1', 'metas')]

test('a tabela marcada que sumiu da conta não para as outras, e a rodada diz qual sumiu', async () => {
  const run = await tap(cadernoDouble(), { streams: [selected('C9_F9', 'apagada'), ...BOTH] })
  assert.equal(run.code, 1)
  assert.equal(recordsOf(run, 'precos_atual').length, 2)
  assert.equal(recordsOf(run, 'metas').length, 1)
  assert.deepEqual(run.result, { code: 'COPY_SOURCE_UNREADABLE', system: null, table: 'apagada' })
})

/** The double, refusing the requests `matches` picks. */
function refusing(status: number, matches: (url: URL) => boolean, fake = cadernoFake()) {
  const asked: string[] = []
  return {
    asked,
    double: cadernoDouble(fake),
    async fetch(request: Request) {
      const url = new URL(request.url)
      asked.push(url.pathname)
      return matches(url)
        ? Response.json({ code: 'X', message: 'Recusado.', details: 'Um só.' }, { status })
        : fake.handle(request)
    },
  }
}

function rowsOfFirstNotebook(url: URL): boolean {
  return url.pathname === '/linhas' && url.searchParams.get('caderno') === 'C1'
}

test('as linhas de uma planilha recusada não param as outras', async () => {
  const { double, fetch } = refusing(404, rowsOfFirstNotebook)
  const run = await tap(double, { streams: BOTH, fetch })
  assert.equal(run.code, 1)
  assert.deepEqual(recordsOf(run, 'precos_atual'), [])
  assert.equal(recordsOf(run, 'metas').length, 1)
  assert.equal(activated(run, 'precos_atual').length, 0, 'a refused table is not finished')
  assert.equal(activated(run, 'metas').length, 1)
  assert.partialDeepStrictEqual(run.result, {
    code: 'COPY_SOURCE_REFUSED',
    table: 'precos_atual',
  })
})

test('o login recusado nas linhas para a rodada inteira', async () => {
  const { double, fetch } = refusing(401, rowsOfFirstNotebook)
  const run = await tap(double, { streams: BOTH, fetch })
  assert.equal(run.code, 1)
  assert.deepEqual(recordsOf(run, 'metas'), [])
  assert.partialDeepStrictEqual(run.result, { code: 'COPY_SOURCE_NEEDS_REAUTH' })
})

test('um 403 nas linhas de uma tabela fixa para a rodada: só uma da conta pode sumir sozinha', async () => {
  const { double, fetch } = refusing(403, (url) => url.pathname === '/pagina')
  const streams = [selected('NOTAS', 'notas'), selected('C2_F1', 'metas')]
  const run = await tap(double, { streams, fetch })
  assert.equal(run.code, 1)
  assert.deepEqual(recordsOf(run, 'metas'), [])
  assert.partialDeepStrictEqual(run.result, { code: 'COPY_SOURCE_REFUSED', table: 'notas' })
})

test('com o lugar guardado, a rodada não lista a conta', async () => {
  const { double, fetch, asked } = refusing(500, () => false)
  const run = await tap(double, {
    streams: [selected('C2_F1', 'metas')],
    configTables: [{ source: 'C2_F1', name: 'metas', whole: false, place: 'C2' }],
    fetch,
  })
  assert.equal(run.code, 0)
  assert.equal(recordsOf(run, 'metas').length, 1)
  assert.deepEqual(
    asked.filter((path) => path.startsWith('/cadernos')),
    ['/cadernos/C2/folhas'],
  )
})

test('um lugar fora do ar é pedido de novo, e as colunas recusadas pelo login param a descoberta', async () => {
  const away = refusing(503, (url) => url.pathname === '/cadernos/C2/folhas')
  const run = await tap(away.double, { streams: BOTH, fetch: away.fetch })
  assert.equal(away.asked.filter((path) => path === '/cadernos/C2/folhas').length, 5)
  assert.partialDeepStrictEqual(run.result, { code: 'COPY_SOURCE_UNREACHABLE', table: '' })

  const refused = refusing(401, (url) => url.pathname === '/colunas')
  const found = await tap(refused.double, {
    args: ['--discover', '--config', '<config>'],
    fetch: refused.fetch,
  })
  assert.equal(found.code, 1)
  assert.deepEqual(found.lines, [])
  assert.partialDeepStrictEqual(found.result, { code: 'COPY_SOURCE_NEEDS_REAUTH' })
})

test('uma aba que o conector não declara para a descoberta com o código do kit e o arquivo de resultado', async () => {
  const fake = cadernoFake([
    {
      id: 'C1',
      nome: 'Longa',
      folhas: [{ id: 'F'.repeat(45), nome: 'Longa', colunas: [], linhas: [] }],
    },
  ])
  const run = await tap(cadernoDouble(fake), { args: ['--discover', '--config', '<config>'] })
  assert.equal(run.code, 1)
  assert.deepEqual(run.lines, [])
  assert.partialDeepStrictEqual(run.result, {
    code: 'COPY_SOURCE_UNREADABLE',
    system: { code: 'ACCOUNT_TABLE_UNDECLARED' },
    table: '',
  })
})
