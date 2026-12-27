import { FAILURES } from '@conexus/contracts'
import { focusManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { LIST, listOf, notas, openTreatment, refused, SANKHYA_FOLDER } from '../test-hub.tsx'
import { choose, moveButton, openMove } from '../test-hub-moves.tsx'

// A table that moved or left while its "Mover tabela" was open (card #2472).
const server = hubServer()

afterEach(() => {
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

const VIEW = {
  list: listOf({ tables: [notas(), notas({ name: 'vendas__pedidos' })] }),
}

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
    // Where the table went is held until after the press, so the page has not followed it yet.
    const where = Promise.withResolvers<undefined>()
    const { history, view } = openTreatment(server, {
      path,
      view: other.view,
      answers: {
        ...other.answers,
        moved: () => where.promise,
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
    // The page behind has read that the old name is gone, and not yet where the table went.
    if (path !== SANKHYA_FOLDER) {
      await waitFor(() =>
        expect(screen.queryByRole('heading', { level: 1, hidden: true })).toBeNull(),
      )
    }
    fireEvent.click(see)
    // The window closes on its own; the page follows afterwards.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mover tabela' })).toBeNull())
    where.resolve(undefined)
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

test('quem perdeu o acesso no meio não segue para uma tela velha: o botão diz o que não leu', async () => {
  let lost = false
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: VIEW,
    answers: {
      list: () => (lost ? refusal('NOT_FOUND') : undefined),
      move: () => {
        lost = true
        return refused('WRITE_STALE')
      },
    },
  })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  fireEvent.click(await dialog.findByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() =>
    expect(dialog.getAllByRole('alert').map((alert) => alert.textContent)).toContainEqual(
      expect.stringContaining(FAILURES.NOT_FOUND.phrase),
    ),
  )
  expect(screen.getByRole('dialog', { name: 'Mover tabela' })).toBeTruthy()
})
