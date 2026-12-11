import { readsOf } from '@conexus/connector-sdk'
import { eventos } from './eventos.ts'

const ready = readsOf({ eventos })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const googleAgendaOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const googleAgendaSubjects = { eventos: { 'pt-BR': 'Eventos', en: 'Events' } } as const
