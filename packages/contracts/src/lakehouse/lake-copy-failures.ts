import type { FailureRow } from '../core/failure-row.ts'
import { USER_409, USER_422 } from '../core/failure-row.ts'

/** Failures when marking tables for the initial copy to the lake (T.13). */
export const LAKE_COPY_FAILURES = {
  COPY_LAKE_NOT_READY: {
    ...USER_409,
    phrase: 'O lake desta empresa não está pronto. Peça ao operador do Conexus.',
  },
  COPY_SOURCE_NOT_SERVED: {
    ...USER_409,
    phrase: 'A cópia para o lake ainda não serve a esta ligação.',
  },
  COPY_RUN_OPEN: {
    ...USER_409,
    phrase: 'A ligação está copiando agora. Desmarque quando a execução terminar.',
  },
  COPY_MARK_AGAIN_RUN_OPEN: {
    ...USER_409,
    phrase: 'A ligação está copiando agora. Marque de novo quando a execução terminar.',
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
  COPY_SOURCE_UNANSWERED: {
    category: 'THIRD_PARTY',
    settles: false,
    status: 503,
    phrase: 'O sistema não respondeu com a lista de tabelas.',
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
  LAKE_TABLE_MOVE_BRONZE: {
    ...USER_422,
    phrase: 'Uma tabela Bronze fica na pasta do conector.',
  },
  LAKE_TABLE_NAME_TOO_LONG: {
    ...USER_422,
    phrase: 'Nesta pasta o nome da tabela passaria de 60 caracteres.',
  },
  LAKE_TABLE_NAME_TAKEN: {
    ...USER_409,
    phrase: 'Esta pasta já tem uma tabela com este nome.',
  },
  LAKE_TABLE_MOVE_UNREWRITABLE: {
    ...USER_409,
    phrase:
      'Um tratamento escreve uma coluna com a camada e a tabela, como silver.pedidos.id. Dê um apelido à tabela no SQL dele e mova de novo.',
  },
  LAKE_TABLE_MOVE_TREATING: {
    ...USER_409,
    phrase: 'Um tratamento está rodando. Mova a tabela quando ele terminar.',
  },
  COPY_START_DATE_INVALID: {
    ...USER_422,
    phrase: 'A data não pode ser depois de hoje.',
  },
} as const satisfies Record<string, FailureRow>
