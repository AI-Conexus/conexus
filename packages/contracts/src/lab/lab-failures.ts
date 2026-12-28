import type { FailureRow } from '../core/failure-row.ts'
import { USER_409 } from '../core/failure-row.ts'

/** Why the Lab did not start a comparison: nothing ran and nothing was spent (card #2578, state 10). */
export const LAB_FAILURES = {
  LAB_NOT_CONFIGURED: { ...USER_409, phrase: 'O Lab não tem empresa de teste configurada.' },
  LAB_NO_MODEL_ACCOUNT: { ...USER_409, phrase: 'Nenhuma conta de modelo conectada.' },
  LAB_JUDGE_NOT_CALIBRATED: { ...USER_409, phrase: 'O juiz ainda não foi conferido.' },
  LAB_DATA_NOT_READY: { ...USER_409, phrase: 'Os dados de teste não estão prontos.' },
  LAB_ALREADY_RUNNING: { ...USER_409, phrase: 'Já há uma comparação rodando.' },
  LAB_MAXIMUM_TOO_LOW: { ...USER_409, phrase: 'O custo previsto passa do máximo.' },
} as const satisfies Record<string, FailureRow>
