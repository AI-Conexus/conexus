// test-company: makes the founder's "Empresa de teste" in the test Hub, or puts it back as agreed:
// `node scripts/test-company.ts <logins file>`. It goes through the Hub's open doors, the ones the
// screens use, and writes no SQL. The Hub's address is fixed on purpose: the command deletes
// Projetos, so no option reaches the production Hub. Step 1819.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { CompanyId, Role } from '@conexus/contracts'
import {
  changeMemberRole,
  createProject,
  deleteProject,
  Email,
  getInvitation,
  InvitationId,
  listCompanies,
  listProjects,
  listTeams,
  PASSWORD_LENGTH,
  PersonId,
  registerClient,
  setCompanyNickname,
  TeamId,
} from '@conexus/contracts'
import { request } from 'playwright-core'
import { z } from 'zod'
import type { Caller } from './hub-caller.ts'
import { personAt } from './hub-caller.ts'

const password = z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max)
const Logins = z.strictObject({
  operator: z.strictObject({ email: Email, password }),
  mailbox: Email,
  password,
})
export type Logins = z.infer<typeof Logins>

const HUB = { url: 'https://teste.conexus.fun', headers: { origin: 'https://teste.conexus.fun' } }
const REGISTRATION_KEY = '5f0e8a54-6c1d-4b8e-9b0f-3a7d2c9e41b6'
const COMPANY = {
  name: 'Empresa de teste',
  legalName: 'Empresa de teste Ltda',
  cnpj: '12.ABC.345/01DE-35',
  nickname: 'empresa-de-teste',
}
type Person = { nick: string; name: string; role: Role }
const OWNER: Person = { nick: 'dono', name: 'Dono de teste', role: 'owner' }
const PEOPLE: readonly Person[] = [
  OWNER,
  { nick: 'alice', name: 'Alice', role: 'admin' },
  { nick: 'dora', name: 'Dora', role: 'developer' },
  { nick: 'bia', name: 'Bia', role: 'developer' },
  { nick: 'caio', name: 'Caio', role: 'member' },
  { nick: 'edu', name: 'Edu', role: 'member' },
]
const GROUP = { name: 'Vendedores', member: 'caio' }

type Hub = { url: string; headers: Record<string, string> }
// The library's answers have no contract in `@conexus/contracts`: these read what the command needs.
const Members = z.object({
  members: z.array(
    z.object({
      id: z.string(),
      userId: PersonId,
      role: z.string(),
      user: z.object({ email: z.string() }),
    }),
  ),
})
const Invitations = z.array(z.object({ id: InvitationId, status: z.string() }))
const InvitedMember = z.object({ id: InvitationId })
const CreatedTeam = z.object({ id: TeamId })
const LIBRARY = '/api/auth/organization'

export async function resetTestCompany(hub: Hub, logins: Logins): Promise<void> {
  const [local, domain] = logins.mailbox.split('@')
  function emailOf(nick: string) {
    return `${local}+${nick}@${domain}`
  }
  const opened = new Map<string, Caller>()
  async function open(email: string) {
    const client = await request.newContext({
      baseURL: hub.url,
      extraHTTPHeaders: hub.headers,
      // Above the 75 s the Hub may take to make the company's database on the first Projeto.
      timeout: 90_000,
    })
    const person = personAt(email, client)
    opened.set(email, person)
    return person
  }
  async function as(nick: string) {
    return opened.get(emailOf(nick)) ?? (await open(emailOf(nick)))
  }
  try {
    const owner = await as('dono')
    async function register() {
      await joinFirstOwner(await open(logins.operator.email), owner, logins)
    }
    const companyId = await companyOf(owner, logins.password, register)
    // The nickname first: on a company with the right name that another holds, the Hub refuses
    // before anything is deleted.
    const params = { companyId }
    await owner.ask('PUT', setCompanyNickname.path, {
      params,
      data: { nickname: COMPANY.nickname },
    })
    await clearProjects(owner, companyId)
    await clearInvitations(owner, companyId)
    await settleMembers({ owner, companyId, secret: logins.password, emailOf, as })
    await remakeGroup(owner, companyId, emailOf)
    const dora = await as('dora')
    await dora.enter(logins.password)
    await dora.ask('POST', createProject.path, {
      params,
      data: { name: 'Pedidos' },
      key: randomUUID(),
    })
  } finally {
    await Promise.all([...opened.values()].map((person) => person.dispose()))
  }
}

