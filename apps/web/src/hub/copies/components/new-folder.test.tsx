import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { LIST, listOf, notas, openTreatment } from '../../treatment/test-hub.tsx'

// Nova pasta in Prata and Ouro (#2145).
const server = hubServer()

const SILVER = listOf({
  tables: [notas({ name: 'vendas__pedidos' }), notas({ name: 'vendas__norte__metas' })],
})

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

async function openDialog() {
  fireEvent.click(await (await main()).findByRole('button', { name: 'Nova pasta' }))
  return within(await screen.findByRole('dialog', { name: 'Nova pasta' }))
}

type Dialog = Awaited<ReturnType<typeof openDialog>>

function name(dialog: Dialog, value: string) {
  fireEvent.change(dialog.getByRole('textbox', { name: 'Nome' }), { target: { value } })
}

function create(dialog: Dialog) {
  fireEvent.click(dialog.getByRole('button', { name: 'Criar pasta' }))
}

test('Nova pasta em Prata, dentro de vendas', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}?layer=treated&folder=vendas`,
    view: { list: SILVER },
  })
  const dialog = await openDialog()
  expect(dialog.getByText('Em Prata. A pasta entra no nome das tabelas dela.')).toBeTruthy()
  const second = await dialog.findByRole('radio', { name: /norte/ })
  expect(second.getAttribute('aria-disabled')).toBe('true')
  expect(dialog.getByText('Já é o segundo nível')).toBeTruthy()
  expect(dialog.getByRole('radio', { name: 'vendas' }).getAttribute('aria-checked')).toBe('true')
  name(dialog, 'financeiro')
  expect(dialog.getByText('silver.vendas__financeiro__…')).toBeTruthy()
  create(dialog)
  create(dialog)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sent.map((one) => one.body)).toEqual([{ path: 'vendas__financeiro' }])
  expect(await (await main()).findByRole('link', { name: 'financeiro' })).toBeTruthy()
})

test('a camada oferece Nova pasta no topo; a pasta de segundo nível não', async () => {
  openTreatment(server, { path: `${LIST}?layer=treated`, view: { list: SILVER } })
  const dialog = await openDialog()
  expect(dialog.getByRole('radio', { name: 'Prata, sem pasta' }).getAttribute('aria-checked')).toBe(
    'true',
  )
})

test('uma pasta de segundo nível não tem Nova pasta', async () => {
  openTreatment(server, {
    path: `${LIST}?layer=treated&folder=vendas__norte`,
    view: { list: SILVER },
  })
  const page = await main()
  expect(await page.findByText('silver.vendas__norte__metas')).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
})

test.each([
  [
    'LAKE_FOLDER_NAME_INVALID',
    'Use letras minúsculas sem acento, números e _, com __ antes da subpasta, até 57.',
  ],
  ['LAKE_FOLDER_TOO_DEEP', 'Uma pasta pode ter só um nível de subpasta.'],
  ['LAKE_FOLDER_NAME_TAKEN', 'Esta camada já tem uma pasta com este nome.'],
] as const)('cada recusa diz o porquê ao lado do nome: %s', async (code, phrase) => {
  openTreatment(server, {
    path: `${LIST}?layer=treated`,
    view: { list: SILVER },
    answers: { folder: () => refusal(code) },
  })
  const dialog = await openDialog()
  name(dialog, 'Financeiro')
  create(dialog)
  const field = dialog.getByRole('textbox', { name: 'Nome' })
  await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'))
  const said = document.getElementById(field.getAttribute('aria-describedby') ?? '')
  expect(said?.textContent).toContain(phrase)
})

test('uma resposta que não chega fecha a janela se a pasta foi criada', async () => {
  openTreatment(server, {
    path: `${LIST}?layer=treated`,
    view: { list: SILVER, made: { silver: ['financeiro'] } },
    answers: { folder: () => HttpResponse.error() },
  })
  const dialog = await openDialog()
  name(dialog, 'financeiro')
  create(dialog)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('um nome vazio é recusado na tela, sem perguntar ao Hub', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}?layer=business`,
    view: { list: SILVER },
  })
  const dialog = await openDialog()
  create(dialog)
  expect(await dialog.findByText('Dê um nome à pasta.')).toBeTruthy()
  expect(sent).toEqual([])
})

test('quem não gere acessos não vê Nova pasta nem Mover', async () => {
  openTreatment(server, {
    path: `${LIST}?layer=treated&folder=vendas`,
    view: { list: SILVER },
    may: { manageDataGrants: false },
  })
  const page = await main()
  expect(await page.findByText('silver.vendas__pedidos')).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
  expect(page.queryByRole('button', { name: /^Mais ações de/ })).toBeNull()
})

test('o Bronze não oferece Nova pasta nem Mover', async () => {
  openTreatment(server, { path: `${LIST}?folder=sankhya` })
  const page = await main()
  expect(await page.findByText('Notas e pedidos')).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
  expect(page.queryByRole('button', { name: /^Mais ações de/ })).toBeNull()
})
