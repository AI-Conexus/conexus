import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ListRead } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'

test('a janela da lista: o fim é uma entrada, o passo são dias inteiros, a origem um instante, e só com o que mudou', () => {
  const Asked = z.object({
    limit: z.int(),
    after: z.string().optional(),
    before: z.string().optional(),
  })
  const window = { before: 'before', days: 30, origin: '2004-04-01T00:00:00Z' }
  function listing(
    list: Partial<NonNullable<ListRead['window']>> & { changed?: ListRead['changed'] },
  ) {
    const { changed = { input: 'after', field: 'alterado' }, ...shape } = list
    return defineOperation({
      id: 'itens',
      class: 'read',
      subject: 'itens',
      idempotent: true,
      summary: { 'pt-BR': 'Itens.', en: 'Items.' },
      label: { 'pt-BR': 'Itens', en: 'Items' },
      input: Asked,
      output: z.unknown(),
      list: {
        paging: { kind: 'OFFSET', offset: 'limit', limit: 'limit', max: 5, ceiling: null },
        changed,
        window: { ...window, ...shape },
      },
      probe: () => ({ limit: 1 }),
      request: () => get('/itens'),
      answer: () => ({ kind: 'OK', value: null }),
    })
  }
  listing({})
  assert.throws(() => listing({ before: 'until' }), /names until, which its input lacks/)
  for (const days of [0, 1.5]) assert.throws(() => listing({ days }), /no whole day/, `${days}`)
  assert.throws(() => listing({ origin: '2004-04-01' }), /at no instant/)
  assert.throws(() => listing({ changed: null }), /asks nothing changed/)
})
