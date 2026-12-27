import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { sentenceOfCode } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import type { Answers, View } from '../test-hub.tsx'
import { connectionsHub, mount, openSources, PAGE, pageOf, viewOf } from '../test-hub.tsx'
import { connectionOf, SANKHYA } from '../utils/test-fixtures.ts'

const server = hubServer()
const MEMBER_SENTENCE = 'Só o dono ou um administrador liga, testa e desliga.'
const TESTED = '2026-10-29T14:02:00.000Z'
const SOURCES = `/${COMPANY.nickname}/data/sources`

function open(view?: View, answers?: Answers, path?: string) {
  return openSources(server, view, answers, path)
}

/** The Sankhya's card in the catalog. */
async function sankhyaCard() {
  const name = await screen.findByRole('link', { name: SANKHYA.name })
  return within(name.closest('li') ?? document.body)
}

test('o catálogo: o tipo, o logotipo e o que o conector traz no cartão, e Ligar para quem pode', async () => {
  open()
  expect(await screen.findByRole('heading', { level: 1, name: 'Fontes' })).toBeTruthy()
  const item = await sankhyaCard()
  expect(item.getByText('ERP')).toBeTruthy()
  const logo = item.getByRole('presentation', { hidden: true })
  expect(logo.getAttribute('src')?.startsWith('data:image/svg+xml;utf8,')).toBe(true)
  expect(screen.queryByText(MEMBER_SENTENCE)).toBeNull()
})

test('a página do conector diz o resumo e leva à ligação que a empresa já tem', async () => {
  const connection = connectionOf()
  open(viewOf({ connections: [connection] }), {}, `/${COMPANY.nickname}/data/connectors/sankhya`)
  expect(await screen.findByText(SANKHYA.summary['pt-BR'])).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Abrir a ligação' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Ligar outra conta' })).toBeTruthy()
})

test('a página que chega de Ligar e testar mostra "Testando a ligação…" enquanto espera', async () => {
  const connection = connectionOf()
  const gate = Promise.withResolvers<void>()
  server.use(
    http.post('*/api/companies/*/connections/*/test', async () => {
      await gate.promise
      return undefined
    }),
    ...connectionsHub(viewOf({ connections: [connection] })).handlers,
  )
  mount(`${pageOf(connection)}?testar=true`)
  expect(await screen.findByText('Testando a ligação…')).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Testando…' })).toBeTruthy()
  gate.resolve()
  expect(await screen.findByText('Ligado e funcionando.')).toBeTruthy()
  await waitFor(() => expect(screen.queryByText('Testando a ligação…')).toBeNull())
})

async function linkedRow(name: RegExp) {
  const list = await screen.findByRole('list', { name: 'Fontes' })
  const link = await within(list).findByRole('link', { name })
  return within(link.closest('li') ?? document.body)
}

test('Ligadas: cada ligação tem a sua linha, que leva à sua página, com o seu estado', async () => {
  const tested = connectionOf({ name: 'Comercial', state: 'ACTIVE', testedAt: TESTED })
  const refused = connectionOf({ name: 'Financeiro', state: 'NEEDS_REAUTH', linkedBy: null })
  open(viewOf({ connections: [tested, refused] }), {}, SOURCES)
  const first = await linkedRow(/Comercial/)
  expect(first.getByRole('link').getAttribute('href')).toBe(pageOf(tested))
  const second = await linkedRow(/Financeiro/)
  expect(second.getByRole('link').getAttribute('href')).toBe(pageOf(refused))
  expect(second.getByText('Chaves recusadas')).toBeTruthy()
})

test('chaves recusadas levam a data da primeira recusa, não a do último teste, e sem ela só o estado', async () => {
  const state = { state: 'NEEDS_REAUTH' as const, testedAt: TESTED }
  const dated = connectionOf({ ...state, name: 'Comercial', refusedAt: '2026-10-22T15:00:00.000Z' })
  const older = connectionOf({ ...state, name: 'Financeiro' })
  open(viewOf({ connections: [dated, older] }), {}, SOURCES)
  expect(
    (await linkedRow(/Comercial/)).getByText(/^Chaves recusadas desde 22\/10 às \d\d:\d\d$/),
  ).toBeTruthy()
  expect((await linkedRow(/Financeiro/)).getByText('Chaves recusadas')).toBeTruthy()
})

