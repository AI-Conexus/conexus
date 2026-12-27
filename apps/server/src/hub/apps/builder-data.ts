import type { Statement } from '@conexus/app-contract'
import type { CompanyId, ConversationId, PersonId, ProjectId } from '@conexus/contracts'
import type { AppRead } from '../../platform/company-postgres.ts'
import { Failure } from '../../platform/failure.ts'
import type { AppCheck } from './app-check.ts'
import { checkAppRead } from './app-check.ts'
import { recordedAppRead } from './app-data-record.ts'
import { readAppData } from './app-database.ts'
import { reachesAppData } from './data-reach.ts'
import type { SendDeps } from './send.ts'
import { liveProject } from './send.ts'

type Ids = { companyId: CompanyId; projectId: ProjectId; personId: PersonId }

/** Whether the Builder's door opens to the person: an outsider and an absent Projeto are the same (security S10). */
type BuilderDataAccess = { kind: 'ADMITTED' } | { kind: 'NOT_FOUND' }

type NotFound = { kind: 'REFUSED'; code: 'NOT_FOUND' }

/** What the Builder asks of a Projeto's app data, each call admitted again before the app's database is touched. */
export type BuilderData = {
  access(ids: Ids): Promise<BuilderDataAccess>
  read(
    ids: Ids,
    statement: Statement,
    signal: AbortSignal,
    thread: ConversationId | null,
  ): Promise<AppRead | NotFound>
  check(ids: Ids, statement: Statement, signal: AbortSignal): Promise<AppCheck | NotFound>
}

/**
 * The Builder's door to the data of the Projeto's app (Capacidade 3, U1): whoever the company let
 * converse with the Builder there, a member included, and reaches everything the app's database
 * holds, reads rows and counts them as the Builder does. Admission is `useConversations` and
 * `reachesAppData`, read in the Hub before each call (S7, S8, data D22); the Dados page and its
 * routes keep `viewAppData`, which the Builder's door does not use.
 */
export function createBuilderData(deps: SendDeps): BuilderData {
  async function access(ids: Ids): Promise<BuilderDataAccess> {
    const { companyId, personId } = ids
    try {
      await deps.identity.readAs({ companyId, personId }, 'useConversations', (tx, proof) =>
        liveProject(deps, tx, ids, proof),
      )
      return (await reachesAppData(deps, ids)) === 'REACHED'
        ? { kind: 'ADMITTED' }
        : { kind: 'NOT_FOUND' }
    } catch (error) {
      if (error instanceof Failure && error.code === 'NOT_FOUND') return { kind: 'NOT_FOUND' }
      throw error
    }
  }
  const notFound: NotFound = { kind: 'REFUSED', code: 'NOT_FOUND' }
  return Object.freeze({
    access,
    async read(ids, statement, signal, thread) {
      if ((await access(ids)).kind === 'NOT_FOUND') return notFound
      const { companyId, personId, projectId } = ids
      const who = { by: 'builder', companyId, personId, projectId, thread } as const
      return recordedAppRead(deps.recordRead, who, statement, () =>
        readAppData(deps, { scope: { companyId, personId }, projectId, statement, signal }),
      )
    },
    async check(ids, statement, signal) {
      if ((await access(ids)).kind === 'NOT_FOUND') return notFound
      const { companyId, personId, projectId } = ids
      return checkAppRead(deps, { scope: { companyId, personId }, projectId, statement, signal })
    },
  })
}
