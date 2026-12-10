import type { FailureRow } from './failure-row.ts'
import { USER_409, USER_422 } from './failure-row.ts'

/** The failures of marking a connection's tables for the lake copy (step "A primeira cópia chega ao lago", T.13). */
export const LAKE_COPY_FAILURES = {
  COPY_LAKE_NOT_READY: {
    ...USER_409,
    phrase: 'O lago desta empresa não está pronto. Peça ao operador do Conexus.',
  },
  COPY_RUN_OPEN: {
    ...USER_409,
    phrase: 'A ligação está copiando agora. Desmarque quando a rodada terminar.',
  },
  COPY_NAME_TAKEN: {
    ...USER_409,
    phrase: 'Outra tabela da empresa já tem este nome.',
  },
  COPY_NAME_FIXED: {
    ...USER_409,
    phrase: 'Uma tabela já copiada guarda o nome que tinha quando foi marcada.',
  },
  COPY_AWS_UNAVAILABLE: {
    category: 'THIRD_PARTY',
    settles: false,
    status: 503,
    phrase: 'Não deu para falar com a AWS agora.',
    action: 'Tente de novo em alguns minutos.',
    actionKind: 'RETRY',
  },
  COPY_TABLE_NOT_DECLARED: {
    ...USER_422,
    phrase: 'Este sistema não oferece essa tabela para copiar.',
  },
  COPY_NAME_INVALID: {
    ...USER_422,
    phrase: 'Use letras minúsculas sem acento, números e _, até 60.',
  },
  LAKE_FOLDER_NAME_TAKEN: {
    ...USER_409,
    phrase: 'Esta camada já tem uma pasta com este nome.',
  },
  LAKE_FOLDER_NAME_INVALID: {
    ...USER_422,
    phrase: 'Use letras minúsculas sem acento, números e _, com __ antes da subpasta, até 57.',
  },
  LAKE_FOLDER_TOO_DEEP: {
    ...USER_422,
    phrase: 'Uma pasta pode ter só um nível de subpasta.',
  },
  COPY_START_DATE_INVALID: {
    ...USER_422,
    phrase: 'A data não pode ser depois de hoje.',
  },
} as const satisfies Record<string, FailureRow>
