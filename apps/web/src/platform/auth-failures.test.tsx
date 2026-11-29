import { FAILURES } from '@conexus/hub-api'
import { expect, test } from 'vitest'
import { AUTH_FAILURES, RECOVERY_TOO_MANY, SIGN_IN_TOO_MANY, TOO_MANY } from './auth-failures.ts'
import { failureOfAuth, sentenceOf } from './hub.ts'

test('cada linha do library lê pelo seu error.code, com a frase e o que fazer', () => {
  for (const [code, row] of Object.entries(AUTH_FAILURES)) {
    const failure = failureOfAuth({ status: 400, code })
    expect(sentenceOf(failure)).toBe(`${row.phrase} ${row.action}`)
    expect(failure.authCode).toBe(code)
    expect(failure.outcomeUnknown).toBe(false)
  }
})

function read(row: { phrase: string; action: string }) {
  return `${row.phrase} ${row.action}`
}

test('o 429 da biblioteca não traz código: o status diz, com a frase da tela que pediu', () => {
  expect(sentenceOf(failureOfAuth({ status: 429 }))).toBe(read(TOO_MANY))
  expect(sentenceOf(failureOfAuth({ status: 429 }, SIGN_IN_TOO_MANY))).toBe(
    'Muitas tentativas de entrada deste endereço. Espere um minuto e tente de novo.',
  )
  expect(sentenceOf(failureOfAuth({ status: 429 }, RECOVERY_TOO_MANY))).toBe(
    'Muitos pedidos deste computador ou rede. Espere um minuto e tente de novo.',
  )
})

test('um código que nenhuma linha diz, ou nenhum, lê como a falha genérica', () => {
  const generic = `${FAILURES.INTERNAL_UNEXPECTED.phrase} ${FAILURES.INTERNAL_UNEXPECTED.action}`
  expect(sentenceOf(failureOfAuth({ status: 400, code: 'USER_ALREADY_EXISTS' }))).toBe(generic)
  expect(sentenceOf(failureOfAuth({ status: 500 }))).toBe(generic)
  expect(failureOfAuth({ status: 500 }).outcomeUnknown).toBe(true)
})

test('o Problem que o Hub manda no lugar da biblioteca lê pela sua linha do Hub', () => {
  const failure = failureOfAuth(
    Object.assign(
      { type: 'urn:x', title: 't', traceId: 'x' },
      { status: 503, code: 'DATABASE_UNAVAILABLE' },
    ),
  )
  expect(failure.code).toBe('DATABASE_UNAVAILABLE')
  expect(failure.authCode).toBeUndefined()
})
