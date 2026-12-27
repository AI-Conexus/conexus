import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import {
  AgentId,
  CompanyId,
  ConnectionId,
  OperationId,
  PersonId,
  ProjectId,
  SourceReader,
} from '@conexus/contracts'
import { moveOn } from '../../modules/lakehouse/transformation/test-table-move.ts'
import type { TreatmentOn } from '../../modules/lakehouse/transformation/test-treatment.ts'
import { plantRun } from '../../modules/lakehouse/transformation/test-treatment.ts'
import { memberOn } from '../../platform/identity/test-library.ts'
import { silent } from '../../testing/test-database.ts'
import type { Person } from '../../testing/test-hub.ts'
import { BRUNO, call, post } from '../../testing/test-hub.ts'
import { recordRead } from './public.ts'

type ReadEntry = Parameters<ReturnType<typeof recordRead>>[0]

const DORA = { name: 'Dora Admin', email: 'dora@example.test' }

/** The run that built the business table `name` from its version `number`. */
async function buildFrom(on: TreatmentOn, name: string, number: number) {
  const [current] = await on.rows('select lake_id from lake.company_lake')
  const run = {
    lake: String(current?.lake_id),
    state: 'DONE',
    hours: 10 - number,
    rows: 3,
  } as const
  await plantRun(on, run, `gold__${name}`)
  await on.rows(
    `update treatment.model_run r set version_id = v.id
       from treatment.version v join treatment.model m on m.id = v.model_id
      where m.name = $1 and v.number = $2 and r.name = 'gold__' || $1 and r.version_id is null`,
    [name, number],
  )
}

async function sourceOn(t: TestContext) {
  const on = await moveOn(t)
  const companyId = CompanyId.parse(on.companyId)
  const dora = await memberOn(on.hub, companyId, DORA, 'admin')
  const bruno = await memberOn(on.hub, companyId, BRUNO, 'member')
  const recorded = recordRead({ database: on.hub.test.database, log: silent })
  // A business table that reads the source's Silver one comes from the source too.
  const venda = await on.proposed('select sankhya__notas.nunota from silver.sankhya__notas')
  await on.approved(venda.id, venda.version)
  await buildFrom(on, 'venda', 1)
  const created = await post(on.hub, on.ana, `/api/companies/${companyId}/projects`, {
    name: 'Pedidos de encomenda',
  })
  assert.equal(created.statusCode, 201, created.body)
  const projectId = ProjectId.parse(Object(created.json()).project.id)
  return { ...on, companyId, dora, bruno, recorded, projectId }
}

type Source = Awaited<ReturnType<typeof sourceOn>>

async function read(
  on: Source,
  person: Person,
  table: string,
  by: ReadEntry['by'] = 'explorer',
  {
    projectId = null,
    agentId = null,
    outcome = 'TABLE',
  }: { projectId?: ProjectId | null; agentId?: ReadEntry['agentId']; outcome?: string } = {},
) {
  const done = await on.recorded({
    companyId: on.companyId,
    personId: PersonId.parse(person.id),
    by,
    projectId,
    agentId,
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

// Criterion 3 of card #2334, "sem repetir": two readers the screen names alike are one line.
test('dois agentes salvos, que a tela chama pelo mesmo nome, são uma linha só', async (t) => {
  const on = await sourceOn(t)
  for (const agentId of [AgentId.parse(randomUUID()), AgentId.parse(randomUUID())])
    await read(on, on.bruno, 'gold.venda', 'agent', { agentId })
  assert.deepEqual(await listedBy(on, on.ana), [{ agent: 'AGENT', name: null }])
})

test('duas pessoas de mesmo nome são dois leitores', async (t) => {
  const on = await sourceOn(t)
  await on.hub.test.asOwner(`update auth.user set name = 'Bruno Reis' where id = $1`, [on.dora.id])
  await read(on, on.bruno, 'gold.venda')
  await read(on, on.dora, 'gold.venda')
  assert.deepEqual(await listedBy(on, on.ana), [
    { agent: 'EXPLORER', name: 'Bruno Reis' },
    { agent: 'EXPLORER', name: 'Bruno Reis' },
  ])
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

test('a tabela de negócio só conta pelo que a construiu: proposta aberta e versão que não rodou não', async (t) => {
  const on = await sourceOn(t)
  const um = await on.proposed('select 1 as um', 'um')
  await on.approved(um.id, um.version)
  await buildFrom(on, 'um', 1)
  await read(on, on.bruno, 'gold.um')
  assert.deepEqual(await listedBy(on, on.ana), [])

  const changed = await on.changed(um.id, 'select n.codparc from silver.sankhya__notas n')
  assert.deepEqual(await listedBy(on, on.ana), [])
  await on.approved(um.id, changed)
  assert.deepEqual(await listedBy(on, on.ana), [])

  await buildFrom(on, 'um', 2)
  assert.deepEqual(await listedBy(on, on.ana), [{ agent: 'EXPLORER', name: 'Bruno Reis' }])
})

test('mover a tabela lida não tira da lista quem leu a de negócio, construída antes da troca', async (t) => {
  const on = await sourceOn(t)
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await read(on, on.bruno, 'gold.venda')

  assert.deepEqual(await listedBy(on, on.ana), [{ agent: 'EXPLORER', name: 'Bruno Reis' }])
})

test('a leitura ao vivo da ligação conta, e a de outra ligação não', async (t) => {
  const on = await sourceOn(t)
  const other = ConnectionId.parse(randomUUID())
  for (const connectionId of [ConnectionId.parse(on.connection), other]) {
    const done = await on.recorded({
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
