import { readsOf } from '@conexus/connector-sdk'
import { campos } from './campos.ts'
import { projetos } from './projetos.ts'
import { tarefas } from './tarefas.ts'

export const jiraReads = readsOf({ tarefas, projetos, campos })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const jiraOperations = Object.values(jiraReads)

/** The subjects and their labels; each has a part of the skill. */
export const jiraSubjects = {
  tarefas: { 'pt-BR': 'Tarefas', en: 'Issues' },
  projetos: { 'pt-BR': 'Projetos', en: 'Projects' },
  campos: { 'pt-BR': 'Campos', en: 'Fields' },
} as const
