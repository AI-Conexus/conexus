import { readsOf } from '@conexus/connector-sdk'
import { consultas, desempenho, paginas } from './relatorios.ts'
import { sites } from './sites.ts'

const ready = readsOf({ sites, desempenho, consultas, paginas })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const searchConsoleOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const searchConsoleSubjects = {
  busca: { 'pt-BR': 'Busca no Google', en: 'Google Search' },
} as const
