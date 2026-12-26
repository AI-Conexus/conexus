import { FAILURES } from '@conexus/hub-api'
import { focusManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { LAKE_TABLE_ID } from '../../copies/test-hub.tsx'
import {
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  refused,
  SANKHYA_FOLDER,
  venda,
} from '../test-hub.tsx'
import { choose, moveButton, openMove, reader } from '../test-hub-moves.tsx'

// Mover: the new name, who reads after it, the treatments it rewrites and its refusals (#2145).
const server = hubServer()

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

const VIEW = {
  list: listOf({ tables: [notas(), notas({ name: 'vendas__pedidos' })] }),
}

const WARNING = 'Cada um ganha uma versão nova, só com o nome da tabela trocado, aprovada por você.'

const SALES = { kind: 'TEAM', teamId: 'v'.repeat(32), name: 'Vendas' }
const CAIO = { kind: 'PERSON', personId: 'person-caio', name: 'Caio Lima' }

test('Mover para vendas mostra o nome novo e, por nome, quem deixa e quem passa a ler', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { ...VIEW, reach: { loses: [SALES, CAIO], gains: [{ kind: 'COMPANY' }] } },
  })
  const dialog = await openMove()
  expect(moveButton(dialog).disabled).toBe(true)
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  const said = screen.getByRole('dialog').textContent
  expect(said).toContain('O nome passa de silver.sankhya__notas para silver.vendas__notas.')
  expect(said).toContain(
    'Deixam de ler, porque liam pela pasta: Vendas, Caio Lima. Passam a ler: Empresa toda. Marca feita na própria tabela vai junto.',
  )
})

test('sem ninguém perder nem ganhar, o Mover diz só as marcas', async () => {
  openTreatment(server, { path: SANKHYA_FOLDER, view: VIEW })
  const dialog = await openMove()
  await choose(dialog, 'Prata, sem pasta')
  expect(await dialog.findByText('Marca feita na própria tabela vai junto.')).toBeTruthy()
})

test('o aviso nomeia quem lê, com o link para o tratamento depois da frase que o explica', async () => {
  openTreatment(server, { path: SANKHYA_FOLDER, view: { ...VIEW, readers: [reader('metas')] } })
  const dialog = await openMove()
  expect(await dialog.findByText(WARNING)).toBeTruthy()
  const lead = dialog.getByText(
    'Um tratamento lê esta tabela pelo nome, e o Conexus troca o nome no SQL dele:',
  )
  const link = dialog.getByRole('link', { name: 'gold.metas' })
  expect(link.getAttribute('href')).toBe(`${LIST}/gold/metas`)
  expect(lead.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('sem quem leia, não há aviso', async () => {
  openTreatment(server, { path: SANKHYA_FOLDER, view: VIEW })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  expect(dialog.queryByText(WARNING)).toBeNull()
})

for (const [answer, body] of [
  ['readers', []],
  ['reach', { loses: [], gains: [] }],
] as const) {
  test(`Mover espera a leitura de ${answer}`, async () => {
    const held = Promise.withResolvers<void>()
    openTreatment(server, {
      path: SANKHYA_FOLDER,
      view: VIEW,
      answers: {
        [answer]: async () => {
          await held.promise
          return HttpResponse.json(body)
        },
      },
    })
    const dialog = await openMove()
    await choose(dialog, 'vendas')
    expect(moveButton(dialog).disabled).toBe(true)
    held.resolve()
    await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  })
}

test('sem resposta do Hub não é recusa: a janela fica, com o Mover, e diz o que conferir', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: VIEW,
    answers: { move: () => HttpResponse.error() },
  })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  expect((await dialog.findByRole('alert')).textContent).toContain(
    'Veja o nome da tabela antes de mover de novo.',
  )
  expect(moveButton(dialog)).toBeTruthy()
  expect(dialog.queryByRole('button', { name: 'Entendi' })).toBeNull()
})

test('a lista de quem lê que não carrega oferece Tentar de novo, e Mover fica desligado', async () => {
  let fail = true
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: VIEW,
    answers: { readers: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined) },
  })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  const retry = await dialog.findByRole('button', { name: 'Tentar de novo' })
  expect(moveButton(dialog).disabled).toBe(true)
  fail = false
  fireEvent.click(retry)
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
})

/**
 * Another person moves the table, as the Hub then answers for its old name: nothing to read there,
 * and where it went.
 */
function movedByAnother() {
  let gone = false
  function ofTheOldName() {
    return gone ? refusal('NOT_FOUND') : undefined
  }
  return {
    view: { ...VIEW, list: listOf({ tables: [notas(), notas({ name: 'vendas__pedidos' })] }) },
    move(hub: ReturnType<typeof openTreatment>['view']) {
      gone = true
      hub.moved = { 'silver.sankhya__notas': 'vendas__notas' }
      hub.list = listOf({ tables: [notas({ name: 'vendas__notas' })] })
    },
    answers: { readers: ofTheOldName, reach: ofTheOldName },
  }
}

const CHANGED = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'

/** Opens "Mover tabela" from the head of `silver.sankhya__notas`'s page. */
async function openMoveOfPage() {
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  await waitFor(() =>
    expect(main.getByRole<HTMLButtonElement>('button', { name: 'Mover' }).disabled).toBe(false),
  )
  fireEvent.click(main.getByRole('button', { name: 'Mover' }))
  return within(await screen.findByRole('dialog', { name: 'Mover tabela' }))
}

