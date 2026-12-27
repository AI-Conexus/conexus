import type { FailureCode } from '@conexus/contracts'
import { FAILURES, Problem } from '@conexus/contracts'

export const ANA = { id: 'person-ana', name: 'Ana Lima', email: 'ana@example.test' }
export const COMPANY = {
  id: 'a'.repeat(32),
  name: 'Empresa Teste',
  nickname: 'empresa-teste',
  appsDomain: 'apps.example.test',
}

/** The Problem body the Hub sends for a failure code, built from the failure table. */
export function problemOf(code: FailureCode) {
  const row = FAILURES[code]
  return Problem.parse({
    type: `urn:conexus:problem:${code}`,
    title: row.phrase,
    status: row.status,
    code,
    traceId: 'a1b2c3',
  })
}

/** A row of the library's invitation list: `EXPIRED` is past its date, `PENDING` is not. */
export type LibraryRow = {
  id: string
  email: string
  role: string
  state: string
  expiresAt?: string
}

/** A refusal of the library's own endpoint: its status and its `code`. */
export function libraryRefusal(code: string, status = 400) {
  return Response.json({ code, message: code }, { status })
}

/** The expiry of an invitation already past and of one still open. */
export const PAST = '2020-01-01T00:00:00.000Z'
export const FUTURE = '2099-01-01T00:00:00.000Z'
