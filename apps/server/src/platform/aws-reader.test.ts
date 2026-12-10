import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, PersonId, TeamId } from '@conexus/hub-api'
import type { ReaderTags } from './aws-reader.ts'
import { MAX_TEAMS } from './aws-reader.ts'
import { awsRecording, TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import { OK, scripted } from './test-aws-reads.ts'
import type { Received } from './test-aws-wire.ts'
import { awsAt, session, TEST_LAKE_ID } from './test-aws-wire.ts'

// The lake and the invented company and person the recordings name (`pnpm run record-aws reads`).
const COMPANY = CompanyId.parse('U5P1647CompanyGgggggggggggggggg1')
const PERSON = PersonId.parse('PessoaTesteG0000000000000000001')
const AT = {
  company: COMPANY,
  account: TEST_AWS_ACCOUNT,
  region: TEST_AWS_REGION,
  lake: TEST_LAKE_ID,
}
const READ = {
  verb: 'TABLE',
  database: 'current',
  sql: 'select * from "concedida" limit 201',
} as const
const READER_ROLE = `arn:aws:iam::${TEST_AWS_ACCOUNT}:role/conexus-${TEST_LAKE_ID}-leitor`

function team(n: number): TeamId {
  return TeamId.parse(`Tm${String(n).padStart(28, '0')}Aa`)
}
function member(teams: readonly TeamId[], person = PERSON): ReaderTags {
  return { companyId: COMPANY, personId: person, as: { kind: 'MEMBER', teams } }
}
const MANAGER: ReaderTags = { companyId: COMPANY, personId: PERSON, as: { kind: 'MANAGER' } }

/** Sessions as the recordings give them, and every read ending at Athena's refusal of its syntax. */
function reading({ refuseReader = false } = {}) {
  return ({ action, form }: Received) => {
    if (action === 'AssumeRole')
      return refuseReader && form.get('RoleArn') === READER_ROLE
        ? awsRecording('assume-role-recusado')
        : session()
    return awsRecording('athena-sintaxe-inicio')
  }
}

/** The tags one AssumeRole asked for, in order. */
function tagsOf({ form }: Received): [string, string][] {
  const tags: [string, string][] = []
  for (let n = 1; form.has(`Tags.member.${n}.Key`); n += 1)
    tags.push([form.get(`Tags.member.${n}.Key`) ?? '', form.get(`Tags.member.${n}.Value`) ?? ''])
  return tags
}

function readerSessions(received: readonly Received[]) {
  return received.filter(
    ({ action, form }) => action === 'AssumeRole' && form.get('RoleArn') === READER_ROLE,
  )
}

test('leitor: o dono e o administrador entram com a marca de gestor; o membro, com uma etiqueta por equipe', async (t) => {
  const { reads, received } = await awsAt(t, reading())
  const some = [team(1), team(2), team(3)]
  const asked = [
    MANAGER,
    member([]),
    member(some),
    member(Array.from({ length: MAX_TEAMS }, (_, n) => team(n))),
  ]
  for (const tags of asked) await reads.read(AT, tags, READ)
  const sessions = readerSessions(received)
  assert.equal(sessions.length, 4)
  const [manager, none, three, most] = sessions.map(tagsOf)
  const who = [
    ['conexus-empresa', COMPANY],
    ['conexus-leitor', PERSON],
  ]
  assert.deepEqual(manager, [...who, ['conexus-gestor', '1']])
  assert.deepEqual(none, who)
  assert.deepEqual(three, [...who, ...some.map((id) => [`conexus-g-${id}`, '1'])])
  assert.equal(most?.length, 2 + MAX_TEAMS)
  const [first] = sessions
  assert.equal(first?.form.get('RoleSessionName'), `hub-${COMPANY}`)
  assert.equal(first?.form.get('DurationSeconds'), '900')
})

test('leitor: o membro de mais equipes do que a sessão leva não recebe sessão, e o Hub imprime a linha', async (t) => {
  const { reads, received, lines } = await awsAt(t, reading())
  const over = Array.from({ length: MAX_TEAMS + 1 }, (_, n) => team(n))
  assert.deepEqual(await reads.read(AT, member(over), READ), { kind: 'NOT_GRANTED' })
  assert.equal(received.length, 0, 'nothing reached AWS')
  const [line] = lines.filter(({ message }) => message === 'LAKE_READER_TOO_MANY_GROUPS')
  assert.deepEqual(line?.fields, {
    ...{ companyId: COMPANY, personId: PERSON },
    ...{ teams: MAX_TEAMS + 1, limit: MAX_TEAMS },
  })
  const most = await reads.read(AT, member(over.slice(1)), READ)
  assert.equal(most.kind, 'QUERY_REFUSED', 'the most a session carries is read')
})

test('leitor: a sessão é guardada pelo lago e pelo conjunto inteiro de etiquetas, e quem troca de equipe, de papel ou de pessoa entra de novo', async (t) => {
  const { reads, received } = await awsAt(t, reading())
  const asks = [
    member([team(1), team(2)]),
    member([team(2), team(1)]),
    member([team(1), team(2), team(2)]),
  ]
  for (const tags of asks) await reads.read(AT, tags, READ)
  assert.equal(readerSessions(received).length, 1, 'the same set in any order is one session')
  await reads.read(AT, member([team(1), team(3)]), READ)
  assert.equal(readerSessions(received).length, 2, 'another team is another session')
  await reads.read(AT, MANAGER, READ)
  assert.equal(readerSessions(received).length, 3, 'a manager is another session')
  await reads.read(
    AT,
    member([team(1), team(3)], PersonId.parse('OutraPessoa00000000000000000002')),
    READ,
  )
  assert.equal(readerSessions(received).length, 4, 'another person is another session')
})

test('leitor: a sessão que a AWS recusa dá UNREACHABLE e a linha leva o tipo do erro, nunca uma etiqueta', async (t) => {
  const { reads, of, lines } = await awsAt(t, reading({ refuseReader: true }))
  assert.deepEqual(await reads.read(AT, member([team(7)]), READ), { kind: 'UNREACHABLE' })
  assert.equal(of('StartQueryExecution').length, 0, 'no query without a session')
  const [line] = lines.filter(({ message }) => message === 'LAKE_READER_FAILED')
  assert.deepEqual(line?.fields, { lake: TEST_LAKE_ID, code: 'AccessDenied' })
  for (const value of [COMPANY, PERSON, team(7), 'conexus-g-'])
    assert.ok(!JSON.stringify(lines).includes(value), `a line names ${value}`)
})

test('leitor: as sessões guardadas são limitadas, e a mais antiga sai primeiro', async (t) => {
  const { reads, received } = await awsAt(t, reading())
  const people = Array.from({ length: 257 }, (_, n) =>
    PersonId.parse(`Pessoa${String(n).padStart(26, '0')}`),
  )
  for (const person of people) await reads.read(AT, member([], person), READ)
  const before = readerSessions(received).length
  assert.equal(before, 257)
  await reads.read(AT, member([], people[256]), READ)
  assert.equal(readerSessions(received).length, before, 'the newest is kept')
  await reads.read(AT, member([], people[0]), READ)
  assert.equal(readerSessions(received).length, before + 1, 'the oldest left')
})

test('leitor: sair do cache não corta a leitura em andamento de outro: quem passa do teto não derruba quem está lendo', async (t) => {
  const release = Promise.withResolvers<void>()
  const rest = scripted(OK)
  let held = false
  const { reads, of } = await awsAt(
    t,
    async (received) => {
      if (received.action === 'StartQueryExecution' && !held) {
        held = true
        await release.promise
      }
      return rest(received)
    },
    undefined,
    undefined,
    undefined,
    1,
  )
  const first = reads.read(AT, MANAGER, READ)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.equal(
    (await reads.read(AT, member([]), READ)).kind,
    'ROWS',
    'the asker past the cap reads',
  )
  release.resolve()
  assert.equal((await first).kind, 'ROWS', 'the read in flight when its client left the cache')
  assert.equal(of('StartQueryExecution').length, 2, 'it was not cut and retried by the SDK')
})
