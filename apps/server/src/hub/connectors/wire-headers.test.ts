import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerOf } from './wire.ts'

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const headers = new Headers({
  Link: '<https://a.test/x?token=sekret>; rel="next"',
  'Set-Cookie': 'a=1',
})

test('the answer carries the response headers, lower case, with the credential replaced and no cookie', () => {
  const reading = { secrets: ['sekret'], whole2xx: false, numbers: 'DOUBLE' } as const
  assert.deepEqual(answerOf(200, bytes({ ok: true }), reading, undefined, headers), {
    status: 200,
    body: { ok: true },
    headers: { link: '<https://a.test/x?token=[redacted]>; rel="next"' },
  })
})

test('a 2xx sent whole keeps its headers whole too, and an answer with no headers given has none', () => {
  const whole = { secrets: ['sekret'], whole2xx: true, numbers: 'DOUBLE' } as const
  assert.equal(
    answerOf(200, bytes({}), whole, undefined, headers)?.headers?.link,
    '<https://a.test/x?token=sekret>; rel="next"',
  )
  assert.equal(answerOf(200, bytes({}), whole)?.headers, undefined)
})
