import type { CompanyNickname, PersonId } from '@conexus/contracts'
import { Company, CompanyDetail, CompanyId, Membership, PAGE_SIZE } from '@conexus/contracts'
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { AppsDomain } from '../../infra/config/config.ts'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import { admit, mayInviteAs, mayOperate } from './admission.ts'
import { company, member, user } from './schema.ts'

const PersonRole = z.object({ role: z.string().nullable() })

/**
 * A company the person can open: any once it has its nickname, and before that only its owner's,
 * who chooses it (security S10). The others do not see it, as an unknown company.
 */
const opens = or(eq(member.role, 'owner'), isNotNull(company.nickname))

/**
 * The person's companies. The library's tables carry no row policy, so the read needs no scope: the
 * filter by the person is the guard (card auth-do-zero, U6).
 */
export function readMemberships(database: Database, personId: PersonId, page: string | undefined) {
  return database.installationRead(async (tx) => {
    const key = pageKey(page, CompanyId)
    const rows = await tx
      .select({ id: company.id, name: company.name, role: member.role })
      .from(member)
      .innerJoin(company, eq(member.organizationId, company.id))
      .where(
        and(
          eq(member.userId, personId),
          isNull(company.deletingSince),
          opens,
          after(sql`(${company.name}, ${company.id})`, key, (id) =>
            tx
              .select({ name: company.name, id: company.id })
              .from(company)
              .innerJoin(member, eq(member.organizationId, company.id))
              .where(and(eq(company.id, id), eq(member.userId, personId), opens)),
          ),
        ),
      )
      .orderBy(asc(company.name), asc(company.id))
      .limit(PAGE_SIZE + 1)
    const memberships = rows.map((row) =>
      Membership.parse({ company: { id: row.id, name: row.name }, role: row.role }),
    )
    const listed = pageOf(memberships, (row) => row.company.id)
    const [named] = await tx.select({ role: user.role }).from(user).where(eq(user.id, personId))
    const person = PersonRole.optional().parse(named)
    return {
      companies: listed.rows,
      mayOperate: mayOperate(person?.role),
      next: listed.next,
    }
  })
}

const named = { id: company.id, name: company.name }

export async function companyById(tx: ReadTx, companyId: CompanyId): Promise<Company> {
  const [row] = await tx.select(named).from(company).where(eq(company.id, companyId))
  return Company.parse(row)
}

/** The company as its own pages read it, with the domain its apps' addresses end in. */
export async function companyDetailOf(
  tx: ReadTx,
  input: { companyId: CompanyId; appsDomain: AppsDomain },
): Promise<CompanyDetail> {
  const [row] = await tx
    .select({ id: company.id, name: company.name, nickname: company.nickname })
    .from(company)
    .where(eq(company.id, input.companyId))
  return CompanyDetail.parse({ ...row, appsDomain: input.appsDomain })
}

/**
 * The company, the caller's role in it, the roles the caller may invite with and what the role may
 * do. `may` is what the admission read, the answers the routes admit by (code C26); the action
 * that publishes a write that runs without asking is no route's.
 */
export function readCompany(
  database: Database,
  input: { personId: PersonId; companyId: CompanyId; appsDomain: AppsDomain },
) {
  const { appsDomain, ...scope } = input
  return database.read({ kind: 'COMPANY', ...scope }, async (tx) => {
    const admitted = await admit({ tx, ...scope, action: 'readCompany' })
    const detail = await companyDetailOf(tx, { companyId: admitted.companyId, appsDomain })
    if (detail.nickname === null && admitted.role !== 'owner') {
      throw new Failure('NOT_FOUND', { details: { reason: 'NO_NICKNAME' } })
    }
    return {
      company: detail,
      role: admitted.role,
      mayInviteAs: mayInviteAs(admitted),
      may: {
        manageCopies: admitted.may('manageCopies'),
        manageNetwork: admitted.may('manageNetwork'),
        openAllNetwork: admitted.may('openAllNetwork'),
        proposeTreatment: admitted.may('proposeTreatment'),
        approveTreatment: admitted.may('approveTreatment'),
        readDataReads: admitted.may('readDataReads'),
        readAdminEntries: admitted.may('readAdminEntries'),
        manageTeams: admitted.may('manageTeams'),
        manageDataGrants: admitted.may('manageDataGrants'),
        viewAppData: admitted.may('viewAppData'),
        build: admitted.may('readProjects'),
        manageCompanyAppAccess: admitted.may('manageCompanyAppAccess'),
      },
    }
  })
}

/**
 * `readCompany` of the company that took the nickname. The library's table has no row policy, so the
 * id is found with no scope, and the admission of `readCompany` decides who sees it: a nickname
 * nobody took and a company the person cannot open are one not-found (S10).
 */
export async function readCompanyByNickname(
  database: Database,
  input: { personId: PersonId; nickname: CompanyNickname; appsDomain: AppsDomain },
) {
  const { nickname, ...asked } = input
  const [row] = await database.installationRead((tx) =>
    tx.select({ id: company.id }).from(company).where(eq(company.nickname, nickname)),
  )
  if (row === undefined) throw new Failure('NOT_FOUND', { details: { reason: 'NO_COMPANY' } })
  return readCompany(database, { ...asked, companyId: CompanyId.parse(row.id) })
}
