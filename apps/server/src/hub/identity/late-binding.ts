import { Failure } from '../../platform/failure.ts'
import type { PersonConversationRelease } from './member-hooks.ts'
import type { ProjectApps } from './project-apps.ts'

/**
 * What the library's hooks ask of the Builder and Projects, which are made after identity (code
 * C4): each answers once `hand` has given it, and refuses before.
 */
export function lateBinding() {
  let handed: { releaseConversations: PersonConversationRelease; apps: ProjectApps } | undefined
  function given() {
    if (handed === undefined)
      throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'late' } })
    return handed
  }
  return {
    hand(later: { releaseConversations: PersonConversationRelease; apps: ProjectApps }) {
      handed = later
    },
    apps: () => given().apps,
    releaseConversations: () => given().releaseConversations,
  }
}
