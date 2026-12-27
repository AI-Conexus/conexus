import type { FailureRow } from '../core/failure-row.ts'

/** What goes wrong with the connection link's attempts, a session, the first person, an invitation's password and the company's nickname. */
export const IDENTITY_FAILURES = {
  SIGN_IN_ATTEMPTS_EXCEEDED: {
    category: 'USER',
    settles: true,
    status: 429,
    phrase: 'Muitas tentativas de entrada deste endereço.',
    action: 'Espere um minuto e tente de novo.',
    actionKind: 'NONE',
  },
  SESSION_REQUIRED: {
    category: 'USER',
    settles: true,
    status: 401,
    phrase: 'Sua sessão terminou.',
    action: 'Entre de novo para continuar.',
    actionKind: 'SIGN_IN',
  },
  INVITATION_STALE: {
    category: 'USER',
    settles: true,
    status: 412,
    phrase: 'Este convite mudou.',
    action: 'Recarregue a página.',
    actionKind: 'NONE',
  },
  INVITATION_PASSWORD_EXISTS: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Este e-mail já tem senha.',
    action: 'Entre com a sua senha.',
    actionKind: 'SIGN_IN',
  },
  FIRST_PERSON_EXISTS: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Já existe uma pessoa nesta instalação.',
    action: 'Entre com a pessoa que já existe.',
    actionKind: 'NONE',
  },
  COMPANY_NICKNAME_TAKEN: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Esse apelido já é usado por outra empresa.',
    action: 'Escolha outro.',
    actionKind: 'NONE',
  },
  COMPANY_NICKNAME_RESERVED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Esse apelido é reservado.',
    action: 'Escolha outro.',
    actionKind: 'NONE',
  },
  COMPANY_NICKNAME_SET: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'O apelido já foi escolhido.',
    action: '',
    actionKind: 'NONE',
  },
  // The screens open the setup before any Projeto, so only a client out of step meets this.
  COMPANY_SETUP_PENDING: {
    category: 'SYSTEM',
    settles: true,
    status: 409,
    phrase: 'A empresa ainda não escolheu o apelido.',
    action: 'O dono escolhe o apelido ao entrar na empresa.',
    actionKind: 'NONE',
  },
} as const satisfies Record<string, FailureRow>
