import { LakeTablesOfConnection } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../test-hub.tsx'
import {
  AUTHORIZE_URL,
  connectionsHub,
  mount,
  openIntegrations,
  pageOf,
  sourceOf,
  viewOf,
} from '../test-hub.tsx'
import { connectionOf, GOOGLE_DRIVE } from '../utils/test-fixtures.ts'
import { asSaved, copiedLake, readyLake, TABLES } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const SHARED =
  'O que você escolher fica visível para quem tem acesso aos Dados da empresa, mesmo que o arquivo seja de outra pessoa.'

const DRIVE = connectionOf({ connector: 'google-drive', name: 'Drive', state: 'ACTIVE' })

/** One tab of a picked spreadsheet, as the Hub lists it. */
function tabOf(fields: Record<string, unknown> = {}) {
  const [first] = TABLES
  return LakeTablesOfConnection.shape.tables.element.parse({
    ...first,
    source: 'a1b2c3d4e5',
    label: { 'pt-BR': 'Preços: Tabela', en: 'Preços: Tabela' },
    group: 'planilhas',
    mode: { kind: 'FULL' },
    limited: false,
    account: true,
    dictionary: { kind: 'FOUND', columns: 2, names: ['linha', 'produto'], skipped: 3 },
    copy: { kind: 'UNMARKED', suggested: 'google_drive__precos__tabela' },
    ...fields,
  })
}

function open(lake: LakeTablesOfConnection, view: Partial<View> = {}, path = sourceOf(DRIVE)) {
  const hub = connectionsHub(
    viewOf({ connectors: [GOOGLE_DRIVE], connections: [DRIVE], lake, ...view }),
  )
  server.use(...hub.handlers)
  mount(path)
  return hub.sent
}

async function section() {
  fireEvent.click(await screen.findByRole('tab', { name: 'Tabelas' }))
  return screen.findByRole('region', { name: 'Tabelas no lake' })
}

function assignSpy() {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...globalThis.location, assign, origin: globalThis.location.origin })
  return assign
}

test('sem planilha escolhida: o aviso antes do seletor, e o botão leva de volta a ele', async () => {
  const assign = assignSpy()
  const sent = open(asSaved({ ...readyLake(), tables: [], account: 'LISTED' }))
  const view = within(await section())
  expect(view.getByText('Nenhuma planilha escolhida')).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: 'Escolher planilhas' }))
  const dialog = await screen.findByRole('dialog', { name: 'Escolher planilhas' })
  expect(within(dialog).getByText(SHARED)).toBeTruthy()
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar no Google Drive' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith(AUTHORIZE_URL))
  expect(sent[0]).toMatchObject({ method: 'POST', body: { connectionId: DRIVE.id } })
})

test('quem não gerencia a ligação lê que nada foi escolhido, sem o botão', async () => {
  open(asSaved({ ...readyLake(), tables: [], account: 'LISTED' }), { mayManage: false })
  const view = within(await section())
  expect(view.getByText('Nenhuma planilha escolhida')).toBeTruthy()
  expect(view.queryByRole('button', { name: 'Escolher planilhas' })).toBeNull()
})

test('a fonte sem responder diz isso, e não que nada foi escolhido', async () => {
  open(asSaved({ ...readyLake(), tables: [], account: 'UNANSWERED' }))
  const view = within(await section())
  expect(
    view.getByText(
      'O Google Drive não respondeu com a lista de tabelas. Tente de novo daqui a pouco.',
    ),
  ).toBeTruthy()
  expect(view.queryByText('Nenhuma planilha escolhida')).toBeNull()
})

test('a janela mostra os nomes das colunas e as que ficam de fora, nunca o id calculado', async () => {
  open(asSaved({ ...readyLake(), tables: [tabOf()], account: 'LISTED' }))
  const view = within(await section())
  fireEvent.click(view.getByRole('button', { name: 'Escolher o que copiar' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Colunas: linha, produto')).toBeTruthy()
  expect(
    within(dialog).getByText(
      '3 colunas depois de um título vazio ficam de fora. Dê um título à coluna vazia para copiá-las.',
    ),
  ).toBeTruthy()
  expect(within(dialog).queryByText(/a1b2c3d4e5/)).toBeNull()
  expect(within(dialog).getByText('2 colunas')).toBeTruthy()
})

test('a tabela copiada diz o que mudou no cabeçalho e quantas ficam de fora', async () => {
  const [copied] = copiedLake(['TGFCAB']).tables
  if (copied?.copy.kind !== 'MARKED') throw new Error('a marked table')
  const changed = { at: '2026-12-25T12:00:00.000Z', added: ['valor'], removed: ['preco'] }
  const table = tabOf({ copy: { ...copied.copy, columnsChanged: changed } })
  open(asSaved({ ...copiedLake([]), tables: [table], account: 'LISTED' }))
  const view = within(await section())
  expect(
    view.getByText(
      /^As colunas mudaram na rodada de .+\. Entraram: valor\. Saíram: preco\. Elas ficam vazias nas linhas novas\.$/,
    ),
  ).toBeTruthy()
  expect(view.getByText(/^3 colunas depois de um título vazio/)).toBeTruthy()
  expect(view.queryByText(/a1b2c3d4e5/)).toBeNull()
})

test('a primeira ligação avisa na janela antes de ir ao seletor', async () => {
  openIntegrations(server, viewOf({ connectors: [GOOGLE_DRIVE] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Ligar Google Drive' }))
  const dialog = await screen.findByRole('dialog', { name: 'Ligar Google Drive' })
  expect(within(dialog).getByText(SHARED)).toBeTruthy()
})

test('a página da ligação oferece escolher mais, ao lado de Testar', async () => {
  open(asSaved(readyLake()), {}, pageOf(DRIVE))
  expect(await screen.findByRole('button', { name: 'Escolher planilhas' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Testar' })).toBeTruthy()
})

test('com o login recusado, o caminho ao seletor é só o "Conectar de novo"', async () => {
  const refused = connectionOf({
    connector: 'google-drive',
    name: 'Drive',
    state: 'NEEDS_REAUTH',
  })
  open(asSaved(readyLake()), { connections: [refused] }, pageOf(refused))
  expect(await screen.findByRole('button', { name: 'Conectar de novo' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Escolher planilhas' })).toBeNull()
})
