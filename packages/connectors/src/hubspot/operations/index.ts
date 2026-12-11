import { readsOf } from '@conexus/connector-sdk'
import { contatos } from './contatos.ts'
import { empresas } from './empresas.ts'
import { negocios } from './negocios.ts'

const ready = readsOf({ contatos, empresas, negocios })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const hubspotOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const hubspotSubjects = {
  contatos: { 'pt-BR': 'Contatos', en: 'Contacts' },
  empresas: { 'pt-BR': 'Empresas', en: 'Companies' },
  negocios: { 'pt-BR': 'Negócios', en: 'Deals' },
} as const
