import { Failure } from '../../platform/failure.ts'
import type { ReachOf } from './may-use.ts'
import type { PersonConversationRelease } from './member-hooks.ts'
import type { ProjectApps } from './project-apps.ts'

function unhanded(): never {
  throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'late' } })
}

/**
 * What identity asks of the subjects made after it (code C4): the Builder's release and the
 * Projetos' apps, for the library's hooks, and access's reading of the company's grants of data. Each
 * answers once handed, and refuses before.
 */
export function lateBinding() {
  let handed: { releaseConversations: PersonConversationRelease; apps: ProjectApps } | undefined
  let reach: ReachOf | undefined
  function given() {
    return handed ?? unhanded()
  }
  return {
    hand(later: { releaseConversations: PersonConversationRelease; apps: ProjectApps }) {
      handed = later
    },
    handReach(reachOf: ReachOf) {
      reach = reachOf
    },
    apps: () => given().apps,
    releaseConversations: () => given().releaseConversations,
    reachOf: () => reach ?? unhanded(),
  }
}
