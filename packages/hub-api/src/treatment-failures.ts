import { z } from 'zod'
import type { FailureRow } from './failure-row.ts'
import { USER_409, USER_422 } from './failure-row.ts'
import { LAKE_LAYERS } from './lake-layers.ts'

/** Where a SQL stops parsing, both counted from 1 (`TREATMENT_SQL_INVALID`). */
export const ProblemPosition = z.object({ line: z.int().min(1), column: z.int().min(1) })
export type ProblemPosition = z.infer<typeof ProblemPosition>

const LAYERS_SAID = `${LAKE_LAYERS.slice(0, -1).join(', ')} ou ${LAKE_LAYERS.at(-1)}`

export const TREATMENT_FAILURES = {
  TREATMENT_SQL_INVALID: { ...USER_422, phrase: 'O SQL tem um erro de escrita.' },
  TREATMENT_SQL_NOT_A_QUERY: {
    ...USER_422,
    phrase: 'Escreva um só comando, que comece com SELECT ou WITH.',
  },
  TREATMENT_SQL_TEMPLATE: { ...USER_422, phrase: 'Escreva só SQL, sem {{, {% ou {#.' },
  TREATMENT_INPUT_UNQUALIFIED: {
    ...USER_422,
    phrase: `Escreva cada tabela com a camada na frente: ${LAYERS_SAID}.`,
  },
  TREATMENT_INPUT_UNKNOWN: {
    ...USER_422,
    phrase: 'A empresa não tem uma das tabelas que o SQL lê.',
  },
  TREATMENT_INPUT_CYCLE: {
    ...USER_422,
    phrase: 'Este tratamento leria a própria tabela, direto ou por outro tratamento.',
  },
  TREATMENT_TEST_INVALID: {
    ...USER_422,
    phrase: 'Confira o teste: o que ele diz não é aceito.',
  },
  TREATMENT_NAME_TAKEN: { ...USER_409, phrase: 'Outro tratamento da empresa já tem este nome.' },
  TREATMENT_VERSION_CHANGED: {
    ...USER_409,
    phrase: 'Esta versão já não é a proposta de agora. Veja as versões.',
  },
  LAKE_NOT_READY: {
    ...USER_409,
    phrase: 'Apague e crie o lake de novo na Central.',
  },
  ALREADY_RUNNING: { ...USER_409, phrase: 'Uma rodada de tratamento já está em curso.' },
  NOTHING_TO_TREAT: { ...USER_409, phrase: 'A empresa ainda não tem tratamento para rodar.' },
  TREATMENT_WAITING_COPY: {
    ...USER_409,
    phrase:
      'A primeira cópia das tabelas ainda não terminou. O tratamento roda quando ela terminar.',
  },
} as const satisfies Record<string, FailureRow>