/** The test company the owner owns: the one their list already holds, or the one the operator registers. */
async function companyOf(
  owner: Caller,
  secret: string,
  register: () => Promise<void>,
): Promise<CompanyId> {
  async function find() {
    for (let page: string | undefined; ; ) {
      const query: Record<string, string> = page ? { page } : {}
      const read = listCompanies.success.body.parse(
        await owner.ask('GET', listCompanies.path, { query }),
      )
      const found = read.companies.find(
        ({ company, role }) => company.name === COMPANY.name && role === 'owner',
      )
      if (found) return found.company.id
      if (read.next.kind === 'END') return undefined
      page = read.next.page
    }
  }
  const known = (await owner.enter(secret)) ? await find() : undefined
  if (known) return known
  await register()
  const made = await find()
  if (!made) throw new Error('the owner joined and the company is not in their list')
  return made
}

/** The operator registers the company with its fixed key; the owner joins by the invitation it sends. */
async function joinFirstOwner(operator: Caller, owner: Caller, logins: Logins) {
  if (!(await operator.enter(logins.operator.password)))
    throw new Error('the operator did not enter')
  const { cnpj, legalName, name } = COMPANY
  const data = { cnpj, legalName, name, ownerEmail: owner.email }
  const { client } = registerClient.success.body.parse(
    await operator.ask('POST', registerClient.path, { data, key: REGISTRATION_KEY }),
  )
  if (client.state.kind !== 'AWAITING_OWNER' || client.state.ownerInvitation.state !== 'PENDING') {
    throw new Error(
      `the company is registered and its state is ${client.state.kind}, not an owner to invite`,
    )
  }
  await joinByInvitation({
    person: owner,
    invitationId: client.state.ownerInvitation.id,
    name: OWNER.name,
    secret: logins.password,
  })
}

/** A new person makes the password, one who has it enters with it, and then they accept. */
async function joinByInvitation(who: {
  person: Caller
  invitationId: InvitationId
  name: string
  secret: string
}) {
  const { person, invitationId, name, secret } = who
  const { invitation } = getInvitation.success.body.parse(
    await person.ask('GET', getInvitation.path, { params: { invitationId } }),
  )
  if (invitation.kind === 'NEW') {
    await person.ask('POST', '/api/auth/invitation/password', {
      data: { invitationId, name, password: secret },
    })
  } else if (invitation.kind === 'HAS_PASSWORD') {
    if (!(await person.enter(secret))) throw new Error('a person with a password did not enter')
  } else if (invitation.kind !== 'INVITED') {
    throw new Error(`the invitation is ${invitation.kind}`)
  }
  await person.ask('POST', `${LIBRARY}/accept-invitation`, { data: { invitationId } })
}

async function clearProjects(owner: Caller, companyId: CompanyId) {
  const projects: { id: string; name: string }[] = []
  for (let page: string | undefined; ; ) {
    const query: Record<string, string> = page ? { page } : {}
    const read = listProjects.success.body.parse(
      await owner.ask('GET', listProjects.path, { params: { companyId }, query }),
    )
    projects.push(...read.projects)
    if (read.next.kind === 'END') break
    page = read.next.page
  }
  for (const { id, name } of projects) {
    const params = { companyId, projectId: id }
    await owner.ask('DELETE', deleteProject.path, { params, data: { name } })
  }
}

async function membersOf(owner: Caller, companyId: CompanyId) {
  const query = { organizationId: companyId }
  return Members.parse(await owner.ask('GET', `${LIBRARY}/list-members`, { query })).members
}

