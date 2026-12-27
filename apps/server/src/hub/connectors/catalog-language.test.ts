import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATABASES, TEXT_LANGUAGES } from '@conexus/connectors'
import { Catalog, CompanyId, PersonId, ProjectId } from '@conexus/contracts'
import { principalFor } from '../../modules/access/index.ts'
import { released, SCENARIOS } from '../../modules/access/test-consumers.ts'
import { chooserAt } from '../../modules/access/test-principal.ts'
import { rolesWorld } from '../data/test-company.ts'
import { CONNECTORS } from './public.ts'

/** The Portuguese the kit declares for an operation: what the agents and the apps read. */
function declared(connector: string, operation: string) {
  const kit = CONNECTORS.find(({ id }) => id === connector)
  const found = [
    ...Object.values(kit?.readDoor ?? {}),
    ...(kit?.operations ?? []),
    ...(kit?.writes ?? []),
  ].find(({ id }) => String(id) === operation)
  return [found?.label['pt-BR'], found?.summary['pt-BR']]
}

for (const [consumer, scenario] of Object.entries(SCENARIOS)) {
  test(`o catálogo diz cada leitura e ação em português, como o kit, em ${consumer}`, async (t) => {
    const w = await rolesWorld(t)
    const principal = principalFor(await scenario.context(w))
    const described = Catalog.parse(await w.on.hub.data(principal, { thread: null }).describe())
    assert.equal(described.kind, 'CATALOG')
    if (described.kind !== 'CATALOG') return
    const said = described.systems.flatMap(({ connector, reads, actions }) =>
      [...reads, ...actions].map((one) => ({ ...one, connector: String(connector) })),
    )
    assert.ok(said.length > 0, 'the scenario lists something')
    for (const { connector, operation, label, summary } of said)
      assert.deepEqual([label, summary], declared(connector, operation), operation)
  })
}

test('a porta do Assistente lista cada leitura e escrita em português, como o kit', async (t) => {
  const w = await rolesWorld(t)
  await released(w)
  const place = { kind: 'PROJECT', projectId: ProjectId.parse(w.on.projectId) } as const
  const who = { companyId: CompanyId.parse(w.on.companyId), personId: PersonId.parse(w.on.anaId) }
  const [granted] = await w.on.hub.connectors.assistant.connections(
    chooserAt({ ...who, place }, []),
  )
  assert.ok(granted && granted.reads.length > 0 && granted.writes.length > 0)
  for (const { operation, label, summary } of [...granted.reads, ...granted.writes])
    assert.deepEqual([label, summary], declared(granted.connector, operation), operation)
})

test('cada fonte de banco do kit diz o resumo em português e em inglês', () => {
  assert.ok(DATABASES.some(({ id }) => String(id) === 'postgresql'))
  for (const { id, summary } of DATABASES)
    for (const language of TEXT_LANGUAGES)
      assert.notEqual(summary[language].trim(), '', `${id}.${language}`)
})
