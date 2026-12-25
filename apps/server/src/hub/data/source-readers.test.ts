import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import {
  CompanyId,
  ConnectionId,
  OperationId,
  PersonId,
  ProjectId,
  SourceReader,
} from '@conexus/hub-api'
import { silent } from '../../platform/test-database.ts'
import type { Person } from '../identity/test-hub.ts'
import { BRUNO, call, post } from '../identity/test-hub.ts'
import { memberOn } from '../identity/test-library.ts'
import { treatmentOn } from '../treatment/test-treatment.ts'
import { recordRead } from './public.ts'

type ReadEntry = Parameters<ReturnType<typeof recordRead>>[0]

const DORA = { name: 'Dora Admin', email: 'dora@example.test' }

async function sourceOn(t: TestContext) {
  const on = await treatmentOn(t)
  const companyId = CompanyId.parse(on.companyId)
  const dora = await memberOn(on.hub, companyId, DORA, 'admin')
  const bruno = await memberOn(on.hub, companyId, BRUNO, 'member')
  const record = recordRead({ database: on.hub.test.database, log: silent })
  // A business table that reads the source's Silver one comes from the source too.
  const venda = await on.proposed('select sankhya__notas.nunota from silver.sankhya__notas')
  await on.approved(venda.id, venda.version)
  const created = await post(on.hub, on.ana, `/api/companies/${companyId}/projects`, {
    name: 'Pedidos de encomenda',
  })
  assert.equal(created.statusCode, 201, created.body)
  const projectId = ProjectId.parse(Object(created.json()).project.id)
  return { ...on, companyId, dora, bruno, record, projectId }
}

type Source = Awaited<ReturnType<typeof sourceOn>>

async function read(
  on: Source,
  person: Person,
  table: string,
  by: ReadEntry['by'] = 'explorer',
  { projectId = null, outcome = 'TABLE' }: { projectId?: ProjectId | null; outcome?: string } = {},
) {
  const done = await on.record({
    companyId: on.companyId,
    personId: PersonId.parse(person.id),
    by,
    projectId,
    agentId: null,
    threadId: null,
    verb: 'SAMPLE',
    tables: [table],
    query: null,
    connectionId: null,
    operation: null,
    outcome,
    rows: outcome === 'TABLE' ? 1 : null,
    ms: 3,
  })
  assert.equal(done, 'RECORDED')
}

function readersOfSource(on: Source, person: Person, connectionId: string = on.connection) {
  const url = `/api/companies/${on.companyId}/connections/${connectionId}/readers`
  return call(on.hub, person, 'GET', url)
}

async function listedBy(on: Source, person: Person, connectionId?: string) {
  const response = await readersOfSource(on, person, connectionId)
  assert.equal(response.statusCode, 200, response.body)
  return SourceReader.array().parse(response.json())
}

test('quem leu o que vem da fonte: cada leitor uma vez, do mais novo ao mais velho, das três camadas', async (t) => {
  const on = await sourceOn(t)
  // Newest last: the answer is newest first.
  await read(on, on.bruno, 'bronze.sankhya__notas')
  await read(on, on.bruno, 'silver.sankhya__notas', 'app', { projectId: on.projectId })
  await read(on, on.bruno, 'gold.venda', 'assistant')
  await read(on, on.dora, 'gold.venda', 'assistant')
  await read(on, on.ana, 'bronze.sankhya__parceiros')
  await read(on, on.ana, 'gold.venda')
  await read(on, on.ana, 'gold.venda')

  assert.deepEqual(await listedBy(on, on.ana), [
    { agent: 'EXPLORER', name: 'Ana Lima' },
    { agent: 'ASSISTANT', name: null },
    { agent: 'APP', name: 'Pedidos de encomenda' },
    { agent: 'EXPLORER', name: 'Bruno Reis' },
  ])
  assert.deepEqual(await listedBy(on, on.dora), await listedBy(on, on.ana))
})

test('fica de fora a leitura recusada, a de mais de sete dias e a de outra tabela', async (t) => {
  const on = await sourceOn(t)
  await read(on, on.bruno, 'bronze.sankhya__notas', 'explorer', { outcome: 'NOT_IN_ROLE' })
  await read(on, on.bruno, 'bronze.outra_coisa')
  await read(on, on.dora, 'bronze.sankhya__notas')
  await on.hub.test.asOwner(
    `update data.data_read set at = statement_timestamp() - interval '7 days 1 minute'
      where company_id = $1 and person_id = $2`,
    [on.companyId, on.dora.id],
  )
  assert.deepEqual(await listedBy(on, on.ana), [])
  // A minute inside the week counts.
  await on.hub.test.asOwner(
    `update data.data_read set at = statement_timestamp() - interval '6 days 23 hours'
      where company_id = $1 and person_id = $2`,
    [on.companyId, on.dora.id],
  )
  assert.deepEqual(await listedBy(on, on.ana), [{ agent: 'EXPLORER', name: 'Dora Admin' }])
})

test('a leitura ao vivo da ligação conta, e a de outra ligação não', async (t) => {
  const on = await sourceOn(t)
  const other = ConnectionId.parse(randomUUID())
  for (const connectionId of [ConnectionId.parse(on.connection), other]) {
    const done = await on.record({
      companyId: on.companyId,
      personId: PersonId.parse(on.bruno.id),
      by: connectionId === other ? 'builder' : 'construtor',
      projectId: null,
      agentId: null,
      threadId: null,
      verb: 'LIVE',
      tables: [],
      query: null,
      connectionId,
      operation: OperationId.parse('consultarParceiros'),
      outcome: 'OK',
      rows: null,
      ms: 3,
    })
    assert.equal(done, 'RECORDED')
  }
  assert.deepEqual(await listedBy(on, on.ana), [{ agent: 'CONSTRUTOR', name: null }])
})

test('só Dono e Administrador sabem quem leu; o resto recebe não encontrado', async (t) => {
  const on = await sourceOn(t)
  await read(on, on.bruno, 'bronze.sankhya__notas')
  for (const person of [on.bruno]) {
    const refused = await readersOfSource(on, person)
    assert.equal(refused.statusCode, 404, refused.body)
    assert.equal(Object(refused.json()).code, 'NOT_FOUND')
  }
})