async function clearInvitations(owner: Caller, companyId: CompanyId) {
  const query = { organizationId: companyId }
  const listed = Invitations.parse(await owner.ask('GET', `${LIBRARY}/list-invitations`, { query }))
  for (const { id } of listed.filter(({ status }) => status === 'pending')) {
    await owner.ask('POST', `${LIBRARY}/cancel-invitation`, { data: { invitationId: id } })
  }
}

/** Who is not one of the six leaves, a wrong role is corrected, and who is missing is invited and joins. */
async function settleMembers(room: {
  owner: Caller
  companyId: CompanyId
  secret: string
  emailOf: (nick: string) => string
  as: (nick: string) => Promise<Caller>
}) {
  const { owner, companyId, secret, emailOf, as } = room
  const members = await membersOf(owner, companyId)
  const wanted = new Map(PEOPLE.map((person) => [emailOf(person.nick).toLowerCase(), person]))
  for (const { id, userId, role, user } of members) {
    const person = wanted.get(user.email.toLowerCase())
    if (!person) {
      await owner.ask('POST', `${LIBRARY}/remove-member`, {
        data: { memberIdOrEmail: id, organizationId: companyId },
      })
    } else if (person.role !== role) {
      await owner.ask('PUT', changeMemberRole.path, {
        params: { companyId, personId: userId },
        data: { from: { role }, set: { role: person.role } },
      })
    }
  }
  const here = new Set(members.map(({ user }) => user.email.toLowerCase()))
  for (const person of PEOPLE.filter(({ nick }) => !here.has(emailOf(nick).toLowerCase()))) {
    const data = { email: emailOf(person.nick), role: person.role, organizationId: companyId }
    const { id: invitationId } = InvitedMember.parse(
      await owner.ask('POST', `${LIBRARY}/invite-member`, { data }),
    )
    const joiner = await as(person.nick)
    await joinByInvitation({ person: joiner, invitationId, name: person.name, secret })
  }
}

async function remakeGroup(owner: Caller, companyId: CompanyId, emailOf: (nick: string) => string) {
  const params = { companyId }
  const { teams } = listTeams.success.body.parse(await owner.ask('GET', listTeams.path, { params }))
  for (const { id } of teams) {
    const data = { teamId: id, organizationId: companyId }
    await owner.ask('POST', `${LIBRARY}/remove-team`, { data })
  }
  const data = { name: GROUP.name, organizationId: companyId }
  const { id: teamId } = CreatedTeam.parse(
    await owner.ask('POST', `${LIBRARY}/create-team`, { data }),
  )
  const email = emailOf(GROUP.member).toLowerCase()
  const member = (await membersOf(owner, companyId)).find(
    ({ user }) => user.email.toLowerCase() === email,
  )
  if (!member) throw new Error(`${GROUP.member} is not in the company to join the group`)
  const joined = { teamId, userId: member.userId, organizationId: companyId }
  await owner.ask('POST', `${LIBRARY}/add-team-member`, { data: joined })
}

function fail(message: string): never {
  console.error(`test-company: ${message}`)
  process.exit(1)
}

async function main(file: string | undefined) {
  if (file === undefined) fail('usage: node scripts/test-company.ts <logins file>')
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    // The system's message carries the path; the code says what failed.
    const code = z.object({ code: z.string() }).safeParse(error)
    fail(`the logins file could not be read${code.success ? `: ${code.data.code}` : ''}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    // The parser's message quotes a piece of the file, which may be the password.
    fail('the logins file is not JSON')
  }
  const parsed = Logins.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, code }) => `${path.join('.')} ${code}`)
    fail(`the logins file was refused: ${issues.join('; ')}`)
  }
  await resetTestCompany(HUB, parsed.data).catch((error: unknown) => {
    fail(String(error instanceof Error ? error.message : error).split('\n')[0] ?? '')
  })
}

if (import.meta.main) await main(process.argv[2])
