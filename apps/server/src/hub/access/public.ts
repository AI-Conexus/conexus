import type { CatalogSystem } from '@conexus/hub-api'
import { OperationId } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { LakeGrants } from '../../platform/aws.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { Identity, IdentityPorts } from '../identity/public.ts'
import { personOf, withinVersion } from '../identity/public.ts'
import type { DataGrantDeps } from './data-grants.ts'
import { reachOfOn } from './granted-reach.ts'
import type { LakeSources } from './lake-grants.ts'
import { createLakeGrants } from './lake-grants.ts'
import type { AccessSources } from './model.ts'
import { chosenIn } from './model.ts'
import type { Principal } from './principal.ts'
import { operationLeaf } from './reach.ts'
import { registerDataGrantRoutes } from './routes.ts'
import type { AccessView } from './view.ts'
import { viewOf } from './view.ts'

export { conditionOf, isReadersMark } from './lake-conditions.ts'
export type { LakeSources } from './lake-grants.ts'
export { createLakeGrants } from './lake-grants.ts'
export type { AccessSources, Consumer, ConsumerContext, Place } from './model.ts'
export { chosenIn } from './model.ts'
export { Principal, principalFor } from './principal.ts'
export { operationLeaf } from './reach.ts'
export type { AccessView } from './view.ts'

export type AccessDeps = Readonly<{
  database: Database
  identity: Pick<IdentityPorts, 'readAs' | 'mayUseEach'>
  sources: Pick<AccessSources, 'systems'>
}>

function targetsOf(systems: readonly CatalogSystem[]) {
  return systems.flatMap((system) =>
    [...system.reads, ...system.actions].map(({ operation }) => ({
      connectionId: system.connection,
      connectorId: system.connector,
      operationId: OperationId.parse(operation),
    })),
  )
}

/** The one door that says what a principal may use and lists it. */
export function createAccess(deps: AccessDeps) {
  async function viewFor(principal: Principal): Promise<AccessView> {
    const { companyId, personId, place } = principal
    const read = await deps.identity.readAs(
      { companyId, personId },
      'readCompany',
      async (tx, proof) => {
        const systems = await deps.sources.systems(tx, { companyId, place })
        const chosen = systems.filter((system) => chosenIn(principal.choice, system.connection))
        return { role: proof.role, systems: chosen }
      },
    )
    const person = personOf(personId, read.role)
    const speaker =
      principal.declared === undefined ? person : withinVersion(person, principal.declared)
    const targets = targetsOf(read.systems)
    const answers = await deps.identity.mayUseEach(companyId, speaker, targets)
    const allowed = new Set(
      targets
        .filter((_, index) => answers[index] === true)
        .map((target) => operationLeaf(target.connectionId, target.operationId)),
    )
    return viewOf({ systems: read.systems, allowed })
  }
  return Object.freeze({ viewOf: viewFor })
}

/**
 * The company's grants of data (card of step C, U3): Settings > Acessos writes and lists them, and
 * identity reads what one person's reach at each use (code C4).
 */
function createDataGrants(deps: DataGrantDeps) {
  return Object.freeze({
    reachOf: reachOfOn(deps),
    routes: (app: FastifyInstance) => registerDataGrantRoutes(app, deps),
  })
}

/**
 * The door of company data and the grants, whose reach identity reads at each call, and the lake's
 * marks kept in Lake Formation (card #1647): a grant of the lake asks a reconcile, as the copies' and
 * the treatment's closes and the Hub's clock do through `lakeGrants.askReconcile`.
 */
export function accessOf(deps: {
  database: Database
  identity: Pick<Identity, 'ports' | 'grantsReadBy'>
  sources: AccessDeps['sources'] & DataGrantDeps['sources']
  lakeGrants: LakeGrants
  lakeSources: LakeSources
  log: FailureLog
}) {
  const { database, log } = deps
  const lakeGrants = createLakeGrants({
    ...{ database, log, grants: deps.lakeGrants, sources: deps.lakeSources },
  })
  const of = { database, identity: deps.identity.ports, sources: deps.sources }
  const dataGrants = createDataGrants({ ...of, lakeChanged: lakeGrants.askReconcile })
  deps.identity.grantsReadBy(dataGrants.reachOf)
  return { access: createAccess(of), dataGrants, lakeGrants }
}

export type Access = ReturnType<typeof createAccess>
