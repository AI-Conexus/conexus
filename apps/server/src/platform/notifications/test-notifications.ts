import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { CompanyId, PersonId, TreatmentRunId } from '@conexus/contracts'
import { MailApiUrl } from '../../infra/config/config.ts'
import { mailServer } from '../../infra/mail/test-mail.ts'
import { ModelName } from '../../modules/lakehouse/transformation/index.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { ANA_OWNER, call, hubWithLog, personOn } from '../../testing/test-hub.ts'
import { plantCompany } from '../identity/test-library.ts'

type Changes = Parameters<Hub['notify']['treatmentChanged']>[0]
type Next = { kind: 'END' } | { kind: 'MORE'; page: string }

/**
 * Empresa Teste with Ana its owner, on a Hub with no Builder behind the test: its log lines, and
 * its mail going to a fake of the provider.
 */
export async function notifying(t: TestContext) {
  const mail = await mailServer(t)
  const hub = await hubWithLog(t, (config) => ({
    ...config,
    mailApiUrl: MailApiUrl.parse(mail.url),
  }))
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  return { hub, mail, ana, companyId, company: `/api/companies/${companyId}`, lines: hub.lines }
}

/** A treatment run's changes for these people, as the close hands them to the notices: held tables. */
export function changed(
  company: { companyId: string },
  recipients: readonly string[],
  names: readonly string[],
  at = new Date(),
): Changes {
  const run = TreatmentRunId.parse(randomUUID())
  return names.map((name) => ({
    companyId: CompanyId.parse(company.companyId),
    runId: run,
    name: ModelName.parse(`silver__${name}`),
    kind: 'HELD' as const,
    recipients: recipients.map((each) => PersonId.parse(each)),
    at,
  }))
}

export type Bell = {
  notifications: {
    kind: string
    id: string
    read: boolean
    /** Null when the table left. */
    table: { layer: string; name: string; label?: string } | null
    createdAt: string
  }[]
  unread: number
  next: Next
}

/** The person's notifications in the company, a page at a time, as the bell reads them. */
export async function bellOf(hub: Hub, person: Person, company: string, page?: string) {
  const read = await call(
    hub,
    person,
    'GET',
    `${company}/notifications${page ? `?page=${page}` : ''}`,
  )
  assert.equal(read.statusCode, 200, read.body)
  const bell: Bell = Object(read.json())
  return bell
}
