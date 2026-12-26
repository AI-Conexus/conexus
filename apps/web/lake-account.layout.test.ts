import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getConnection,
  getLakeTablesOfConnection,
  listConnections,
  listLakeCopyRuns,
  listSourceReaders,
} from '@conexus/hub-api'
import type { Page } from 'playwright-core'
import type { Replies, Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { GOOGLE_DRIVE } from './src/hub/connectors/utils/test-fixtures.ts'
import {
  asSaved,
  copiedLake,
  readyLake,
  TABLES,
} from './src/hub/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { connectionOf } from './sweep-connections.ts'
import { OWNER } from './sweep-replies.ts'

// The screens of a source whose login ends on the system's file picker, clicked with a real pointer:
// the warning before the picker, choosing more, and the window of an account's tables (design V18).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const SHARED = 'O que você escolher fica visível para quem tem acesso aos Dados da empresa'

const DRIVE = connectionOf({
  connector: 'google-drive',
  name: 'Drive da loja',
  state: 'ACTIVE',
  testedAt: '2026-12-20T14:02:00.000Z',
  testedBy: { id: 'person-ana', name: 'Ana Lima' },
})

function tab(at: number, label: string, names: string[], skipped?: number) {
  const [first] = TABLES
  return {
    ...first,
    source: `a1b2c3d4e${at}`,
    label: { 'pt-BR': label, en: label },
    description: {
      'pt-BR': 'Aba de uma planilha escolhida.',
      en: 'A tab of a chosen spreadsheet.',
    },
    group: 'planilhas',
    mode: { kind: 'FULL' as const },
    limited: false,
    account: true as const,
    dictionary: {
      kind: 'FOUND' as const,
      columns: names.length,
      names,
      ...(skipped === undefined ? {} : { skipped }),
    },
    copy: { kind: 'UNMARKED' as const, suggested: `google_drive__precos__aba_${at}` },
  }
}

const PRECOS = tab(1, 'Preços 2026: Tabela', ['linha', 'produto', 'preco', 'vigencia'], 2)
const CLIENTES = tab(2, 'Clientes: Ativos', ['linha', 'nome', 'cidade'])

function changedTable() {
  const [copied] = copiedLake(['TGFCAB']).tables
  if (copied?.copy.kind !== 'MARKED') throw new Error('a marked table')
  const columnsChanged = { at: '2026-12-24T12:00:00.000Z', added: ['valor'], removed: ['preco'] }
  return {
    ...PRECOS,
    copy: { ...copied.copy, name: 'google_drive__precos__tabela', columnsChanged },
  }
}

function replies(lake: ReturnType<typeof asSaved>, connections = [DRIVE]): Replies {
  const base = `GET /api/companies/${COMPANY.id}/connections`
  return {
    ...OWNER,
    [base]: ok(listConnections, { connectors: [GOOGLE_DRIVE], connections, mayManage: true }),
    [`${base}/${DRIVE.id}`]: ok(getConnection, { connection: DRIVE, notes: [] }),
    [`${base}/${DRIVE.id}/lake-tables`]: ok(getLakeTablesOfConnection, lake),
    [`${base}/${DRIVE.id}/lake-copy/runs`]: ok(listLakeCopyRuns, []),
    [`${base}/${DRIVE.id}/readers`]: ok(listSourceReaders, []),
  }
}

async function wide(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth)
}

async function open(path: string, viewport: Viewport, answers: Replies) {
  return harness.open(path, { viewport, replies: answers })
}

async function openTables(viewport: Viewport, answers: Replies) {
  const page = await open(`/${COMPANY.nickname}/data/sources/${DRIVE.slug}`, viewport, answers)
  await pointAndClick(page, page.getByRole('tab', { name: /^Tabelas/ }))
  return page
}

for (const viewport of [DESKTOP, PHONE]) {
  const at = `em ${viewport.width}px`

  test(`a primeira ligação avisa antes do seletor, com o botão à vista ${at}`, async () => {
    const page = await open(
      `/${COMPANY.nickname}/data/sources?view=connectors`,
      viewport,
      replies(asSaved(readyLake()), []),
    )
    await pointAndClick(page, page.getByRole('button', { name: 'Ligar Google Drive' }))
    const dialog = page.getByRole('dialog', { name: 'Ligar Google Drive' })
    await dialog.getByText(SHARED).waitFor()
    await dialog.getByRole('button', { name: 'Continuar no Google Drive' }).waitFor()
    assert.equal(await wide(page), viewport.width)
    assert.deepEqual(page.problems, [])
    await page.close()
  })

  test(`nada escolhido: o botão abre o aviso e o caminho de volta ao seletor ${at}`, async () => {
    const lake = asSaved({ ...readyLake(), tables: [], account: 'LISTED' })
    const page = await openTables(viewport, replies(lake))
    await page.getByText('Nenhuma planilha escolhida').waitFor()
    const tab = page.getByRole('tabpanel')
    await pointAndClick(page, tab.getByRole('button', { name: 'Escolher planilhas' }))
    const dialog = page.getByRole('dialog', { name: 'Escolher planilhas' })
    await dialog.getByText(SHARED).waitFor()
    const next = await dialog
      .getByRole('button', { name: 'Continuar no Google Drive' })
      .boundingBox()
    assert.ok(next && next.y + next.height <= viewport.height, 'Continuar is below the screen')
    await pointAndClick(page, dialog.getByRole('button', { name: 'Cancelar' }))
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await wide(page), viewport.width)
    assert.deepEqual(page.problems, [])
    await page.close()
  })

  test(`a página da ligação oferece escolher mais, ao lado de Testar ${at}`, async () => {
    const page = await open(
      `/${COMPANY.nickname}/data/sources/${DRIVE.slug}`,
      viewport,
      replies(asSaved(readyLake())),
    )
    const choose = page.getByRole('button', { name: 'Escolher planilhas' })
    await choose.waitFor()
    await pointAndClick(page, choose)
    await page.getByRole('dialog', { name: 'Escolher planilhas' }).waitFor()
    assert.equal(await wide(page), viewport.width)
    assert.deepEqual(page.problems, [])
    await page.close()
  })

  test(`a janela mostra as colunas e as que ficam de fora ${at}`, async () => {
    const lake = asSaved({ ...readyLake(), tables: [PRECOS, CLIENTES], account: 'LISTED' })
    const page = await openTables(viewport, replies(lake))
    await pointAndClick(page, page.getByRole('button', { name: 'Escolher o que copiar' }))
    const dialog = page.getByRole('dialog')
    await pointAndClick(page, dialog.getByRole('checkbox', { name: 'Preços 2026: Tabela' }))
    await dialog.getByText('Colunas: linha, produto, preco, vigencia').waitFor()
    assert.equal(await dialog.getByText('a1b2c3d4e1').count(), 0, 'a computed id is shown')
    assert.equal(await wide(page), viewport.width)
    assert.deepEqual(page.problems, [])
    await page.close()
  })

  test(`a tabela copiada diz o que mudou no cabeçalho ${at}`, async () => {
    const lake = asSaved({ ...copiedLake([]), tables: [changedTable()], account: 'LISTED' })
    const page = await openTables(viewport, replies(lake))
    await page.getByText(/^As colunas mudaram na rodada de /).waitFor()
    assert.equal(await wide(page), viewport.width)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}
