import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { Manifest } from '@conexus/app-contract'
import type { Role } from '@conexus/contracts'
import { APP_SESSION_HEADER, CompanyId, PersonId, ProjectId, RunId } from '@conexus/contracts'
import { createCompanyDatabase } from '../../hub/apps/postgres/test-company-postgres.ts'
import {
  browser,
  frameHandoff,
  handoff,
  PEDIDOS_PREVIA,
  sessionOf,
} from '../../hub/apps/test-handoff.ts'
import { folder } from '../../hub/apps/test-versions.ts'
import { grantsOf } from '../access/test-grants.ts'
import { appCalls, HOST, READS } from './test-app-calls.ts'

/**
 * Empresa A where Carla holds `role` and, as a developer, was given Pedidos; the Matriz connection
 * released to the Projeto, and no published version declaring anything: only what Carla sends can
 * declare `empresas`.
 */
async function world(t: TestContext, role: Role) {
  const on = await appCalls(t, { declared: [] })
  await on.connect('Matriz')
  await on.hub.test.asOwner(
    'update auth.member set role = $3 where company_id = $1 and user_id = $2',
    [on.companyId, on.carla.id, role],
  )
  if (role === 'developer')
    await on.hub.test.asOwner(
      'insert into projects.project_member (company_id, project_id, person_id) values ($1, $2, $3)',
      [on.companyId, on.projectId, on.carla.id],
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

test('Prévia: o desenvolvedor no Projeto não lê o conector pela Prévia, mesmo com a ligação liberada e a versão declarando', async (t) => {
  const on = await world(t, 'developer')
  await carlaSends(t, on)
  const read = await carlaReadsInPreview(on)
  assert.equal(read.statusCode, 200, read.body)
  assert.deepEqual(read.json(), { kind: 'NOT_GRANTED' })
  assert.deepEqual(
    on.hub.lines.filter((line) => line.message === 'CONNECTOR_CALLED'),
    [],
  )
})

test('o membro não envia versão nem recebe o passe da Prévia ou do publicado (parte 2 do acesso)', async (t) => {
  const on = await world(t, 'member')
  await assert.rejects(carlaSends(t, on), { message: 'the version was saved' })
  const asked = await frameHandoff(on.hub, on.carla, {
    host: PEDIDOS_PREVIA,
    binding: browser().hash,
  })
  assert.equal(asked.statusCode, 404, asked.body)
  // Until the published app reads its list (U4), a member does not open it either.
  const published = await handoff(on.hub, on.carla, { host: HOST, binding: browser().hash })
  assert.equal(published.statusCode, 404, published.body)
})

test('Prévia: o desenvolvedor no Projeto com acesso à ligação lê pela Prévia; sem ele, não (etapa C, U3)', async (t) => {
  const on = await world(t, 'developer')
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

test('versão publicada: quem abre o app publicado lê como o Projeto, o manifesto é o limite (decisão C1)', async (t) => {
  const on = await world(t, 'developer')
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
