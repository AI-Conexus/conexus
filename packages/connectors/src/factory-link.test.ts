import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { requestOf } from '@conexus/connector-sdk'
import { composeIn, lab } from './factory-fixture.ts'

const AT = new Date('2026-01-01T00:00:00Z')

async function composed(t: Parameters<typeof lab>[0]) {
  const done = composeIn(lab(t), 'staged')
  async function load(id: string) {
    return (await import(pathToFileURL(`${done.folder}/operations/${id}.ts`).href))[id]
  }
  return { pastas: await load('pastas'), horarios: await load('horarios') }
}

test('a LINK operation whose next page is a body field asks the first page, then sends the link as it came', async (t) => {
  const { pastas } = await composed(t)
  assert.deepEqual(pastas.list.paging, { kind: 'LINK', link: 'link', limit: 'limit', max: 100 })
  assert.equal(requestOf(pastas, { limit: 5 }, { ref: null }, AT).query.$top, '5')
  const next = 'https://graph.example/me/mailFolders?$skiptoken=abc'
  const request = requestOf(pastas, { link: next }, { ref: null }, AT)
  assert.equal(request.continuation, next)
  assert.equal(request.continuationBase, undefined, 'the request path is the base')
  assert.deepEqual(
    pastas.answer({ status: 200, body: { value: [{ id: 1 }], '@odata.nextLink': next } }),
    { kind: 'OK', value: { linhas: [{ id: 1 }], temMais: true, seguinte: next } },
  )
  assert.deepEqual(pastas.answer({ status: 200, body: { value: [{ id: 2 }] } }), {
    kind: 'OK',
    value: { linhas: [{ id: 2 }], temMais: false },
  })
})

test('a LINK operation whose next page is the Link header reads it, and declares the base the link may move under', async (t) => {
  const { horarios } = await composed(t)
  assert.equal(horarios.list.paging.base, '/')
  const next = 'https://api.example/repositories/1/hours?page=2'
  const header = `<${next}>; rel="next", <https://api.example/repositories/1/hours?page=9>; rel="last"`
  assert.deepEqual(
    horarios.answer({ status: 200, body: { value: [{ id: 1 }] }, headers: { link: header } }),
    { kind: 'OK', value: { linhas: [{ id: 1 }], temMais: true, seguinte: next } },
  )
  assert.deepEqual(horarios.answer({ status: 200, body: { value: [{ id: 2 }] } }), {
    kind: 'OK',
    value: { linhas: [{ id: 2 }], temMais: false },
  })
  const request = requestOf(horarios, { link: next }, { ref: null }, AT)
  assert.equal(request.continuation, next)
  assert.equal(request.continuationBase, '/')
  assert.equal(horarios.answer({ status: 200, body: { value: 'x' } }).kind, 'UNREADABLE')
})