/** The person comes back to the tab, after what the screen read is no longer fresh. */
function comeBack() {
  vi.setSystemTime(Date.now() + 60_000)
  focusManager.setFocused(false)
  focusManager.setFocused(true)
}

test.each([
  ['da lista', SANKHYA_FOLDER],
  ['da página da tabela', `${LIST}/silver/sankhya__notas`],
])(
  'a tabela que outra pessoa já moveu, %s: a janela diz, e Ver como está agora mostra onde ela está',
  async (_from, path) => {
    const other = movedByAnother()
    const { history, view } = openTreatment(server, {
      path,
      view: other.view,
      answers: {
        ...other.answers,
        move: () => {
          other.move(view)
          return refused('WRITE_STALE')
        },
      },
    })
    const dialog = path === SANKHYA_FOLDER ? await openMove() : await openMoveOfPage()
    await choose(dialog, 'vendas')
    await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
    fireEvent.click(moveButton(dialog))
    const see = await screen.findByRole('button', { name: 'Ver como está agora' })
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe(CHANGED)
    fireEvent.click(see)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mover tabela' })).toBeNull())
    await waitFor(() => expect(history.location.pathname).toBe(`${LIST}/silver/vendas__notas`))
  },
)

test('a página que já releu a mudança de outra pessoa mantém a janela, que a diz', async () => {
  const other = movedByAnother()
  const { view } = openTreatment(server, {
    path: `${LIST}/silver/sankhya__notas`,
    view: other.view,
    answers: other.answers,
  })
  const dialog = await openMoveOfPage()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  other.move(view)
  comeBack()
  await waitFor(() =>
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe(CHANGED),
  )
})

test('depois de mover, a página segue o nome', async () => {
  const { history, sent } = openTreatment(server, {
    path: `${LIST}/silver/sankhya__notas`,
    view: VIEW,
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(await main.findByRole('button', { name: 'Mover' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Mover tabela' }))
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  const before = history.length
  fireEvent.click(moveButton(dialog))
  await waitFor(() => expect(history.location.pathname).toBe(`${LIST}/silver/vendas__notas`))
  expect(history.length).toBe(before)
  expect(sent.map((one) => one.body)).toEqual([{ folder: 'vendas', tableId: LAKE_TABLE_ID }])
  expect(
    await screen.findByText('Tabela movida. Agora se chama silver.vendas__notas.'),
  ).toBeTruthy()
})

test('a página de um tratamento tem Mover e segue o nome depois dele', async () => {
  const { history, sent } = openTreatment(server, {
    path: `${LIST}/gold/venda`,
    view: {
      list: listOf({ tables: [venda()] }),
      made: { gold: ['vendas'] },
      models: { [MODEL_ID]: modelOf() },
    },
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(await main.findByRole('button', { name: 'Mover' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Mover tabela' }))
  expect(screen.getByRole('dialog').textContent).toContain(
    'gold.venda, dentro de Ouro. Mover muda o nome da tabela.',
  )
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  expect(await screen.findByText('Tabela movida. Agora se chama gold.vendas__venda.')).toBeTruthy()
  await waitFor(() => expect(history.location.pathname).toBe(`${LIST}/gold/vendas__venda`))
  expect(sent.map((one) => one.body)).toEqual([{ folder: 'vendas', tableId: MODEL_ID }])
})

test('as pastas não lidas: o Mover diz a falha e não oferece só a raiz como destino', async () => {
  openTreatment(server, { path: SANKHYA_FOLDER, view: VIEW })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      refusal('DATABASE_UNAVAILABLE'),
    ),
  )
  const dialog = await openMove()
  expect(await dialog.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  expect(dialog.queryByRole('radio')).toBeNull()
  expect(moveButton(dialog).disabled).toBe(true)
})

test('a pasta vazia leva uma tabela para si: escolhe, Continuar e o Mover já nessa pasta', async () => {
  const { sent } = openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=financeiro`,
    view: { ...VIEW, made: { silver: ['financeiro'] } },
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(await main.findByRole('button', { name: 'Mover uma tabela para cá' }))
  const picker = within(await screen.findByRole('dialog', { name: 'Escolher a tabela' }))
  const next = picker.getByRole<HTMLButtonElement>('button', { name: 'Continuar' })
  expect(next.disabled).toBe(true)
  fireEvent.click(picker.getByRole('radio', { name: 'silver.sankhya__notas' }))
  fireEvent.click(next)
  const dialog = within(await screen.findByRole('dialog', { name: 'Mover tabela' }))
  expect((await dialog.findByRole('radio', { name: 'financeiro' })).ariaChecked).toBe('true')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  await waitFor(() =>
    expect(main.getAllByRole('link').map((link) => link.getAttribute('href'))).toContain(
      `${LIST}/silver/financeiro__notas`,
    ),
  )
  expect(sent.map((one) => one.body)).toEqual([{ folder: 'financeiro', tableId: LAKE_TABLE_ID }])
})

test('para um membro, o botão da pasta vazia fica desligado com a frase de quem move', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=silver&folder=financeiro`,
    view: { ...VIEW, made: { silver: ['financeiro'] } },
    role: 'developer',
  })
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  const button = await main.findByRole<HTMLButtonElement>('button', {
    name: 'Mover uma tabela para cá',
  })
  expect(button.disabled).toBe(true)
  expect(
    main.getByText(
      'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.',
    ),
  ).toBeTruthy()
})
