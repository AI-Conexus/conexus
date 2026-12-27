import assert from 'node:assert/strict'
import { TreatedTables } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { dayOfRuns, FELL, ran, treated } from '../../runs/test-runs.ts'
import { venda, version } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, treatedTable } from '../test-hub.tsx'

const server = hubServer()
const CATALOG_ROOT = `${LIST}/catalog`

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('a raiz do Catálogo mostra Catálogo, As camadas agora e o pé', async () => {
  openData(server, { tables: [lakeTable()] }, CATALOG_ROOT)
  const main = await page()
  expect(await main.findByRole('heading', { level: 1, name: 'Catálogo' })).toBeTruthy()
  expect(await main.findByRole('heading', { name: 'As camadas agora' })).toBeTruthy()
  for (const layer of ['Bronze', 'Prata', 'Ouro']) {
    expect(await main.findByRole('heading', { name: layer })).toBeTruthy()
  }
  expect(
    await main.findByText(/^1 tabela em 3 camadas\. A árvore fica no painel ao lado\.$/),
  ).toBeTruthy()
  expect(main.queryByRole('region', { name: 'Precisa de você' })).toBeNull()
})

test('o cartão Apps vem depois do Ouro e abre a camada Apps', async () => {
  openData(
    server,
    {
      tables: [lakeTable()],
      appTables: () => ({
        apps: [
          {
            project: { id: 'a'.repeat(32), name: 'Arquivo' },
            tables: { kind: 'COUNTED', count: 3 },
          },
        ],
      }),
    },
    CATALOG_ROOT,
  )
  const main = await page()
  const layers = within(await main.findByRole('region', { name: 'As camadas agora' }))
  const apps = await layers.findByRole('link', { name: /^Apps\b/ })
  expect(within(apps).getByText('3 tabelas em 1 app')).toBeTruthy()
  expect(apps.getAttribute('href')).toBe(`${CATALOG_ROOT}?layer=apps`)
  expect(
    layers.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
  ).toEqual(['Bronze', 'Prata', 'Ouro', 'Apps'])
  expect(
    layers
      .getByRole('link', { name: /^Ouro\b/ })
      .closest('section')
      ?.querySelectorAll('[data-slot=layer-cable]'),
  ).toHaveLength(2)
})

test('sem viewAppData o Catálogo não mostra o cartão Apps nem pergunta', async () => {
  const appTables = vi.fn(() => ({ apps: [] }))
  openData(server, { tables: [lakeTable()], appTables }, CATALOG_ROOT, 'member')
  const main = await page()
  await waitFor(() =>
    expect(main.getAllByRole('link', { name: /^(Bronze|Prata|Ouro)\b/ })).toHaveLength(3),
  )
  expect(main.queryByRole('link', { name: /^Apps\b/ })).toBeNull()
  expect(appTables).not.toHaveBeenCalled()
})

test('a raiz do Catálogo, com um sistema ligado e nenhuma tabela, mostra as camadas e não o ligar', async () => {
  openData(server, { tables: [] }, CATALOG_ROOT)
  const main = await page()
  expect(await main.findByRole('heading', { name: 'As camadas agora' })).toBeTruthy()
  expect(await main.findByRole('heading', { name: 'Bronze' })).toBeTruthy()
  expect(main.queryByText('Nenhum sistema ligado ainda')).toBeNull()
})

test('a raiz do Catálogo, sem nenhum sistema, manda ligar um', async () => {
  openData(server, { connections: [], tables: [] }, CATALOG_ROOT)
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Ligar um sistema' })).toBeTruthy()
  expect(main.queryByRole('heading', { name: 'As camadas agora' })).toBeNull()
})

