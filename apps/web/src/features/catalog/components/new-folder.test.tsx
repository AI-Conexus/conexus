import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import {
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
} from '../../transformation/test-hub.tsx'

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
  const dialog = within(await screen.findByRole('dialog', { name: 'Nova pasta' }))
  // The destinations are offered once the folders are read.
  await dialog.findByRole('radio', { name: /sem pasta/ })
  return dialog
}

type Dialog = Awaited<ReturnType<typeof openDialog>>

function name(dialog: Dialog, value: string) {
  fireEvent.change(dialog.getByRole('textbox', { name: 'Nome' }), { target: { value } })
}

function submit(dialog: Dialog) {
  return dialog.getByRole<HTMLButtonElement>('button', { name: 'Criar pasta' })
}

function create(dialog: Dialog) {
  fireEvent.click(submit(dialog))
}

test('Nova pasta em Prata, dentro de vendas', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=vendas`,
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
  // The same button twice: it is off while the first request is out.
  const button = submit(dialog)
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sent.map((one) => one.body)).toEqual([{ path: 'vendas__financeiro' }])
  expect(await (await main()).findByRole('link', { name: 'financeiro' })).toBeTruthy()
})

test('Nova pasta abre com o foco no Nome', async () => {
  openTreatment(server, { path: `${LIST}/catalog?layer=silver`, view: { list: SILVER } })
  const dialog = await openDialog()
  await waitFor(() =>
    expect(document.activeElement).toBe(dialog.getByRole('textbox', { name: 'Nome' })),
  )
})

test('a camada oferece Nova pasta no topo; a pasta de segundo nível não', async () => {
  openTreatment(server, { path: `${LIST}/catalog?layer=silver`, view: { list: SILVER } })
  const dialog = await openDialog()
  expect(dialog.getByRole('radio', { name: 'Prata, sem pasta' }).getAttribute('aria-checked')).toBe(
    'true',
  )
})

test('uma pasta de segundo nível não tem Nova pasta', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=vendas__norte`,
    view: { list: SILVER },
  })
  const page = await main()
  expect(await page.findByText('silver.vendas__norte__metas')).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
})

test('uma pasta que não existe não tem Nova pasta', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=nada`,
    view: { list: SILVER },
  })
  const page = await main()
  expect(await page.findByText('Esta pasta não existe ou você não a vê.')).toBeTruthy()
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
    path: `${LIST}/catalog?layer=silver`,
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
    path: `${LIST}/catalog?layer=silver`,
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
    path: `${LIST}/catalog?layer=gold`,
    view: { list: SILVER },
  })
  const dialog = await openDialog()
  create(dialog)
  expect(await dialog.findByText('Dê um nome à pasta.')).toBeTruthy()
  expect(sent).toEqual([])
})

test('um nome com __ é recusado na tela: a pasta de cima se escolhe em Dentro de', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}/catalog?layer=silver`,
    view: { list: SILVER },
  })
  const dialog = await openDialog()
  name(dialog, 'a__b')
  create(dialog)
  expect(
    await dialog.findByText('Escreva um nome só; a pasta de cima se escolhe em Dentro de.'),
  ).toBeTruthy()
  expect(dialog.queryByText(/a__b/)).toBeNull()
  expect(dialog.getByText('silver.nome__…')).toBeTruthy()
  expect(sent).toEqual([])
})

test('um nome comprido demais diz a regra do Hub, não que falta o nome', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}/catalog?layer=silver`,
    view: { list: SILVER },
  })
  const dialog = await openDialog()
  name(dialog, 'a'.repeat(300))
  create(dialog)
  expect(
    await dialog.findByText(/^Use letras minúsculas sem acento, números e _/, { exact: false }),
  ).toBeTruthy()
  expect(dialog.queryByText('Dê um nome à pasta.')).toBeNull()
  expect(sent).toEqual([])
})

test('trocar a pasta de dentro apaga a recusa do nome', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=silver`,
    view: { list: SILVER },
    answers: { folder: () => refusal('LAKE_FOLDER_NAME_TAKEN') },
  })
  const dialog = await openDialog()
  name(dialog, 'vendas')
  create(dialog)
  const field = dialog.getByRole('textbox', { name: 'Nome' })
  await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'))
  // A name the Hub refused is not shown as a table's name either.
  expect(dialog.getByText('silver.nome__…')).toBeTruthy()
  fireEvent.click(dialog.getByRole('radio', { name: 'vendas' }))
  await waitFor(() => expect(field.getAttribute('aria-invalid')).toBeNull())
})

