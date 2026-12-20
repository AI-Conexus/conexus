import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ACCOUNT_REFUSED,
  AccountRef,
  defineConnector,
  oauth2Code,
  rfc6749Answer,
  whoRead,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { armazem } from './test-connector.ts'

const refusal = { 'pt-BR': 'Use uma conta com uma loja só.', en: 'Use an account with one shop.' }

// An invented provider whose grant may open several shops, and a connection is one shop.
const OneShop = z
  .array(z.object({ id: AccountRef, name: z.string() }))
  .min(1)
  .refine((shops) => shops.length <= 1, { params: ACCOUNT_REFUSED })
  .pipe(z.tuple([z.object({ id: AccountRef, name: z.string() })]))
  .transform(([shop]) => ({ ref: shop.id, label: shop.name }))

const who = { path: '/shops', answer: OneShop, refusal } as const

test('o who lê a conta, recusa a que ele marca com a frase do conector, e o resto é ilegível', () => {
  assert.deepEqual(whoRead(who, [{ id: 'loja-1', name: 'Loja' }]), {
    kind: 'OK',
    account: { ref: 'loja-1', label: 'Loja' },
  })
  const two = [
    { id: 'loja-1', name: 'Loja' },
    { id: 'loja-2', name: 'Outra' },
  ]
  assert.deepEqual(whoRead(who, two), { kind: 'REFUSED', text: refusal })
  // Another issue beside the mark is no refusal: the answer is not what the provider documents.
  assert.deepEqual(whoRead(who, [...two, { id: 'a/b', name: 'x' }]), { kind: 'UNREADABLE' })
  assert.deepEqual(whoRead(who, []), { kind: 'UNREADABLE' })
  assert.deepEqual(whoRead({ path: '/shops', answer: OneShop }, two), { kind: 'UNREADABLE' })
})

test('a frase da recusa da conta vazia num dos idiomas é recusada, dizendo o campo', () => {
  const auth = oauth2Code({
    credentialClass: 'EXCLUSIVE',
    app: { from: 'installation' },
    authorize: { url: 'https://login.exemplo.test/authorize', pkce: 'S256', params: {} },
    token: { path: '/token' },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
  })
  function account(text: typeof refusal) {
    return { kind: 'reported', exclusive: true, who: { ...who, refusal: text } } as const
  }
  assert.ok(defineConnector({ ...armazem, auth, account: account(refusal) }))
  assert.throws(
    () => defineConnector({ ...armazem, auth, account: account({ ...refusal, en: '' }) }),
    /armazem: account\.who\.refusal\.en$/,
  )
})
