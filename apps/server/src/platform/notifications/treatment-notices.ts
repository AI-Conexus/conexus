import { randomUUID } from 'node:crypto'
import type { CompanyId, CompanyNickname, NoticedTable, PersonId } from '@conexus/contracts'
import { noticedTablePath } from '@conexus/contracts'
import type { PublicOrigin } from '../../infra/config/config.ts'
import type { Database, Scope } from '../../infra/database/database.ts'
import { databaseFailure } from '../../infra/database/database.ts'
import type { FailureLog, Scalar } from '../../infra/failure.ts'
import { Failure, logFailure } from '../../infra/failure.ts'
import type { SendMail } from '../../infra/mail/mail.ts'
import { portugueseOf } from '../../modules/connectors/index.ts'
import type { IdentityPorts } from '../identity/index.ts'
import { treatmentMail } from './mail.ts'
import { notification, TREATMENT_KINDS } from './schema.ts'
import type { NoticedTables, TreatmentNews } from './treatment-ports.ts'

type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'peopleNamed' | 'companyNicknameOf'>
  sendMail: SendMail
  publicOrigin: PublicOrigin
  log: FailureLog
  noticed: NoticedTables
}

/** A notice that was written, the one a person is mailed for. */
type Written = Readonly<{ change: TreatmentNews; personId: PersonId }>

/** The hour of a run reads in the zone of the copies' schedule (`COPY_TIMEZONE`). The Hub's walls
 * keep this subject off the lake's, so the value is written here and a test holds the two equal. */
const HOUR = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Sao_Paulo',
})

const KINDS = { HELD: 'TREATMENT_HELD', BACK: 'TREATMENT_BACK' } as const

function scopeOf(companyId: CompanyId, personId: PersonId): Scope {
  return { kind: 'COMPANY', companyId, personId }
}

function fieldsOf(change: TreatmentNews) {
  const { companyId, runId, name, kind } = change
  return { companyId, runId, model: name, kind: KINDS[kind] }
}

/** One person's notice of the change, once: whether this write is the new one (a repeated close writes nothing). */
async function recorded(deps: Deps, change: TreatmentNews, personId: PersonId) {
  const [inserted] = await deps.database.command(scopeOf(change.companyId, personId), (tx) =>
    tx
      .insert(notification)
      .values({
        id: randomUUID(),
        companyId: change.companyId,
        personId,
        kind: KINDS[change.kind],
        modelName: change.name,
        runId: change.runId,
        createdAt: change.at,
      })
      .onConflictDoNothing({
        target: [
          notification.companyId,
          notification.runId,
          notification.personId,
          notification.modelName,
        ],
        where: TREATMENT_KINDS,
      })
      .returning({ id: notification.id }),
  )
  return inserted !== undefined
}

/** A refused e-mail, printed with the failure's own fields and never the address (security S40). */
function mailRefused(deps: Deps, change: TreatmentNews, failure: Failure): void {
  function print(fields: Record<string, Scalar>): void {
    deps.log.error(fields, 'TREATMENT_MAIL_FAILED')
  }
  logFailure({ info: print, error: print }, failure, {
    ...fieldsOf(change),
    failure: failure.code,
  })
}

/** Where the e-mails of a company open: its tables by name under its nickname, or its by-id page while the owner has none. */
type Home = Readonly<{
  tables: ReadonlyMap<string, NoticedTable>
  nickname: CompanyNickname | null
}>

/**
 * What the table is called to the person, and where it opens: a table that left is its name, and the
 * company's page. A company with no nickname has only its by-id page, which opens no table.
 */
function placeOf(change: TreatmentNews, home: Home) {
  const { companyId, name } = change
  const { nickname } = home
  const company = nickname === null ? `/companies/${companyId}` : `/${nickname}`
  const table = home.tables.get(name)
  if (table === undefined) return { label: name.slice(name.indexOf('__') + 2), path: company }
  const label = table.layer === 'silver' ? portugueseOf(table.label) : table.name
  return { label, path: nickname === null ? company : noticedTablePath(nickname, table) }
}

async function mailed(deps: Deps, written: Written, home: Home): Promise<void> {
  const { change, personId } = written
  try {
    const named = await deps.database.read(scopeOf(change.companyId, personId), (tx) =>
      deps.identity.peopleNamed(tx, [personId]),
    )
    const to = named.get(personId)?.email
    if (to === undefined) {
      return mailRefused(
        deps,
        change,
        new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'MEMBER' } }),
      )
    }
    const { label, path } = placeOf(change, home)
    await deps.sendMail(
      await treatmentMail({
        to,
        table: label,
        kind: KINDS[change.kind],
        at: HOUR.format(change.at),
        link: `${deps.publicOrigin}${path}`,
      }),
    )
  } catch (error) {
    mailRefused(deps, change, databaseFailure(error))
  }
}

/**
 * The notice of each change for each person who may approve, then the e-mail of each notice that
 * was new. It never throws: the close that told it has committed, and a refusal is printed.
 */
export async function treatmentChanged(
  deps: Deps,
  changes: readonly TreatmentNews[],
): Promise<void> {
  const written: Written[] = []
  for (const change of changes) {
    for (const personId of change.recipients) {
      try {
        if (!(await recorded(deps, change, personId))) continue
        deps.log.info(fieldsOf(change), 'NOTIFICATION_CREATED')
        written.push({ change, personId })
      } catch (error) {
        logFailure(deps.log, databaseFailure(error), fieldsOf(change), 'TREATMENT_NOTICE_FAILED')
      }
    }
  }
  const [first] = written
  if (first === undefined) return
  const { companyId } = first.change
  const names = changes.map((change) => change.name)
  let home: Home
  try {
    home = await deps.database.read(scopeOf(companyId, first.personId), async (tx) => ({
      tables: await deps.noticed(tx, companyId, names),
      nickname: await deps.identity.companyNicknameOf(tx, companyId),
    }))
  } catch (error) {
    for (const each of written) mailRefused(deps, each.change, databaseFailure(error))
    return
  }
  for (const each of written) await mailed(deps, each, home)
}
