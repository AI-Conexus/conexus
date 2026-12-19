import { readsOf } from '@conexus/connector-sdk'
import { mensagem } from './mensagem.ts'
import { mensagens } from './mensagens.ts'
import { rotulos } from './rotulos.ts'

const ready = readsOf({ rotulos, mensagens, mensagem })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const gmailOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const gmailSubjects = {
  mensagens: { 'pt-BR': 'Mensagens', en: 'Messages' },
  rotulos: { 'pt-BR': 'Rótulos', en: 'Labels' },
} as const
