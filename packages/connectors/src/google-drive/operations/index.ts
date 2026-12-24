import { readsOf } from '@conexus/connector-sdk'
import { abas } from './abas.ts'
import { linhas } from './linhas.ts'
import { planilhas } from './planilhas.ts'

const ready = readsOf({ planilhas, abas, linhas })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const googleDriveOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const googleDriveSubjects = {
  planilhas: { 'pt-BR': 'Planilhas', en: 'Spreadsheets' },
} as const
