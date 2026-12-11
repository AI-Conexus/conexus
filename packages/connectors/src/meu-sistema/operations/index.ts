import { readsOf } from '@conexus/connector-sdk'
import { registros } from './registros.ts'

const ready = readsOf({ registros })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const meuSistemaOperations = Object.values(ready)

// meu-sistema.invalid: the subjects of this system.
/** The subjects and their labels; each has a part of the skill. */
export const meuSistemaSubjects = { registros: { 'pt-BR': 'Registros', en: 'Records' } } as const
