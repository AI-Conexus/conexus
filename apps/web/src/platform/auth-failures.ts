import { CAPACITY, FAILURES, PASSWORD_LENGTH } from '@conexus/hub-api'
import type { authClient } from '../lib/auth-client.ts'

type AuthCode = keyof typeof authClient.$ERROR_CODES
/** What a person reads: the sentence and what to do. */
export type Sentence = { readonly phrase: string; readonly action: string }

/** What a person reads for each refusal the library names by `error.code`; a code not here reads as the generic failure. */
export const AUTH_FAILURES = {
  INVALID_EMAIL_OR_PASSWORD: {
    phrase: 'E-mail ou senha não conferem.',
    action: 'Confira o e-mail e a senha.',
  },
  INVALID_TOKEN: {
    phrase: 'Este link já foi usado ou venceu.',
    action: 'Peça um link novo.',
  },
  PASSWORD_COMPROMISED: {
    phrase: 'Esta senha apareceu em vazamentos de dados.',
    action: 'Escolha outra senha.',
  },
  PASSWORD_TOO_SHORT: {
    phrase: `A senha precisa de ${PASSWORD_LENGTH.min} caracteres ou mais.`,
    action: 'Escolha outra senha.',
  },
  PASSWORD_TOO_LONG: {
    phrase: `A senha pode ter até ${PASSWORD_LENGTH.max} caracteres.`,
    action: 'Escolha outra senha.',
  },
  INVITATION_CLOSED: {
    phrase: 'Este convite não vale mais.',
    action: 'Peça um novo a quem convidou você.',
  },
  INVITATION_NOT_FOUND: {
    phrase: 'Este convite não vale mais.',
    action: 'Peça um novo a quem convidou você.',
  },
  INVITATION_PASSWORD_EXISTS: {
    phrase: 'Este e-mail já tem senha.',
    action: 'Entre com a sua senha.',
  },
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: {
    phrase: 'Essa pessoa já está na empresa.',
    action: '',
  },
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: {
    phrase: 'Você não pode convidar com esse papel.',
    action: '',
  },
  INVITATION_LIMIT_REACHED: {
    phrase: `A empresa já tem ${CAPACITY.openInvitations} convites pendentes.`,
    action: 'Espere aceitarem.',
  },
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: {
    phrase: `A empresa já tem ${CAPACITY.members} pessoas.`,
    action: 'Fale com quem convidou você.',
  },
} as const satisfies Partial<Record<AuthCode, Sentence>>

/**
 * The library's rate limit answers 429 with no code, so the status says it, and the screen that
 * asked says which sentence: sign-in reads its own, the recovery request its own.
 */
export const TOO_MANY: Sentence = {
  phrase: 'Muitas tentativas deste computador ou rede.',
  action: 'Espere um minuto e tente de novo.',
}
export const SIGN_IN_TOO_MANY: Sentence = FAILURES.SIGN_IN_ATTEMPTS_EXCEEDED
export const INVITE_TOO_MANY: Sentence = FAILURES.INVITATIONS_EXCEEDED
export const RECOVERY_TOO_MANY: Sentence = {
  phrase: 'Muitos pedidos deste computador ou rede.',
  action: 'Espere um minuto e tente de novo.',
}

const ROWS: Readonly<Record<string, Sentence>> = AUTH_FAILURES

export function authTextOf(code: string | undefined): Sentence | undefined {
  return code !== undefined && Object.hasOwn(ROWS, code) ? ROWS[code] : undefined
}
