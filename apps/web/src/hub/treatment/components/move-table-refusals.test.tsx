import { FAILURES } from '@conexus/contracts'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, listOf, notas, openTreatment, refused, SANKHYA_FOLDER } from '../test-hub.tsx'
import { choose, moveButton, openMove, reader } from '../test-hub-moves.tsx'

// Mover's refusals: the whole window for one the folder does not decide, inside it for the folder's.
const server = hubServer()

const VIEW = {
  list: listOf({ tables: [notas(), notas({ name: 'vendas__pedidos' })] }),
}

test('as duas recusas em palavras: o tratamento que não dá para reescrever é nomeado', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { ...VIEW, readers: [reader('metas')] },
    answers: { move: () => refused('LAKE_TABLE_MOVE_UNREWRITABLE', { table: 'gold.metas' }) },
  })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  await dialog.findByRole('alert')
  expect(screen.getByRole('alert').textContent).toContain(
    'Um tratamento escreve uma coluna com a camada e a tabela',
  )
  expect(screen.getByRole('alert').textContent).toContain('Não dá para mover agora.')
  expect(dialog.getByRole('link', { name: 'Abrir gold.metas' }).getAttribute('href')).toBe(
    `${LIST}/gold/metas`,
  )
  expect(dialog.queryByRole('radio')).toBeNull()
  expect(dialog.queryByRole('button', { name: 'Mover' })).toBeNull()
  expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Entendi' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Entendi' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

// The Hub refuses on the move, or already on the read of the names before it (#2338).
test('as duas recusas em palavras: um tratamento rodando', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: VIEW,
    answers: { move: () => refused('LAKE_TABLE_MOVE_TREATING') },
  })
  const dialog = await openMove()
  await choose(dialog, 'vendas')
  await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
  fireEvent.click(moveButton(dialog))
  expect((await dialog.findByRole('alert')).textContent).toContain(
    FAILURES.LAKE_TABLE_MOVE_TREATING.phrase,
  )
  expect(dialog.queryByRole('button', { name: 'Mover' })).toBeNull()
  expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Entendi' }))
})

// A name too long or taken belongs to the folder chosen: the folders stay, to choose another.
for (const [said, call, code] of [
  ['o nome longo, na leitura dos nomes', 'reach', 'LAKE_TABLE_NAME_TOO_LONG'],
  ['o nome já usado, ao mover', 'move', 'LAKE_TABLE_NAME_TAKEN'],
] as const) {
  test(`a recusa da pasta escolhida fica na janela, com as pastas: ${said}`, async () => {
    openTreatment(server, {
      path: SANKHYA_FOLDER,
      view: VIEW,
      answers: { [call]: () => refused(code) },
    })
    const dialog = await openMove()
    await choose(dialog, 'vendas')
    if (call === 'move') {
      await waitFor(() => expect(moveButton(dialog).disabled).toBe(false))
      fireEvent.click(moveButton(dialog))
    }
    expect((await dialog.findByRole('alert')).textContent).toContain(FAILURES[code].phrase)
    expect(dialog.getAllByRole('alert')).toHaveLength(1)
    expect(dialog.getByRole('radiogroup')).toBeTruthy()
    expect(dialog.queryByRole('button', { name: 'Entendi' })).toBeNull()
    // A move refused says no new name beside why it will not happen.
    expect(dialog.queryByText(/passa de/)).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    if (call === 'reach') expect(moveButton(dialog).disabled).toBe(true)
    // Back on the table's own folder there is nothing refused.
    await choose(dialog, 'sankhya')
    await waitFor(() => expect(dialog.queryByRole('alert')).toBeNull())
  })
}
