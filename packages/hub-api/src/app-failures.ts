import type { FailureRow } from './failure-row.ts'

/** The failures of opening a Projeto's app: the dispatcher shows each on the app's host (step 8). */
export const APP_FAILURES = {
  APP_HANDOFF_INVALID: {
    category: 'USER',
    settles: true,
    status: 403,
    phrase: 'Este link de acesso não vale mais.',
    action: 'Abra o app pelo Conexus.',
    actionKind: 'NONE',
  },
  APP_SESSION_INVALID: {
    category: 'USER',
    settles: true,
    status: 401,
    phrase: 'Sua entrada neste app terminou.',
    action: 'Abra o app pelo Conexus.',
    actionKind: 'NONE',
  },
  APP_ACCESS_REFUSED: {
    category: 'USER',
    settles: true,
    status: 403,
    phrase: 'Você não tem acesso a este app.',
    action: '',
    actionKind: 'NONE',
  },
  APP_NOT_FOUND: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Este app não existe.',
    action: '',
    actionKind: 'NONE',
  },
  APP_DATA_NOT_REACHED: {
    category: 'USER',
    settles: true,
    status: 403,
    phrase: 'Você não tem acesso a todos os dados que este app usa.',
    action: 'Peça ao administrador acesso às tabelas que o app lê.',
    actionKind: 'NONE',
  },
  APP_NOT_PUBLISHED: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Este app ainda não foi publicado.',
    action: '',
    actionKind: 'NONE',
  },
  APP_PUBLISHER_NOT_IN_ROLE: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Essa pessoa não pode responder pelo app: o papel dela não publica apps.',
    action: '',
    actionKind: 'NONE',
  },
  APP_PUBLISHER_NOT_REACHED: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase:
      'Essa pessoa não pode responder pelo app: ela não tem acesso a todos os dados que ele usa.',
    action: '',
    actionKind: 'NONE',
  },
} as const satisfies Record<string, FailureRow>

/** The failures of sending a version and putting one back on the air (step 9). */
export const APP_VERSION_FAILURES = {
  APP_VERSION_SENDING: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Já tem uma versão sendo enviada neste Projeto.',
    action: 'A próxima versão do Conexus sobe quando o envio terminar.',
    actionKind: 'NONE',
  },
  APP_VERSION_FAILED: {
    category: 'THIRD_PARTY',
    settles: true,
    status: 502,
    phrase: 'A versão não entrou.',
    action: 'A próxima versão do Conexus tenta de novo.',
    actionKind: 'NONE',
  },
  APP_MIGRATION_FAILED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Uma migração do app falhou no banco.',
    action: 'Use o botão para pedir ao Conexus que corrija.',
    actionKind: 'NONE',
  },
  // The fixed list of step 15 (B, 2026-10-27).
  APP_MIGRATION_REFUSED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Uma migração do app faz o que o Conexus não confere.',
    action: 'Use o botão para pedir ao Conexus que corrija.',
    actionKind: 'NONE',
  },
  // Decision 0046: Cloudflare refuses code that does not start before any migration runs.
  APP_VERSION_NOT_STARTING: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'O app não inicia.',
    action: 'Peça ao Conexus para corrigir; a próxima versão que montar sobe sozinha.',
    actionKind: 'NONE',
  },
  APP_MIGRATION_CHANGED: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Uma migração já aplicada mudou.',
    action: 'Peça ao Conexus uma migração nova, sem mudar a que já foi aplicada.',
    actionKind: 'NONE',
  },
  // The lake data an app declares (lago 4).
  APP_DATA_NOT_FOUND: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Este app lê um dado que o lago da empresa não tem.',
    action: 'Peça ao Conexus para ler uma tabela e colunas que o lago tem.',
    actionKind: 'NONE',
  },
  APP_DATA_CHANGED: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Um nome de dado deste app lê tabelas diferentes na Prévia e na versão publicada.',
    action: 'Peça ao Conexus um nome novo para a tabela nova.',
    actionKind: 'NONE',
  },
  APP_DATA_NAME_TAKEN: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Um dado do lago tem o nome de uma tabela do próprio app.',
    action: 'Peça ao Conexus outro nome para o dado.',
    actionKind: 'NONE',
  },
  CONNECTOR_NOT_GRANTED: {
    category: 'USER',
    settles: true,
    status: 409,
    phrase: 'Este app usa um sistema que o Projeto não liberou.',
    action: 'Libere em Integrações do Projeto.',
    actionKind: 'NONE',
  },
  APP_VERSION_NOT_FOUND: {
    category: 'USER',
    settles: true,
    status: 404,
    phrase: 'Essa versão não existe mais.',
    action: '',
    actionKind: 'NONE',
  },
} as const satisfies Record<string, FailureRow>

/** The failures of reading a Projeto's app data for the Dados page (capacity 1): its database silent, or a table too wide to show. */
export const APP_DATA_FAILURES = {
  APP_DATABASE_UNAVAILABLE: {
    category: 'THIRD_PARTY',
    settles: true,
    status: 503,
    phrase: 'O banco do app não respondeu.',
    action: 'Tente de novo em instantes.',
    actionKind: 'RETRY',
  },
  APP_TABLE_TOO_WIDE: {
    category: 'USER',
    settles: true,
    status: 422,
    phrase: 'Esta tabela tem colunas demais para mostrar aqui.',
    action: 'Peça ao Conexus o que você quer ver dela.',
    actionKind: 'NONE',
  },
} as const satisfies Record<string, FailureRow>
