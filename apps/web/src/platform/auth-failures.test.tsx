import { COMPANY_CODES, FAILURES } from '@conexus/hub-api'
import { expect, test } from 'vitest'
import {
  AUTH_FAILURES,
  INVITE_TOO_MANY,
  RECOVERY_TOO_MANY,
  SIGN_IN_TOO_MANY,
  TOO_MANY,
} from './auth-failures.ts'
import { failureOfAuth, sentenceOf } from './hub.ts'

test('cada linha do library lê pelo seu error.code, com a frase e o que fazer', () => {
  for (const [code, row] of Object.entries(AUTH_FAILURES)) {
    const failure = failureOfAuth({ status: 400, code })
    expect(sentenceOf(failure)).toBe([row.phrase, row.action].filter(Boolean).join(' '))
    expect(failure.authCode).toBe(code)
    expect(failure.outcomeUnknown).toBe(false)
  }
})

function sentence(code: string, status = 400) {
  return sentenceOf(failureOfAuth({ status, code }))
}

function read(row: { phrase: string; action: string }) {
  return `${row.phrase} ${row.action}`
}

test('as linhas dos convites: cada código da biblioteca e do plugin tem a sua frase', () => {
  expect(sentence('INVITATION_CLOSED', 422)).toBe(
    'Este convite não vale mais. Peça um novo a quem convidou você.',
  )
  expect(sentence('INVITATION_NOT_FOUND', 404)).toBe(
    'Este convite não vale mais. Peça um novo a quem convidou você.',
  )
  expect(sentence('INVITATION_PASSWORD_EXISTS', 409)).toBe(
    'Este e-mail já tem senha. Entre com a sua senha.',
  )
  expect(sentence('USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION')).toBe(
    'Essa pessoa já está na empresa.',
  )
  expect(sentence('YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE', 403)).toBe(
    'Você não pode convidar com esse papel.',
  )
  expect(sentence('INVITATION_LIMIT_REACHED', 403)).toBe(
    'A empresa já tem 100 convites pendentes. Espere aceitarem.',
  )
  expect(sentence('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED', 403)).toBe(
    'A empresa já tem 100 pessoas. Fale com quem convidou você.',
  )
  expect(sentenceOf(failureOfAuth({ status: 429 }, INVITE_TOO_MANY))).toBe(
    'Muitos convites seguidos. Espere um pouco e tente de novo.',
  )
})

test('os membros e os papéis: cada recusa da biblioteca e dos ganchos do Hub tem a sua frase, e a escrita fica decidida', () => {
  for (const code of Object.keys(COMPANY_CODES)) {
    expect(Object.hasOwn(AUTH_FAILURES, code), code).toBe(true)
  }
  expect(sentence('YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER')).toBe(
    'A empresa ficaria sem dono. Passe a posse de dono a outra pessoa antes.',
  )
  expect(sentence('YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER', 401)).toBe(
    'Você não pode tirar essa pessoa da empresa.',
  )
  expect(sentence('ROLE_IS_ASSIGNED_TO_MEMBERS')).toBe(
    'Há pessoas com este papel. Quem tem o papel precisa trocar antes.',
  )
  expect(sentence('ROLE_REQUEST_INVALID')).toBe(
    'O pedido do papel veio incompleto. Recarregue a página e tente de novo.',
  )
  expect(sentence('ROLE_LIST_REFUSED')).toBe('Cada pessoa tem um papel só. Escolha um papel.')
  expect(failureOfAuth({ status: 503, code: 'PERSON_REMOVAL_PENDING' }).outcomeUnknown).toBe(false)
})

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