const WHO = 'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.'

test('um membro sem gerir acessos vê Nova pasta e Mover desligados e quem pode', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=vendas`,
    view: { list: SILVER },
    may: { manageDataGrants: false },
  })
  const page = await main()
  expect(await page.findByText(WHO)).toBeTruthy()
  // The folder's actions wait for the list that says the folder is there.
  const newFolder = await page.findByRole<HTMLButtonElement>('button', { name: 'Nova pasta' })
  expect(newFolder.disabled).toBe(true)
  expect(page.getByRole<HTMLButtonElement>('button', { name: 'Acessos' }).disabled).toBe(true)
  fireEvent.click(await page.findByRole('button', { name: 'Mais ações de silver.vendas__pedidos' }))
  const move = await screen.findByRole('menuitem', { name: 'Mover para outra pasta' })
  expect(move.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(move)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test.each([
  ['da Prata', `${LIST}/silver/vendas__pedidos`],
  ['de um tratamento', `${LIST}/gold/venda`],
])('a página %s mostra Mover desligado e quem pode', async (_, path) => {
  openTreatment(server, {
    path,
    view: {
      list: listOf({ tables: [notas({ name: 'vendas__pedidos' }), venda()] }),
      models: { [MODEL_ID]: modelOf() },
    },
    may: { manageDataGrants: false },
  })
  const page = await main()
  const move = await page.findByRole<HTMLButtonElement>('button', { name: 'Mover' })
  expect(move.disabled).toBe(true)
  expect(page.getByText(WHO)).toBeTruthy()
})

test.each([
  ['da Prata', `${LIST}/catalog?layer=silver`],
  ['do Ouro', `${LIST}/catalog?layer=gold`],
])(
  'um membro que não propõe tratamento vê Nova pasta desligada na página %s, e quem pode',
  async (_, path) => {
    openTreatment(server, {
      path,
      view: { list: SILVER },
      may: { proposeTreatment: false, manageDataGrants: false },
    })
    const page = await main()
    const newFolder = await page.findByRole<HTMLButtonElement>('button', { name: 'Nova pasta' })
    expect(newFolder.disabled).toBe(true)
    expect(page.getByText(WHO)).toBeTruthy()
  },
)

test('quem gere acessos não lê a frase de quem pode', async () => {
  openTreatment(server, { path: `${LIST}/catalog?layer=silver`, view: { list: SILVER } })
  const page = await main()
  expect(await page.findByRole('button', { name: 'Nova pasta' })).toBeTruthy()
  expect(page.queryByText(WHO)).toBeNull()
})

test('o Bronze não oferece Nova pasta nem Mover', async () => {
  openTreatment(server, { path: `${LIST}/catalog?layer=bronze&folder=sankhya` })
  const page = await main()
  expect(await page.findByText('Notas e pedidos')).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
  expect(page.queryByRole('button', { name: /^Mais ações de/ })).toBeNull()
})

test('as pastas não lidas: a janela diz a falha, não oferece destino e não cria; Tentar de novo lê', async () => {
  openTreatment(server, { path: `${LIST}/catalog?layer=silver`, view: { list: SILVER } })
  let fail = true
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      fail ? refusal('DATABASE_UNAVAILABLE') : HttpResponse.json([]),
    ),
  )
  fireEvent.click(await (await main()).findByRole('button', { name: 'Nova pasta' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Nova pasta' }))
  const retry = await dialog.findByRole('button', { name: 'Tentar de novo' })
  expect(dialog.queryByRole('radio')).toBeNull()
  expect(submit(dialog).disabled).toBe(true)
  fail = false
  fireEvent.click(retry)
  expect(await dialog.findByRole('radio', { name: /sem pasta/ })).toBeTruthy()
  expect(submit(dialog).disabled).toBe(false)
})
