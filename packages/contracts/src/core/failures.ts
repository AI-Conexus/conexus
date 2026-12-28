import { z } from 'zod'
import { APP_DATA_FAILURES, APP_FAILURES, APP_VERSION_FAILURES } from '../apps/app-failures.ts'
import { CONNECTOR_FAILURES } from '../connectors/connector-failures.ts'
import {
  AGENT_FAILURES,
  ProblemAgents,
  ProblemField,
  ProblemReason,
} from '../conversations/agent-failures.ts'
import { CONVERSATION_FAILURES } from '../conversations/conversation-failures.ts'
import { CAPACITY } from '../identity/capacity.ts'
import { IDENTITY_FAILURES } from '../identity/identity-failures.ts'
import { PEOPLE_FAILURES } from '../identity/people-failures.ts'
import { LAB_FAILURES } from '../lab/lab-failures.ts'
import { LAKE_COPY_FAILURES } from '../lakehouse/lake-copy-failures.ts'
import { ProblemPosition, TREATMENT_FAILURES } from '../lakehouse/treatment-failures.ts'
import { MODEL_ACCOUNT_FAILURES } from '../model-accounts/model-account-failures.ts'
import { COMPANY_FAILURES } from '../operations/company-failures.ts'
import { PROJECT_FAILURES } from '../projects/project-failures.ts'
import type { FailureRow } from './failure-row.ts'

export const FAILURES = {
  INTERNAL_UNEXPECTED: {
    category: 'SYSTEM',
    settles: false,
    status: 500,
    phrase: 'Algo deu errado dentro do Conexus.',
    action: 'O erro foi registrado. Avise quem cuida do Conexus.',
    actionKind: 'NONE',
  },
  // Never sent by the Hub: the client says it when no answer arrives at all.
  HUB_UNREACHABLE: {
    category: 'SYSTEM',
    settles: false,
    status: 503,
    phrase: 'Não deu para falar com o Conexus.',
    action: 'Confira a sua conexão e tente de novo.',
    actionKind: 'RETRY',
  },
  NOT_FOUND: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Não encontramos o que você procurou.',
    action: 'Confira o endereço.',
    actionKind: 'INITIAL',
  },
  REQUEST_ORIGIN_REFUSED: {
    category: 'USER',
    settles: true,
    status: 403,
    phrase: 'O Conexus recusou um pedido que não veio das suas páginas.',
    action: 'Abra o Conexus pelo endereço dele.',
    actionKind: 'NONE',
  },
  REQUEST_MEDIA_TYPE_REFUSED: {
    category: 'USER',
    settles: true,
    status: 415,
    phrase: 'O Conexus não aceita pedidos nesse formato.',
    action: 'Abra o Conexus pelo endereço dele.',
    actionKind: 'NONE',
  },
  REQUEST_TOO_LARGE: {
    category: 'USER',
    settles: true,
    status: 413,
    phrase: 'O pedido passou do tamanho que o Conexus aceita.',
    action: 'Envie menos de uma vez.',
    actionKind: 'NONE',
  },
  ...IDENTITY_FAILURES,
  ...CONVERSATION_FAILURES,
  REQUEST_MALFORMED: {
    category: 'USER',
    settles: true,
    status: 400,
    phrase: 'O Conexus não entendeu o pedido.',
    action: 'Recarregue a página e tente de novo.',
    actionKind: 'RETRY',
  },
  CONFIG_INVALID: {
    category: 'SYSTEM',
    settles: false,
    status: 500,
    phrase: 'O Conexus não iniciou porque a configuração está errada.',
    action: 'Corrija o valor que o registro aponta e inicie de novo.',
    actionKind: 'NONE',
  },
  DATABASE_UNAVAILABLE: {
    category: 'SYSTEM',
    settles: false,
    status: 503,
    phrase: 'O banco do Conexus não respondeu.',
    action: 'O erro foi registrado. Avise quem cuida do Conexus.',
    actionKind: 'NONE',
  },
  DATABASE_BEHIND: {
    category: 'SYSTEM',
    settles: false,
    status: 500,
    phrase: 'O Conexus não iniciou porque falta uma migração no banco.',
    action: 'Rode a migração e inicie de novo.',
    actionKind: 'NONE',
  },
  DATABASE_MIGRATION_CHANGED: {
    category: 'SYSTEM',
    settles: false,
    status: 500,
    phrase: 'O Conexus não iniciou porque uma migração já aplicada mudou.',
    action: 'Volte o arquivo da migração ao que era e publique de novo.',
    actionKind: 'NONE',
  },
  MAIL_UNAVAILABLE: {
    category: 'THIRD_PARTY',
    settles: true,
    status: 502,
    phrase: 'O e-mail não pôde ser enviado agora.',
    action: 'Tente de novo daqui a pouco.',
    actionKind: 'NONE',
  },
  MACHINE_UNAVAILABLE: {
    category: 'THIRD_PARTY',
    settles: true,
    status: 503,
    phrase: 'Não consegui ligar a máquina agora. Sua conversa está guardada.',
    action: 'Tente de novo em alguns minutos.',
    actionKind: 'RETRY',
  },
  MAIL_BOUNCED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Esse endereço não recebe e-mails.',
    action: 'Confira o e-mail e convide de novo.',
    actionKind: 'NONE',
  },
  IDEMPOTENCY_CONFLICT: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Este pedido já foi feito com outros dados.',
    action: 'Recarregue a página.',
    actionKind: 'NONE',
  },
  // The card gives these two a phrase and no action: the screen shows them on the field.
  MEMBER_EXISTS: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Essa pessoa já está na empresa.',
    action: '',
    actionKind: 'NONE',
  },
  INVITATION_ROLE_REFUSED: {
    category: 'USER',
    settles: true,
    status: 403,
    phrase: 'Você não pode convidar com esse papel.',
    action: '',
    actionKind: 'NONE',
  },
  INVITATIONS_EXCEEDED: {
    category: 'USER',
    settles: true,
    status: 429,
    phrase: 'Muitos convites seguidos.',
    action: 'Espere um pouco e tente de novo.',
    actionKind: 'NONE',
  },
  LAKE_READS_EXCEEDED: {
    category: 'USER',
    settles: true,
    status: 429,
    phrase: 'Muitas leituras do lake seguidas.',
    action: 'Espere um minuto e tente de novo.',
    actionKind: 'NONE',
  },
  INVITATION_CLOSED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Este convite não vale mais.',
    action: 'Peça um novo a quem convidou você.',
    actionKind: 'NONE',
  },
  INVITATIONS_FULL: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: `A empresa já tem ${CAPACITY.openInvitations} convites pendentes.`,
    action: 'Espere aceitarem.',
    actionKind: 'NONE',
  },
  COMPANY_FULL: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: `A empresa já tem ${CAPACITY.members} pessoas.`,
    action: 'Fale com quem convidou você.',
    actionKind: 'NONE',
  },
  // The registration's own refusals: the two on a field show no action, as the card says.
  ...COMPANY_FAILURES,
  ...PEOPLE_FAILURES,
  // Etapa C, U3: a grant whose person or group, or whose connection or table, left meanwhile.
  DATA_GRANT_TARGET_GONE: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Essa pessoa ou esse grupo não existe mais.',
    action: 'Recarregue a página.',
    actionKind: 'NONE',
  },
  WRITE_STALE: {
    category: 'USER',
    settles: true,
    status: 412,
    phrase: 'Isto mudou depois que você abriu.',
    action: 'Sua alteração não foi salva.',
    actionKind: 'NONE',
  },
  MEMBER_NOT_FOUND: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Essa pessoa não está mais na empresa.',
    action: 'Recarregue a página.',
    actionKind: 'NONE',
  },
  DATA_GRANT_RESOURCE_GONE: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Esse dado não existe mais.',
    action: 'Recarregue a página.',
    actionKind: 'NONE',
  },
  NOT_IN_ROLE: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Seu papel não pode usar a ferramenta {operation}.',
    action: 'Peça a quem tem esse acesso para publicar, ou tire a ferramenta.',
    actionKind: 'NONE',
  },
  NETWORK_DOMAIN_INVALID: {
    category: 'USER',
    settles: true,
    status: 400,
    phrase: 'Este domínio não pode ser liberado.',
    action: '',
    actionKind: 'NONE',
  },
  ...PROJECT_FAILURES,
  ...APP_FAILURES,
  ...APP_VERSION_FAILURES,
  ...APP_DATA_FAILURES,
  ...LAB_FAILURES,
  ...MODEL_ACCOUNT_FAILURES,
  ...CONNECTOR_FAILURES,
  ...LAKE_COPY_FAILURES,
  ...TREATMENT_FAILURES,
  ...AGENT_FAILURES,
} as const satisfies Record<string, FailureRow>

