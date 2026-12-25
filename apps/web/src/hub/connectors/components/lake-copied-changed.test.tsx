// Defect: a save refused because someone else saved first loses what the person had chosen, or a
// read again during the edit moves what they saw, so the refusal never happens (card #2350).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import type { Answers } from '../test-hub.tsx'
import { connectionsHub, mark, mount, next, sourceOf, viewOf } from '../test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { connectionOf } from '../utils/test-fixtures.ts'
import { copiedLake, readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const MINE = ['TGFCAB', 'TGFITE']
const seen = [
  { source: 'TGFCAB', name: 'sankhya__tgfcab' },
  { source: 'TGFITE', name: 'sankhya__tgfite' },
]
function lake(sources: readonly string[] = MINE) {
  return copiedLake(sources, { startDate: '2021-11-24' })
}

/** Opens "Outras tabelas" and marks `table`, not copied yet. */
async function include(section: HTMLElement, table: string) {
  fireEvent.click(within(section).getByRole('button', { name: /^Outras tabelas do Sankhya/ }))
  fireEvent.click(await within(section).findByRole('checkbox', { name: table }))
}

function box(section: HTMLElement, table: string) {
  return within(section).getByRole('checkbox', { name: table }).getAttribute('aria-checked')
}

test('recusada: o escolhido fica, o aviso aparece e "Ver como está agora" traz o atual', async () => {
  const { section, view } = await openTables(
    server,
    { lake: lake() },
    { copy: () => refusal('WRITE_STALE') },
  )
  await include(section, 'Parceiros')
  // Someone else included their own table meanwhile.
  view.lake = lake([...MINE, 'TGFNFE'])
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))

  const see = await within(section).findByRole('button', { name: 'Ver como está agora' })
  expect(within(section).getByRole('alert').textContent).toContain(
    'Isto mudou depois que você abriu.',
  )
  expect(box(section, 'Parceiros')).toBe('true')

  fireEvent.click(see)
  await waitFor(() => expect(within(section).queryByRole('alert')).toBeNull())
  expect(box(section, 'Parceiros')).toBe('false')
  expect(box(section, 'Dados da NF-e')).toBe('true')
  const save = within(section).getByRole('button', { name: 'Salvar' })
  expect(save.hasAttribute('disabled')).toBe(true)
})

test('com a releitura falha, "Ver como está agora" mantém o aviso; lida, traz o atual', async () => {
  const answers: Answers = {}
  answers.copy = () => {
    // The read that follows the refused write fails.
    answers.lake = () => refusal('DATABASE_UNAVAILABLE')
    return refusal('WRITE_STALE')
  }
  const { section, view } = await openTables(server, { lake: lake() }, answers)
  await include(section, 'Parceiros')
  view.lake = lake([...MINE, 'TGFNFE'])
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  const see = await within(section).findByRole('button', { name: 'Ver como está agora' })

  fireEvent.click(see)
  // Its own sentence that the read failed, under the refusal.
  await waitFor(() => expect(within(section).getAllByRole('alert')).toHaveLength(2))
  expect(within(section).getAllByRole('alert')[0]?.textContent).toContain(
    'Isto mudou depois que você abriu.',
  )
  expect(box(section, 'Parceiros')).toBe('true')

  delete answers.lake
  fireEvent.click(see)
  await waitFor(() => expect(within(section).queryByRole('alert')).toBeNull())
  expect(box(section, 'Parceiros')).toBe('false')
  expect(box(section, 'Dados da NF-e')).toBe('true')
})

/** The read again the browser makes when the person comes back to the tab. */
function comeBack() {
  window.dispatchEvent(new Event('visibilitychange'))
}

/** Asked of the whole document: a choice that left the screen is not found. */
function onScreen(table: string) {
  return screen.getByRole('checkbox', { name: table }).getAttribute('aria-checked')
}

