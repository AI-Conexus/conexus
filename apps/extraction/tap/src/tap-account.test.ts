// The tables each account has of its own (#1876 criteria 6 and 7), through the adapter: the
// discovery lists them beside the declared ones, a run copies them, and a list that fails stops it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caderno, cadernoFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { Double } from './test-tap.ts'
import { recordsOf, selected, tap } from './test-tap.ts'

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

test('a tabela marcada que sumiu da conta para a rodada com o código do kit, sem lançar, depois das anteriores', async () => {
  const run = await tap(cadernoDouble(), {
    streams: [selected('C1_F1', 'precos_atual'), selected('C9_F9', 'apagada')],
  })
  assert.equal(run.code, 1)
  assert.equal(recordsOf(run, 'precos_atual').length, 2)
  assert.deepEqual(run.result, { code: 'COPY_SOURCE_UNREADABLE', system: null, table: 'apagada' })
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
