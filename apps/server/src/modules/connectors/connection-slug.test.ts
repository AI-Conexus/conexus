import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { connectionSlugOf } from '@conexus/contracts'
import { codeOf, plantCompany } from '../../platform/identity/test-library.ts'
import { call, personOn } from '../../testing/test-hub.ts'
import { connectionsOn, linkMercadoLivre, linkSankhya, mercadoLivreOn } from './test-connections.ts'

function connectionOf(linked: { statusCode: number; json(): unknown }) {
  assert.equal(linked.statusCode, 201)
  return Object(linked.json()).connection
}

test('Ligar mints the slug from the name, and two named alike get distinct slugs', async (t) => {
  const { hub, fake, ana, base } = await connectionsOn(t)
  async function slugOf(name: string) {
    return connectionOf(await linkSankhya(hub, ana, base, fake.credential, undefined, name)).slug
  }
  assert.equal(await slugOf('Matriz São Paulo'), 'matriz-sao-paulo')
  assert.equal(await slugOf('Matriz Sao Paulo'), 'sankhya-matriz-sao-paulo')
  assert.equal(await slugOf('Matriz, São Paulo'), 'sankhya-matriz-sao-paulo-2')
})

test('two links at once of names alike both succeed, each with its slug', async (t) => {
  const { hub, fake, ana, base } = await connectionsOn(t)
  const names = ['Filial', 'Filial.', 'Filial!', 'Filial?']
  const linked = await Promise.all(
    names.map((name) => linkSankhya(hub, ana, base, fake.credential, undefined, name)),
  )
  assert.deepEqual(linked.map((each) => connectionOf(each).slug).sort(), [
    'filial',
    'sankhya-filial',
    'sankhya-filial-2',
    'sankhya-filial-3',
  ])
})

test('a repeat of one Ligar keeps the slug it was born with', async (t) => {
  const { hub, fake, ana, base } = await connectionsOn(t)
  const key = randomUUID()
  const first = await linkSankhya(hub, ana, base, fake.credential, key)
  const again = await linkSankhya(hub, ana, base, fake.credential, key)
  assert.equal(connectionOf(first).slug, 'matriz')
  assert.equal(Object(again.json()).connection.slug, 'matriz')
})

test('a connection linked by authorization has its slug too, and Conectar de novo keeps it', async (t) => {
  const { hub, ana, companyId } = await mercadoLivreOn(t)
  const first = Object((await linkMercadoLivre(hub, ana, companyId)).json()).connection
  assert.equal(first.slug, 'loja-1')
  const again = await linkMercadoLivre(hub, ana, companyId, { connectionId: first.id })
  assert.equal(Object(again.json()).connection.slug, 'loja-1')
})

test('a connection reads by its slug as it reads by its id, for each member', async (t) => {
  const { hub, fake, ana, bruno, carla, base } = await connectionsOn(t)
  const { id } = connectionOf(await linkSankhya(hub, ana, base, fake.credential))
  for (const person of [ana, bruno, carla]) {
    const named = await call(hub, person, 'GET', `${base}/by-slug/matriz`)
    assert.equal(named.statusCode, 200)
    assert.deepEqual(named.json(), (await call(hub, person, 'GET', `${base}/${id}`)).json())
  }
})

test('a slug of another company, or of no connection, is not found as an id is', async (t) => {
  const { hub, fake, ana, base } = await connectionsOn(t)
  const { id } = connectionOf(await linkSankhya(hub, ana, base, fake.credential))
  const davi = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  const other = await plantCompany(hub.test, davi.id)
  const otherBase = `/api/companies/${other}/connections`
  async function refused(url: string) {
    const answer = await call(hub, davi, 'GET', url)
    return [answer.statusCode, codeOf(answer)]
  }
  // In Davi's own company, and in Ana's, where he is nobody.
  assert.deepEqual(await refused(`${otherBase}/by-slug/matriz`), [404, 'CONNECTION_NOT_FOUND'])
  assert.deepEqual(await refused(`${base}/by-slug/matriz`), await refused(`${base}/${id}`))
  assert.deepEqual(await refused(`${base}/by-slug/matriz`), [404, 'NOT_FOUND'])
  const unknown = await call(hub, ana, 'GET', `${base}/by-slug/filial`)
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'CONNECTION_NOT_FOUND'])
})

function fillMigration(): string {
  const migrations = new URL('../../../migrations/', import.meta.url)
  const folder = readdirSync(migrations).find((name) => name.endsWith('_connection_slug_fill'))
  return readFileSync(new URL(`${folder}/migration.sql`, migrations), 'utf8')
}

test('the migration names the connections linked before as Ligar would, oldest first', async (t) => {
  const { hub, ana, companyId } = await connectionsOn(t)
  const davi = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  const other = await plantCompany(hub.test, davi.id)
  const long = `${'a'.repeat(39)} bcd`
  const before: [company: string, connector: string, name: string][] = [
    [companyId, 'sankhya', 'Matriz São Paulo'],
    [companyId, 'sankhya', 'Matriz Sao Paulo'],
    [companyId, 'sankhya', 'MATRIZ  SÃO  PAULO'],
    [companyId, 'sankhya', 'Matriz.São.Paulo'],
    [companyId, 'google-agenda', '!!!'],
    [companyId, 'google-agenda', '???'],
    [companyId, 'sankhya', long],
    [companyId, 'sankhya', `${long}.`],
    [companyId, 'sankhya', `${long}!`],
    [companyId, 'hubspot', 'Ação & Vendas'],
    [other, 'sankhya', 'Matriz São Paulo'],
  ]
  // As the schema migration leaves a row: the column's default, a random value.
  for (const [at, [company, connector, name]] of before.entries()) {
    await hub.test.asOwner(
      `insert into connectors.connection (id, company_id, connector_id, name, connector_version,
         state, sealed, key_id, linked_by, linked_at, attempt_key)
       values ($1, $2, $3, $4, '1', 'NEW', 'x', 'k', $5, now() - make_interval(secs => $6), $7)`,
      [randomUUID(), company, connector, name, ana.id, before.length - at, randomUUID()],
    )
  }
  await hub.test.asOwner(fillMigration())

  const taken = new Map<string, Set<string>>()
  const expected = before.map(([company, connectorId, name]) => {
    const slugs = taken.get(company) ?? new Set<string>()
    taken.set(company, slugs)
    const slug = connectionSlugOf({ name, connectorId, taken: slugs })
    slugs.add(slug)
    return { name, slug }
  })
  const rows = await hub.test.asOwner(
    'select name, slug from connectors.connection order by linked_at',
  )
  assert.deepEqual(rows, expected)
  assert.deepEqual(
    expected.slice(0, 6).map((row) => row.slug),
    [
      'matriz-sao-paulo',
      'sankhya-matriz-sao-paulo',
      'sankhya-matriz-sao-paulo-2',
      'sankhya-matriz-sao-paulo-3',
      'google-agenda',
      'google-agenda-2',
    ],
  )
})
