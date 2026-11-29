import type { FailureRow } from '@conexus/hub-api'
import { PASSWORD_LENGTH } from '@conexus/hub-api'
import type { authClient } from '../../lib/auth-client.ts'

type AuthCode = keyof typeof authClient.$ERROR_CODES
const USER = { category: 'USER', settles: true, actionKind: 'NONE' } as const

/** What a person reads for each refusal the library names by `error.code`; a code not here reads as the generic failure. */
export const AUTH_FAILURES = {
  INVALID_EMAIL_OR_PASSWORD: {
    ...USER,
    status: 401,
    phrase: 'E-mail ou senha não conferem.',
    action: 'Confira o e-mail e a senha.',
  },
  INVALID_TOKEN: {
    ...USER,
    status: 400,
    phrase: 'Este link já foi usado ou venceu.',
    action: 'Peça um link novo.',
  },
  PASSWORD_COMPROMISED: {
    ...USER,
    status: 400,
    phrase: 'Esta senha apareceu em vazamentos de dados.',
    action: 'Escolha outra senha.',
  },
  PASSWORD_TOO_SHORT: {
    ...USER,
    status: 400,
    phrase: `A senha precisa de ${PASSWORD_LENGTH.min} caracteres ou mais.`,
    action: 'Escolha outra senha.',
  },
  PASSWORD_TOO_LONG: {
    ...USER,
    status: 400,
    phrase: `A senha pode ter até ${PASSWORD_LENGTH.max} caracteres.`,
    action: 'Escolha outra senha.',
  },
} as const satisfies Partial<Record<AuthCode, FailureRow>>

/** The library's rate limit answers 429 with no code, so the status says it. */
export const TOO_MANY: FailureRow = {
  ...USER,
  status: 429,
  phrase: 'Muitas tentativas deste computador ou rede.',
  action: 'Espere um minuto e tente de novo.',
}

const ROWS: Readonly<Record<string, FailureRow>> = AUTH_FAILURES

export function authTextOf(code: string | undefined): FailureRow | undefined {
  return code !== undefined && Object.hasOwn(ROWS, code) ? ROWS[code] : undefined
}
