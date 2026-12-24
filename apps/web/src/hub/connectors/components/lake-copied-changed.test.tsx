// Defect: a save refused because someone else saved first loses what the person had chosen, or a
// read again during the edit moves what they saw, so the refusal never happens (card #2350).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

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

test('uma releitura durante a edição não muda o `from` nem apaga o marcado', async () => {
  const { section, sent, view } = await openTables(server, { lake: lake() })
  await include(section, 'Parceiros')
  view.lake = lake([...MINE, 'TGFNFE'])
  // Any write reads everything again.
  fireEvent.click(within(section).getByRole('button', { name: 'Rodar agora' }))
  await waitFor(() => expect(box(section, 'Dados da NF-e')).toBe('true'))
  expect(box(section, 'Parceiros')).toBe('true')

  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(sent.some((one) => one.method === 'PUT')).toBe(true))
  expect(sent.find((one) => one.method === 'PUT')?.body).toMatchObject({ from: { tables: seen } })
  expect(screen.queryByRole('alertdialog')).toBeNull()
})