test('uma releitura durante a edição, que falhe ou não, não muda o `from` nem apaga o marcado', async () => {
  const answers: Answers = {}
  const { section, sent, view } = await openTables(server, { lake: lake() }, answers)
  await include(section, 'Parceiros')

  answers.lake = () => refusal('DATABASE_UNAVAILABLE')
  comeBack()
  const retry = await screen.findByRole('button', { name: 'Tentar de novo' })
  expect(onScreen('Parceiros')).toBe('true')

  // The retry brings someone else's table: it shows, and the choice stays over what stands.
  delete answers.lake
  view.lake = lake([...MINE, 'TGFNFE'])
  fireEvent.click(retry)
  await waitFor(() => expect(onScreen('Dados da NF-e')).toBe('true'))
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  expect(onScreen('Parceiros')).toBe('true')

  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(sent.some((one) => one.method === 'PUT')).toBe(true))
  expect(sent.find((one) => one.method === 'PUT')?.body).toMatchObject({ from: { tables: seen } })
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

/** The window of the first copy, opened on a source with none, at its last step. */
async function toCopy(answers: Answers = {}) {
  const connection = connectionOf({ name: 'Matriz', state: 'ACTIVE' })
  const view = viewOf({ connections: [connection], lake: readyLake() })
  server.use(...connectionsHub(view, answers).handlers)
  mount(sourceOf(connection))
  fireEvent.click(await screen.findByRole('tab', { name: /^Tabelas/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Escolher o que copiar' }))
  const dialog = await screen.findByRole('dialog', { name: 'Ligar Sankhya' })
  mark(dialog, 'Notas e pedidos')
  next(dialog)
  const copy = await within(dialog).findByRole('button', { name: 'Ligar e copiar agora' })
  return { view, dialog, copy }
}

test('a primeira cópia recusada fica na janela, com o aviso, quando a de outra pessoa já aparece', async () => {
  const { view, dialog, copy } = await toCopy({ copy: () => refusal('WRITE_STALE') })
  // Someone else set this copy first, and the reread after the save brings it.
  view.lake = copiedLake(['TGFNFE'])
  fireEvent.click(copy)

  // The refusal is said once every reread of the write answered, their copy's among them.
  const alert = await within(dialog).findByRole('alert')
  expect(alert.textContent).toContain('Isto mudou depois que você abriu.')
  // The page behind the window shows their copy, and the window is still the same one.
  expect(screen.getByText(/sankhya__tgfnfe/)).toBeTruthy()
  expect(screen.getByRole('dialog', { name: 'Ligar Sankhya' })).toBe(dialog)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a primeira cópia gravada pela tela da fonte fecha a janela, mesmo após uma releitura que falhou', async () => {
  const answers: Answers = {}
  const { dialog, copy } = await toCopy(answers)
  answers.lake = () => refusal('DATABASE_UNAVAILABLE')
  comeBack()
  // The page behind the window says so; the window and what was chosen in it stay.
  await screen.findByText('Tentar de novo')
  expect(screen.getByRole('dialog', { name: 'Ligar Sankhya' })).toBe(dialog)
  delete answers.lake
  fireEvent.click(copy)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await screen.findByText(/sankhya__tgfcab/)
})

test('outra pessoa tira a última tabela com a cópia editada: a tela diz que mudou no lugar do formulário', async () => {
  const { section, view } = await openTables(server, { lake: lake() })
  await include(section, 'Parceiros')
  view.lake = lake([])
  comeBack()

  const see = await screen.findByRole('button', { name: 'Ver como está agora' })
  const now = screen.getByRole('region', { name: 'Tabelas no lake' })
  expect(within(now).getByRole('alert').textContent).toBe(
    'Isto mudou depois que você abriu. Sua alteração não foi salva.',
  )
  fireEvent.click(see)
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(screen.getByRole('button', { name: 'Escolher o que copiar' })).toBeTruthy()
})

test('outra pessoa tira a última tabela sem nada editado: a tela só atualiza', async () => {
  const { view } = await openTables(server, { lake: lake() })
  view.lake = lake([])
  comeBack()
  expect(await screen.findByRole('button', { name: 'Escolher o que copiar' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
