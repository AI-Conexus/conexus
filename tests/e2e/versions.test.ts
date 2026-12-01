import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import { TEST_APPS_DOMAIN, TEST_ORIGIN } from '../../apps/server/src/platform/test-database.ts'
import { visitApp } from './apps-edge.ts'
import type { Scenario } from './apps-journey.ts'
import {
  CARLA,
  GREEN,
  openApp,
  PURPLE,
  pedidosOf,
  publishVersion,
  RECADO,
  recados,
  scenario,
  sendPacked,
} from './apps-journey.ts'
import { openProject, PASSWORD, signIn, waitForHome } from './live-hub.ts'

// Step 9's journey: the owner sends Recados through the apps' door, the Projeto's Versões in
// Chromium list them by number, a recado is written through the real dispatcher, a second version
// goes, the first is put back and the Projeto is deleted. Cloudflare's API and Neon's are faked at their HTTP doors; the app's `db`
// runs on the test server with the login the Hub made. The app's visits carry their cookies by
// hand, as step 8's journey does: a browser route is never called for a redirect's next request
// (testing T5, T6, T14).
/** 1. Versões: nothing on the app yet; Recados 1 goes to the Prévia. The member sees the list too, and is offered nothing to publish. */
async function firstVersion(s: Scenario, pedidos: string) {
  const { page } = s.owner
  await page.goto(`${pedidos}/about?part=versions`)
  await page
    .getByText(
      'Nenhuma versão ainda. Cada versão que o Conexus monta aparece aqui, e o app abre no endereço depois do primeiro Publicar.',
    )
    .waitFor()
  await sendPacked(s, pedidos, 'recados-1')
  await page.goto(`${pedidos}/about?part=versions`)
  await page.getByText('Versão 1 · Na Prévia').waitFor()
  await s.member.page.goto(`${TEST_ORIGIN}/`)
  await signIn(s.member.page, CARLA.email, PASSWORD)
  await waitForHome(s.member.page)
  await openProject(s.member.page, 'Pedidos')
  // Carla is a member: she does not publish, and since part 2 of access nobody asks to. The badge
  // comes with the same reply that would draw Publicar, so the counts below read a loaded bar.
  await s.member.page.getByText('Versão 1 · não publicada').waitFor()
  for (const name of ['Publicar', 'Pedir para publicar']) {
    assert.equal(await s.member.page.getByRole('button', { name, exact: true }).count(), 0)
  }
  await s.member.page.goto(`${pedidos}/about?part=versions`)
  await s.member.page.getByText('Versão 1 · Na Prévia').waitFor()
}

/**
 * Abrir app, once a version is on the air, opens the app's address in a new tab and leaves the Hub
 * where it was (step 14.1, criterion 28). This browser reaches only the Hub, so the tab's first
 * request is answered here; the app's own pages are the dispatcher's, visited by hand below.
 */
async function opensAppTab(page: Page, pedidos: string, label: string) {
  await page.goto(pedidos)
  const address = `https://${label}.${TEST_APPS_DOMAIN}/`
  await page
    .context()
    .route(address, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  const link = page.getByRole('link', { name: 'Abrir app' })
  assert.equal(await link.getAttribute('href'), address)
  const at = page.url()
  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await tab.waitForURL(address)
  assert.equal(page.url(), at)
  await tab.close()
}

/** 4. Publicar esta, on Versão 1: the question says who opens the app sees it. */
async function publishVersionOneAgain(page: Page, pedidos: string) {
  await page.goto(`${pedidos}/about?part=versions`)
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Versão 1' })
    .getByRole('button', { name: 'Publicar esta' })
    .click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByText('Quem abrir o app passa a ver esta versão.').waitFor()
  await dialog.getByRole('button', { name: 'Publicar a versão 1' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

/** 5. Deleting Pedidos says the app, its database and its versions go. */
async function deletePedidos(page: Page, pedidos: string) {
  await page.goto(`${pedidos}/about`)
  await page.getByRole('button', { name: 'Apagar Projeto' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByText('O app, o banco dele e as versões vão junto com o Projeto.').waitFor()
  await dialog.getByLabel('Digite o nome do Projeto').fill('Pedidos')
  await dialog.getByRole('button', { name: 'Apagar Projeto' }).click()
  await page.getByText('Projeto apagado.').waitFor()
}

test('o roteiro de Enviar um app: enviar, gravar, segunda versão, voltar e apagar o Projeto', async (t) => {
  const s = await scenario(t)
  const { page } = s.owner
  const pedidos = await pedidosOf(s)
  await firstVersion(s, pedidos.url)
  // 2. Publicar, then Abrir app: Recados; a recado written stays for the next visit.
  await publishVersion(s, pedidos.url, 1)
  await opensAppTab(page, pedidos.url, pedidos.door.label)
  const app = await openApp(s, pedidos.door, GREEN)
  const written = await visitApp(pedidos.door, app, '/api/escreverRecado', { texto: RECADO })
  assert.equal(written.status, 200)
  assert.deepEqual(await recados(pedidos.door, app), [RECADO])
  // 3. Recados 2: another colour, and the recado is there.
  await sendPacked(s, pedidos.url, 'recados-2')
  await page.goto(`${pedidos.url}/about?part=versions`)
  await page.getByText('Versão 2 · Na Prévia').waitFor()
  await publishVersion(s, pedidos.url, 2)
  assert.deepEqual(await recados(pedidos.door, await openApp(s, pedidos.door, PURPLE)), [RECADO])
  await publishVersionOneAgain(page, pedidos.url)
  assert.deepEqual(await recados(pedidos.door, await openApp(s, pedidos.door, GREEN)), [RECADO])
  await deletePedidos(page, pedidos.url)
  const gone = await visitApp(pedidos.door, app, '/')
  assert.equal(gone.status, 404)
  assert.match(gone.text, /Este app não existe\./)
  assert.deepEqual(s.cloudflare.workers(), [], 'every version left with the Projeto')
  assert.deepEqual(s.cloudflare.bearers(), [s.hub.config.cloudflareAppsToken.reveal()])
  assert.deepEqual(s.problems, [])
})
