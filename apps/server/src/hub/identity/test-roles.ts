import type { TestContext } from 'node:test'
import { CompanyId, PersonId } from '@conexus/hub-api'
import { silent, testConfig } from '../../platform/test-database.ts'
import { libraryCommandOn, organizationAdapter } from './auth.ts'
import { createAuth } from './public.ts'
import { ANA_OWNER, BRUNO, CARLA, hubWithMail, personOn } from './test-hub.ts'
import { NO_APPS, NO_MAIL, NO_PERSON, NO_RELEASE } from './test-kit.ts'
import { memberOn, plantCompany } from './test-library.ts'

export async function world(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  const developer = await memberOn(
    hub,
    companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  const base = `/api/companies/${companyId}`
  return { hub, ana, admin, developer, bruno, companyId, base }
}
export type World = Awaited<ReturnType<typeof world>>

/** Makes the member an administrator through the plugin's own adapter, which answers the row with its extra fields. */
export async function promoteThroughPlugin(w: World, personId: string) {
  const auth = createAuth({
    database: w.hub.test.database,
    config: testConfig(w.hub.test.runtimeUrl),
    log: silent,
    sendMail: NO_MAIL,
    apps: NO_APPS,
    releaseConversations: NO_RELEASE,
    createPerson: () => NO_PERSON,
  })
  const scope = {
    kind: 'COMPANY',
    companyId: CompanyId.parse(w.companyId),
    personId: PersonId.parse(w.ana.id),
  } as const
  return await libraryCommandOn(auth, w.hub.test.database)(scope, async () => {
    const adapter = await organizationAdapter(auth)
    const found = await adapter.findMemberByOrgId({ userId: personId, organizationId: w.companyId })
    return await adapter.updateMember(String(found?.id), 'admin')
  })
}

/** What a person who may do nothing of the company's actions reads of `may`. */
export const NO_MAY = {
  manageAgents: false,
  manageAutomations: false,
  manageCopies: false,
  manageNetwork: false,
  openAllNetwork: false,
  openConversationNetwork: false,
  proposeTreatment: false,
  approveTreatment: false,
  readDataReads: false,
  readAdminEntries: false,
  manageTeams: false,
  manageDataGrants: false,
  viewAppData: false,
  publishUnattendedWrite: false,
}
