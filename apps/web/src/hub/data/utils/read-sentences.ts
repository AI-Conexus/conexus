import type {
  ConnectionId,
  DataReadAgent,
  DataReadEntry,
  DataReadResult,
  SourceReader,
} from '@conexus/contracts'
import { resultOf } from '@conexus/contracts'
import { clockOf, dayAndHour, dayGroupOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'

const AGENT_WORDS = {
  ASSISTANT: 'data:agent.assistant',
  BUILDER: 'data:agent.builder',
  CONSTRUTOR: 'data:agent.construtor',
  AGENT: 'data:agent.agent',
  APP: 'data:agent.app',
  EXPLORER: 'data:agent.explorer',
} as const satisfies Record<DataReadAgent, string>

/** Each agent of a read, as the filter and a row without the saved agent's name say it. */
export function agentWord(agent: DataReadAgent): string {
  return i18n.t(AGENT_WORDS[agent])
}

/** One who read a source's data: a person by name, an app by its Projeto's, the rest by the agent's word. */
export function readerText({ agent, name }: SourceReader): string {
  if (name === null) return agentWord(agent)
  return agent === 'APP' ? `${agentWord(agent)} ${name}` : name
}

/** The four words of a read's outcome (founder, P3 (a)). */
const RESULT_WORDS = {
  READ: 'data:result.read',
  NOT_FOUND: 'data:result.notFound',
  REFUSED: 'data:result.refused',
  NOT_READ: 'data:result.notRead',
} as const satisfies Record<DataReadResult, string>

export function resultName(result: DataReadResult): string {
  return i18n.t(RESULT_WORDS[result])
}

export function resultWord(outcome: string): string {
  return resultName(resultOf(outcome))
}

/** Where the read was asked (founder, P7 (a)): a Projeto deleted since has no name to give. */
export function placeOf(project: DataReadEntry['project']): string {
  if (project === null) return i18n.t('data:place.home')
  return project.name === null
    ? i18n.t('data:place.deletedProject')
    : i18n.t('data:place.project', { name: project.name })
}

/** When, as a row and the open row's title say it: "hoje, 10:02", "ontem, 18:40" or the day. */
export function whenOf(at: string, now: Date): string {
  const group = dayGroupOf(at, now)
  if (group === 'TODAY') return i18n.t('data:when.today', { clock: clockOf(at) })
  if (group === 'YESTERDAY') return i18n.t('data:when.yesterday', { clock: clockOf(at) })
  return dayAndHour(at)
}

/** The filters' menu on a phone, with how many are on. */
export function filtersLabel(on: number): string {
  return on === 0 ? i18n.t('data:filters.title') : i18n.t('data:filters.on', { on })
}

/** The names a row shows that the Registro keeps only as ids: the screen reads them from their owners. */
export type ReadNames = Readonly<{
  connection: (id: ConnectionId) => string | undefined
}>

/** Which agent read, in its word. */
export function agentOf(read: DataReadEntry): string {
  return agentWord(read.agent)
}

/** What was read: the tables, a live read's connection and operation, or a query that named none. */
export function whatOf(read: DataReadEntry, names: ReadNames): string {
  if (read.verb === 'LIVE') {
    const named = read.connection === null ? undefined : names.connection(read.connection)
    return `${named ?? i18n.t('data:connectionGone')} · ${read.operation ?? ''}`
  }
  return read.tables.length > 0 ? read.tables.join(', ') : i18n.t('data:aQuery')
}
