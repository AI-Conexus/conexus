import { readsOf } from '@conexus/connector-sdk'
import { registros } from './registros.ts'

const ready = readsOf({ registros })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const meuSistemaOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const meuSistemaSubjects = { registros: 'Registros' } as const