test('com uma ligação caída, Precisa de você traz a frase da queda e Religar', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, CATALOG_ROOT)
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(attention.getByText('bronze.sankhya__notas')).toBeTruthy()
  expect(attention.getByRole('alert').textContent).toMatch(
    /^Matriz caiu em \d\d\/\d\d às \d\d:\d\d\. 1 tabela caiu com ele\. Nada se perdeu\.$/,
  )
  expect(
    (await attention.findByRole('link', { name: 'Copiar de novo' })).getAttribute('href'),
  ).toBe(`/${COMPANY.nickname}/data/sources/matriz`)
})

test('sem nenhuma tabela, o Catálogo manda ligar um sistema', async () => {
  openData(server, { connections: [] }, CATALOG_ROOT)
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Ligar um sistema' })).toBeTruthy()
})

test('a árvore do painel é a do Catálogo, com Lugares de Dados no alto', async () => {
  openData(server, { tables: [lakeTable()] }, CATALOG_ROOT)
  const nav = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect(await nav.findByRole('link', { name: 'Lugares de Dados' })).toBeTruthy()
  expect(nav.getByRole('searchbox', { name: 'Buscar nos dados' })).toBeTruthy()
})

test('o membro conta o que lê', async () => {
  const silver = treatedTable('silver', '44444444-4444-4444-8444-444444444444', null)
  const granted = TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables: [silver] })
  openData(server, { granted }, CATALOG_ROOT, 'member')
  const main = await page()
  expect(await main.findByText(/^1 tabela em 3 camadas\./)).toBeTruthy()
})

test('o que mudou hoje: uma linha por execução e por proposta de hoje, com a hora e o link, no máximo 6', async () => {
  const proposedAt = new Date().toISOString()
  const runs = [ran(), ran(FELL), treated(), ran(), ran(), ran()]
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json(dayOfRuns(runs))),
  )
  const proposed = venda({ proposal: version({ number: 2, proposedBy: 'Ana', proposedAt }) })
  const treatedTables = TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables: [proposed] })
  openData(server, { tables: [lakeTable()], treated: treatedTables }, CATALOG_ROOT)
  const main = await page()
  const changed = within(await main.findByRole('region', { name: 'O que mudou hoje' }))
  await changed.findByRole('link', { name: 'Abrir a proposta' })
  await waitFor(() => expect(changed.getAllByRole('listitem')).toHaveLength(6))
  const [newest, first] = changed.getAllByRole('listitem')
  assert.ok(newest && first)
  // The proposal is the newest; then the day's runs, at 10:00 in the company's clock.
  expect(newest.textContent).toContain('Ana')
  expect(within(newest).getByRole('link').getAttribute('href')).toBe(
    `${LIST}/treatments/venda/proposal`,
  )
  expect(first.textContent).toContain('10:00')
  expect(within(first).getByRole('link', { name: 'Abrir' }).getAttribute('href')).toContain(
    `${LIST}/runs?run=`,
  )
  expect(changed.getByText(/Matriz.*(caiu|falhou)/i)).toBeTruthy()
})

test('o que mudou hoje não aparece num dia sem nada', async () => {
  openData(server, { tables: [lakeTable()] }, CATALOG_ROOT)
  const main = await page()
  await main.findByRole('heading', { name: 'As camadas agora' })
  expect(main.queryByRole('region', { name: 'O que mudou hoje' })).toBeNull()
})

test.each([
  ['Visão geral', LIST],
  ['Catálogo', CATALOG_ROOT],
])('%s: a leitura das propostas falhou, e a página o diz com Tentar de novo', async (_, path) => {
  let fail = true
  const proposed = venda({ proposal: version({ number: 2, proposedBy: 'Ana' }) })
  const treatedTables = TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables: [proposed] })
  openData(
    server,
    {
      tables: [lakeTable()],
      treated: treatedTables,
      treatedAnswer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined),
    },
    path,
  )
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(attention.getByRole('alert').textContent).toContain('Não deu para ler o catálogo agora.')
  fail = false
  fireEvent.click(attention.getByRole('button', { name: 'Tentar de novo' }))
  expect(await attention.findByText('gold.venda')).toBeTruthy()
  expect(main.queryByRole('alert')).toBeNull()
})
