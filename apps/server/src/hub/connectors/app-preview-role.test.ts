import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { Manifest } from '@conexus/app-contract'
import type { Role } from '@conexus/hub-api'
import { APP_SESSION_HEADER, CompanyId, PersonId, ProjectId, RunId } from '@conexus/hub-api'
import { createCompanyDatabase } from '../../platform/test-company-postgres.ts'
import { grantsOf } from '../access/test-grants.ts'
import { PEDIDOS_PREVIA, sessionOf } from '../apps/test-handoff.ts'
import { folder } from '../apps/test-versions.ts'
import { appCalls, HOST, READS } from './test-app-calls.ts'

/**
 * Empresa A where Carla holds `role`, the Matriz connection released to the Projeto, and no
 * published version declaring anything: only what Carla sends can declare `empresas`.
 */
async function world(t: TestContext, role: Role) {
  const on = await appCalls(t, { declared: [] })
  await on.connect('Matriz')
  await on.hub.test.asOwner(
    'update auth.member set role = $3 where company_id = $1 and user_id = $2',
    [on.companyId, on.carla.id, role],
  )
  return on
}

/** Carla's Builder turn sends a version that declares the `empresas` read; it becomes the Prévia's. */
async function carlaSends(t: TestContext, on: Awaited<ReturnType<typeof world>>) {
  const [neonProject] = on.hub.neon.projects()
  assert.ok(neonProject)
  on.hub.neon.ownedBy(neonProject.id, await createCompanyDatabase(t))
  const sent = await on.hub.apps.sendFromBuilder({
    companyId: CompanyId.parse(on.companyId),
    projectId: ProjectId.parse(on.projectId),
    personId: PersonId.parse(on.carla.id),
    runId: RunId.parse(randomUUID()),
    number: 2,
    folder: {
      manifest: Manifest.parse(folder({ connectors: READS }).manifest),
      files: folder({ connectors: READS }).files,
    },
  })
  assert.ok(sent !== undefined, 'the version was saved')
}

async function carlaReadsInPreview(on: Awaited<ReturnType<typeof world>>) {
  const session = await sessionOf(on.hub, on.carla, PEDIDOS_PREVIA)
  return on.read({ host: PEDIDOS_PREVIA }, { [APP_SESSION_HEADER]: session })
}

test('controle da Prévia: o administrador, ao abrir a Prévia da versão que declara a leitura de empresas, recebe OK', async (t) => {
  const on = await world(t, 'admin')
  await carlaSends(t, on)
  const read = await carlaReadsInPreview(on)
  assert.equal(read.statusCode, 200, read.body)
  const answer = Object(read.json())
  assert.equal(answer.kind, 'OK', read.body)
  assert.ok(Array.isArray(answer.value.linhas) && answer.value.linhas.length > 0)
})

for (const role of ['member', 'developer'] as const) {
  test(`Prévia: o papel ${role} não lê o conector pela Prévia, mesmo com a ligação liberada e a versão declarando`, async (t) => {
    const on = await world(t, role)
    await carlaSends(t, on)
    const read = await carlaReadsInPreview(on)
    assert.equal(read.statusCode, 200, read.body)
    assert.deepEqual(read.json(), { kind: 'NOT_GRANTED' })
    assert.deepEqual(
      on.hub.lines.filter((line) => line.message === 'CONNECTOR_CALLED'),
      [],
    )
  })
}

test('Prévia: o membro com acesso à ligação lê pela Prévia; sem ele, não (etapa C, U3)', async (t) => {
  const on = await world(t, 'member')
  const [connectionId] = (
    await on.hub.test.asOwner('select id from connectors.connection where company_id = $1', [
      on.companyId,
    ])
  ).map((row) => String(row.id))
  assert.ok(connectionId !== undefined)
  await carlaSends(t, on)
  await grantsOf(on.hub, on.companyId).set(
    on.ana,
    { kind: 'PERSON', personId: on.carla.id },
    connectionId,
    { kind: 'READ' },
  )
  const read = await carlaReadsInPreview(on)
  assert.equal(Object(read.json()).kind, 'OK', read.body)
  await grantsOf(on.hub, on.companyId).set(
    on.ana,
    { kind: 'PERSON', personId: on.carla.id },
    connectionId,
    { kind: 'NONE' },
  )
  assert.deepEqual((await carlaReadsInPreview(on)).json(), { kind: 'NOT_GRANTED' })
})

test('versão publicada: o membro sem acesso que abre o app publicado lê como quem publicou, o Dono, dentro do manifesto', async (t) => {
  const on = await world(t, 'member')
  await carlaSends(t, on)
  await on.hub.test.asOwner(
    'update apps.app set published_version_id = live_version_id where project_id = $1',
    [on.projectId],
  )
  const session = await sessionOf(on.hub, on.carla, HOST)
  const read = await on.read({}, { [APP_SESSION_HEADER]: session })
  assert.equal(read.statusCode, 200, read.body)
  assert.equal(Object(read.json()).kind, 'OK', read.body)
})
