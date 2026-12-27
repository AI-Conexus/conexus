import type { CompanyDetail, CompanyMay, PersonId } from '@conexus/contracts'
import { CompanyId, CompanyNickname } from '@conexus/contracts'
import type { QueryClient } from '@tanstack/react-query'
import type { ParsedLocation } from '@tanstack/react-router'
import { redirect } from '@tanstack/react-router'
import { idOrNotFound, readOrNotFound } from '../../../platform/hub.ts'
import type { RememberedList } from '../../../platform/remembered.ts'
import { recall, remember } from '../../../platform/remembered.ts'
import { companyByNicknameQuery, companyQuery } from '../api/queries.ts'

type Context = { queryClient: QueryClient }

async function readCompany(context: Context, companyId: CompanyId) {
  return readOrNotFound(context.queryClient.query(companyQuery(companyId)))
}

/**
 * The guard of a company's house and Configurações, at `/<nickname>` (#2136). The nickname names one
 * company for good (decision 0024), so it is resolved once and the screens read the id from the
 * route's context; the company itself is read again at each entry. The Hub answers 404 for a
 * company the person cannot open, which is not found here too. The route context gets what the Hub
 * says the person may do (`may`, and whether they invite), never the role (web W34).
 */
export async function enterHouse(input: {
  context: Context
  nickname: CompanyNickname
}): Promise<{ companyId: CompanyId; company: CompanyDetail; may: CompanyMay; mayInvite: boolean }> {
  const { queryClient } = input.context
  const named = await readOrNotFound(
    queryClient.ensureQueryData(companyByNicknameQuery(input.nickname)),
  )
  const { company, may, mayInviteAs } = await readCompany(input.context, named.company.id)
  return { companyId: company.id, company, may, mayInvite: mayInviteAs.length > 0 }
}

/**
 * A company opened by its id: every address from before #2136, `/companies/<id>/...`, and a link to
 * a company whose nickname the page does not have (another company, an invitation). It goes, with
 * the rest of the address, to the company's nickname; a company without one yet to its first
 * entry, which only its owner sees (web W33).
 */
export async function leaveCompanyId(input: {
  context: Context
  companyId: CompanyId
  location: ParsedLocation
}): Promise<never> {
  const { company } = await readCompany(input.context, input.companyId)
  const rest = input.location.href.slice(`/companies/${input.companyId}`.length)
  const welcome = /^\/welcome(?=[/?#]|$)/
  if (company.nickname === null || welcome.test(rest)) {
    const step = welcome.test(rest) ? rest.replace(welcome, '') : ''
    throw redirect({ href: `/welcome/${company.id}${step}`, replace: true })
  }
  throw redirect({ href: `/${company.nickname}${rest}`, replace: true })
}

/**
 * The guard of the first entry (web W33): anyone but the owner goes to Início; step 1 is the only
 * step until the nickname is saved, and once saved step 1 does not open again. `atStepOne` is
 * whether the navigation ends at step 1's route.
 */
export async function enterWelcome(input: {
  context: Context
  companyId: CompanyId
  atStepOne: boolean
}): Promise<void> {
  const params = { companyId: input.companyId }
  const { company, role } = await readCompany(input.context, input.companyId)
  if (role !== 'owner') throw redirect({ to: '/companies/$companyId', params, replace: true })
  const named = company.nickname !== null
  if (!named && !input.atStepOne) {
    throw redirect({ to: '/welcome/$companyId/company', params, replace: true })
  }
  if (named && input.atStepOne) {
    throw redirect({ to: '/welcome/$companyId/model-account', params, replace: true })
  }
}

const COMPANIES: RememberedList<typeof CompanyId> = { name: 'companies', id: CompanyId, keep: 1 }

/** The company this browser opened last for the person, if any. */
export function lastCompanyOf(personId: PersonId): CompanyId | undefined {
  return recall({ list: COMPANIES, personId })[0]
}

/**
 * The company a frame route remembers as the last one opened, on entering and on staying (web W30):
 * a switch only changes the company in the address, which the router calls staying.
 */
export function rememberCompany(input: { personId: PersonId; companyId: CompanyId }): void {
  remember({ list: COMPANIES, personId: input.personId, id: input.companyId })
}

/** The address parameter of a company's frame: a nickname; a word no nickname can be is not found. */
export const houseParams = {
  parse: (raw: { company: string }) => ({ company: idOrNotFound(CompanyNickname, raw.company) }),
  stringify: (params: { company: CompanyNickname }) => params,
}

/** The address parameter of a company opened by its id: one the Hub would never issue is not found. */
export const companyIdParams = {
  parse: (raw: { companyId: string }) => ({ companyId: idOrNotFound(CompanyId, raw.companyId) }),
  stringify: (params: { companyId: CompanyId }) => params,
}
