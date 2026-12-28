import { readsOf } from '@conexus/connector-sdk'
import { propriedades } from './propriedades.ts'
import { canais, paginas, visaoGeral } from './relatorios.ts'

const ready = readsOf({ propriedades, visaoGeral, canais, paginas })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const googleAnalyticsOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const googleAnalyticsSubjects = {
  visitas: { 'pt-BR': 'Visitas do site', en: 'Site visits' },
} as const