test('a página da ligação nova diz "ainda não testada", sem selo e sem "testada em"', async () => {
  const connection = connectionOf()
  open(viewOf({ connections: [connection] }), {}, pageOf(connection))
  expect(await screen.findByText(/ainda não testada$/)).toBeTruthy()
  expect(screen.queryByText('Funcionando')).toBeNull()
  expect(screen.queryByText(/^testada em/)).toBeNull()
})

test('o membro lê o catálogo sem Ligar; a leitura que falha diz a frase e lê outra vez', async () => {
  const sent = open(viewOf({ mayManage: false }))
  expect(await screen.findByText(MEMBER_SENTENCE)).toBeTruthy()
  await sankhyaCard()
  for (const link of screen.getAllByRole('button', { name: /^Ligar/ })) {
    expect(link.hasAttribute('disabled')).toBe(true)
  }
  expect(sent).toHaveLength(0)
  cleanup()
  let failing = true
  server.use(
    http.get('*/api/companies/*/connections', () =>
      failing ? refusal('DATABASE_UNAVAILABLE') : undefined,
    ),
    ...connectionsHub(viewOf({ mayManage: false })).handlers,
  )
  mount(PAGE)
  expect((await screen.findByRole('alert')).textContent).toContain(
    sentenceOfCode('DATABASE_UNAVAILABLE'),
  )
  failing = false
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByText(MEMBER_SENTENCE)).toBeTruthy()
})

test('a página: o cabeçalho, o selo, quem testou e quando, o conector e a sua versão; nada de um teste antigo', async () => {
  const connection = connectionOf({
    state: 'ACTIVE',
    testedAt: TESTED,
    testedBy: connectionOf().linkedBy,
  })
  open(viewOf({ connections: [connection] }), {}, pageOf(connection))
  expect(await screen.findByRole('heading', { name: 'Comercial' })).toBeTruthy()
  expect(screen.getByText('Sankhya · ERP')).toBeTruthy()
  expect(screen.getByText('Funcionando')).toBeTruthy()
  expect(screen.getByText(/^Ligada por Ana em \d\d\/\d\d$/)).toBeTruthy()
  expect(screen.getByText(/^testada em \d\d\/\d\d, \d\d:\d\d, por Ana$/)).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Acesso' }))
  expect(screen.getByText('1.0.0')).toBeTruthy()
  // What a Testar answered is shown only on the page that ran it.
  expect(screen.queryByText('Ligado e funcionando.')).toBeNull()
})

test('uma ligação ainda não testada diz que não foi testada, e o menu da dona tem Desligar', async () => {
  const connection = connectionOf()
  open(viewOf({ connections: [connection] }), {}, pageOf(connection))
  expect(await screen.findByText(/^Ligada por Ana em \d\d\/\d\d, ainda não testada$/)).toBeTruthy()
  expect(screen.queryByText(/^testada em/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Mais ações' }))
  expect(await screen.findByRole('menuitem', { name: 'Desligar' })).toBeTruthy()
})

test('o membro lê a página com quem testou, com Testar e Desligar desligados', async () => {
  const connection = connectionOf({ state: 'ACTIVE', testedAt: TESTED })
  const sent = open(viewOf({ mayManage: false, connections: [connection] }), {}, pageOf(connection))
  expect(await screen.findByText(MEMBER_SENTENCE)).toBeTruthy()
  expect(screen.getByText(/^testada em \d\d\/\d\d, \d\d:\d\d$/)).toBeTruthy()
  for (const name of ['Testar', 'Mais ações']) {
    expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true)
  }
  expect(sent).toHaveLength(0)
})

for (const [language, other] of [
  ['en', 'pt-BR'],
  ['pt-BR', 'en'],
] as const) {
  test(`o tipo do conector na língua da tela: ${language}`, async () => {
    await i18n.changeLanguage(language)
    try {
      open()
      const item = await sankhyaCard()
      expect(item.getByText(SANKHYA.category.label[language])).toBeTruthy()
      expect(item.queryByText(SANKHYA.category.label[other])).toBeNull()
      expect(
        item.getByRole('button', {
          name: language === 'en' ? 'Connect Sankhya' : 'Ligar Sankhya',
        }),
      ).toBeTruthy()
    } finally {
      await act(() => i18n.changeLanguage('pt-BR'))
    }
  })
}

test('um conector que não existe diz que não achou, sem derrubar a tela', async () => {
  open(viewOf({}), {}, `/${COMPANY.nickname}/data/connectors/nada`)
  expect(
    await screen.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(screen.queryByText('Something went wrong!')).toBeNull()
})