export type FailureCode = keyof typeof FAILURES

/** The media type every failure leaves in, a `Problem` body (code C50). */
export const PROBLEM_MEDIA_TYPE = 'application/problem+json'

export const Problem = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string().refine((code): code is FailureCode => Object.hasOwn(FAILURES, code)),
  traceId: z.string(),
  /** The person a failure names in its phrase, where the row has `{person}` (`RUN_BUSY`). */
  person: z.string().optional(),
  /** The label of the operation a refusal names in its phrase, where the row has `{operation}` (`NOT_IN_ROLE`). */
  operation: z.string().optional(),
  /** RFC 9457 extension members, each written only by the refusal that owns it (step 24.3). */
  field: ProblemField.optional(),
  reason: ProblemReason.optional(),
  agents: ProblemAgents.optional(),
  /** The table a treatment refusal names, as `area.table`; `TREATMENT_INPUT_UNQUALIFIED` gives it as the SQL writes it. */
  table: z.string().optional(),
  position: ProblemPosition.optional(),
  /** The place, from 0, of the test of the request that a treatment refusal names. */
  test: z.int().min(0).optional(),
  /** The first part of the body that a `REQUEST_MALFORMED` refuses, as a JSON Pointer (`/tests/0/column`): names and places of the contract, never a value. Only for an operation with `namesRefusedPath`. */
  path: z.string().optional(),
})
export type Problem = z.infer<typeof Problem>

/** The phrase of a failure row, with the person and the operation it names put in place of `{person}` and `{operation}`. */
export function phraseOf(code: FailureCode, person?: string, operation?: string): string {
  return FAILURES[code].phrase
    .replace('{person}', person ?? 'outra pessoa')
    .replace('{operation}', operation?.replace(/\.+$/, '') ?? 'essa operação')
}
