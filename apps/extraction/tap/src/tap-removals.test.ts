import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lastState, recordsOf, sankhyaDouble, selected, tap } from './test-tap.ts'

test('a lista de exclusão: depois da primeira carga, a passada lê pela data da exclusão e traz só a nota que saiu depois', async () => {
  const double = sankhyaDouble()
  const streams = [selected('TGFCAB_EXC', 'excluidas')]
  const first = await tap(double, { streams })
  assert.deepEqual(
    recordsOf(first, 'excluidas').map((row) => row.nunota),
    [900001],
  )
  const point = lastState(first).bookmarks.excluidas?.replication_key_value ?? assert.fail()
  assert.equal(point, '2026-10-02T08:50:00')
  await double.fake.handle(
    new Request(new URL('/__teste/notas/100000', double.connector.origin), {
      method: 'POST',
      body: JSON.stringify({ acao: 'EXCLUIR' }),
    }),
  )
  const next = await tap(double, { streams, state: lastState(first) })
  assert.deepEqual(
    recordsOf(next, 'excluidas').map((row) => [row.nunota, row.dhexclusao]),
    [
      [100000, '2026-11-20T10:00:00'],
      [900001, '2026-10-02T09:00:00'],
    ],
  )
  assert.equal(lastState(next).bookmarks.excluidas?.replication_key_value, '2026-11-20T09:50:00')
})

test('a lista de exclusão diz de cada chave se o Sankhya ainda a tem, perguntando a ele: a linha viva listada, com data antiga ou sem data, não está ausente', async () => {
  const double = sankhyaDouble()
  async function note(nunota: number, acao: string) {
    await double.fake.handle(
      new Request(new URL(`/__teste/notas/${nunota}`, double.connector.origin), {
        method: 'POST',
        body: JSON.stringify({ acao }),
      }),
    )
  }
  await note(100000, 'LISTAR')
  await note(100001, 'EXCLUIR')
  const queries: string[] = []
  const run = await tap(double, {
    streams: [selected('TGFCAB_EXC', 'excluidas'), selected('TGFITE_EXC', 'itens_excluidos')],
    fetch: async (request) => {
      queries.push(await request.clone().text())
      return double.fake.handle(request)
    },
  })
  assert.equal(run.code, 0)
  assert.ok(
    queries.some((sql) => sql.includes('(T.NUNOTA = 100001 AND T.SEQUENCIA IN (')),
    'uma chave composta se pergunta pelas duas colunas',
  )
  assert.deepEqual(
    recordsOf(run, 'excluidas').map((row) => [row.nunota, row._conexus_ausente]),
    [
      [100000, false],
      [100001, true],
      [900001, true],
    ],
  )
  const items = recordsOf(run, 'itens_excluidos')
  assert.deepEqual(
    [...new Set(items.map((row) => `${row.nunota}:${row._conexus_ausente}`))],
    ['100000:false', '100001:true', '900001:true'],
  )
})

test('a pergunta que o Sankhya não responde para a lista, sem nenhuma linha dela', async () => {
  const double = sankhyaDouble()
  const asked: string[] = []
  const run = await tap(double, {
    streams: [selected('TGFCAB_EXC', 'excluidas')],
    fetch: async (request) => {
      const body = await request.clone().text()
      if (!body.includes('FROM TGFCAB T WHERE')) return double.fake.handle(request)
      asked.push(body)
      return new Response('{}', { status: 403 })
    },
  })
  assert.equal(run.code, 1)
  assert.match(asked[0] ?? '', /T\.NUNOTA IN \(900001\)/)
  assert.deepEqual(recordsOf(run, 'excluidas'), [])
})

test('mais de mil chaves listadas se perguntam em lotes de no máximo mil', async () => {
  const double = sankhyaDouble()
  const keys = Array.from({ length: 2200 }, (_, at) => 500_000 + at)
  for (const nunota of keys)
    for (const acao of ['CRIAR', 'LISTAR'])
      await double.fake.handle(
        new Request(new URL(`/__teste/notas/${nunota}`, double.connector.origin), {
          method: 'POST',
          body: JSON.stringify({ acao }),
        }),
      )
  const asked: number[] = []
  const run = await tap(double, {
    streams: [selected('TGFCAB_EXC', 'excluidas')],
    fetch: async (request) => {
      const list = /FROM TGFCAB T WHERE .*?T\.NUNOTA IN \(([^)]*)\)/.exec(
        await request.clone().text(),
      )
      if (list?.[1] !== undefined) asked.push(list[1].split(',').length)
      return double.fake.handle(request)
    },
  })
  assert.equal(run.code, 0)
  assert.equal(Math.max(...asked), 1000)
  const records = recordsOf(run, 'excluidas')
  assert.equal(records.length, 2201)
  assert.deepEqual(
    records.filter((row) => row._conexus_ausente !== false).map((row) => row.nunota),
    [900001],
  )
})
