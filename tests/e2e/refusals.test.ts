import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appLogin } from '@conexus/contracts'
import pg from 'pg'
import type { Page } from 'playwright-core'
import type { DatabaseUrl } from '../../apps/server/src/infra/database/database.ts'
import { visitApp } from './apps-edge.ts'
import type { Scenario } from './apps-journey.ts'
import {
  GREEN,
  openApp,
  PURPLE,
  pedidosOf,
  projectIdOf,
  publishVersion,
  RECADO,
  recados,
  scenario,
  sendPacked,
} from './apps-journey.ts'

// Step 10's journey: Ana sends a version that writes in `db.query` and one whose Travar never
// ends, and Pedidos's Versões show the version on the air, its data and the Hub stay as they were.
// Cloudflare's API and its namespace are doubles: the API runs a script's top level on upload and
// the namespace cuts a Worker past its CPU, as record 0047 saw; the app's `db` runs on the test
// server with the login the Hub made (testing T5, T6, T14).

const FAILED_PAGE = /<h1>O app não conseguiu responder agora\.<\/h1>/

/** The recados in the company's database itself, not as the app reports them. */
async function storedRecados(
  s: Scenario,
  database: DatabaseUrl,
  pedidos: string,
): Promise<string[]> {
  const id = await projectIdOf(s, pedidos)
  const { schema, migrateLogin } = appLogin(id)
  const client = new pg.Client({ connectionString: database.reveal() })
  await client.connect()
  try {
    // The owner reaches the app's schema only as its migration login (decision 0043).
    await client.query('BEGIN')
    await client.query(`SET LOCAL ROLE "${migrateLogin}"`)
    const rows = await client.query(`SELECT texto FROM "${schema}".recado ORDER BY id`)
    await client.query('COMMIT')
    return rows.rows.map((row) => String(row.texto))
  } finally {
    await client.end()
  }
}

async function sent(s: Scenario, pedidos: string, folder: string, state: string) {
  await sendPacked(s, pedidos, folder)
  await s.owner.page.goto(`${pedidos}/about?part=versions`)
  await s.owner.page.getByText(state, { exact: true }).waitFor()
}

/** 5. Publicar esta, on Versão 2. */
async function publishVersionTwoAgain(page: Page, settings: string) {
  await page.goto(settings)
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Versão 2' })
    .getByRole('button', { name: 'Publicar esta' })
    .click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Publicar a versão 2' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

test('o roteiro de Recusar um app: grava errado, trava, e a versão boa fica', async (t) => {
  const s = await scenario(t)
  const { page } = s.owner
  const pedidos = await pedidosOf(s)
  const settings = `${pedidos.url}/about?part=versions`
  // 1. Recados 1 and 2; a recado written on Versão 2.
  await sent(s, pedidos.url, 'recados-1', 'Versão 1 · Na Prévia')
  await sent(s, pedidos.url, 'recados-2', 'Versão 2 · Na Prévia')
  await publishVersion(s, pedidos.url, 2)
  const written = await openApp(s, pedidos.door, PURPLE)
  const kept = await visitApp(pedidos.door, written, '/api/escreverRecado', { texto: RECADO })
  assert.equal(kept.status, 200)
  // 2. The write in `db.query` is on the air and refused; nothing reaches the company's database.
  await sent(s, pedidos.url, 'recados-defeito', 'Versão 3 · Na Prévia')
  await publishVersion(s, pedidos.url, 3)
  const defeito = await openApp(s, pedidos.door, GREEN)
  const refused = await visitApp(pedidos.door, defeito, '/api/escreverRecado', { texto: 'Perdido' })
  assert.equal(refused.status, 500)
  assert.deepEqual(JSON.parse(refused.text), { code: 'HANDLER_FAILED' })
  assert.deepEqual(await recados(pedidos.door, defeito), [RECADO])
  assert.deepEqual(await storedRecados(s, pedidos.companyDatabase, pedidos.url), [RECADO])
  // 3. Travar: the CPU limit cuts it well before the call's deadline, and the Hub goes on.
  await sent(s, pedidos.url, 'recados-laco', 'Versão 4 · Na Prévia')
  await publishVersion(s, pedidos.url, 4)
  const laco = await openApp(s, pedidos.door, GREEN)
  const started = Date.now()
  const cut = await visitApp(pedidos.door, laco, '/api/travar', {})
  assert.equal(cut.status, 502)
  assert.match(cut.text, FAILED_PAGE)
  assert.ok(Date.now() - started < 10_000, `cut after ${Date.now() - started} ms`)
  assert.deepEqual(await recados(pedidos.door, laco), [RECADO])
  await page.goto(`${pedidos.url}/about`)
  await page.getByRole('tab', { name: 'Versões' }).waitFor()
  // 4. Back to Versão 2: Recados works, with its recado.
  await publishVersionTwoAgain(page, settings)
  assert.deepEqual(await recados(pedidos.door, await openApp(s, pedidos.door, PURPLE)), [RECADO])
  assert.deepEqual(s.problems, [])
})
