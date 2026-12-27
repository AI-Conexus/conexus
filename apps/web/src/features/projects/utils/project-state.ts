import type { ProjectSummary } from '@conexus/contracts'
import { i18n } from '../../../platform/i18n.ts'

/** What a Projeto's app is, in the words a person reads: published, still being built, or not begun. */
export type ProjectState =
  | { kind: 'PUBLISHED'; version: number }
  | { kind: 'BUILDING'; version: number }
  | { kind: 'NO_APP' }

export function projectStateOf(
  project: Pick<ProjectSummary, 'appVersion' | 'publishedVersion'>,
): ProjectState {
  if (project.publishedVersion !== null) {
    return { kind: 'PUBLISHED', version: project.publishedVersion }
  }
  if (project.appVersion !== null) return { kind: 'BUILDING', version: project.appVersion }
  return { kind: 'NO_APP' }
}

/** The sentence a list of Projetos says when it holds none: Início's block. */
export const NO_PROJECTS = i18n.t('projects:none.sentence')
/** The empty "Todos os projetos" says it once, as its title: `NO_PROJECTS` without its full stop. */
export const NO_PROJECTS_TITLE = i18n.t('projects:none.title')
/** What "Todos os projetos" says under its title. */
export const PROJECTS_SENTENCE = i18n.t('projects:none.text')
/** The way out of the empty page, to where a person asks for an app. */
export const ASK_ON_HOME = i18n.t('projects:none.orAsk')

/** The tone of a state's stamp: only a published app is a success. */
export function projectStateTone(state: ProjectState): 'success' | 'neutral' {
  return state.kind === 'PUBLISHED' ? 'success' : 'neutral'
}

export function projectStateText(state: ProjectState): string {
  switch (state.kind) {
    case 'PUBLISHED':
      return i18n.t('projects:status.published', { version: state.version })
    case 'BUILDING':
      return i18n.t('projects:status.building', { version: state.version })
    case 'NO_APP':
      return i18n.t('projects:status.noApp')
    default:
      return state satisfies never
  }
}
