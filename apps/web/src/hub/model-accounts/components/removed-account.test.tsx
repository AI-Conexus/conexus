import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import type { View } from '../test-hub.tsx'
import { accountOf, modelHub, pickFromMenu } from '../test-hub.tsx'

// Defect: the name a person typed, or the people they ticked, is thrown away with no word when
// someone else removes the account meanwhile (card #2426).
const server = hubServer()
const PAGE = `/${COMPANY.nickname}/settings/model-accounts`
const SAID = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'

/** Someone removes the only account just before the person's save, which the Hub then refuses. */
function removedAtSave() {
  const shown: View = {
    company: [accountOf({ label: 'Time 1', position: 0 })],
    mine: [],
    order: [],
    kinds: [],
    mayManage: true,
  }
  function gone() {
    shown.company = []
    return refusal('WRITE_STALE')
  }
  const hub = modelHub(shown, { change: gone, assign: gone })
  server.use(...hub.handlers)
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PAGE] }))} />)
  return hub
}

test('a conta removida com o nome digitado: o nome fica, a tela diz que mudou e o botão fecha', async () => {
  removedAtSave()
  await pickFromMenu('Time 1', 'Renomear')
  const field = await screen.findByLabelText('Novo nome de Time 1')
  fireEvent.change(field, { target: { value: 'Meu nome' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nome' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Salvar nome' })).toBeNull())
  expect((await screen.findByRole('alert')).textContent).toBe(SAID)
  expect(field).toHaveProperty('value', 'Meu nome')
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByLabelText('Novo nome de Time 1')).toBeNull())
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a conta removida com pessoas marcadas: a marca fica, a tela diz que mudou e o botão fecha', async () => {
  removedAtSave()
  await pickFromMenu('Time 1', 'Dar a pessoas…')
  const dialog = within(await screen.findByRole('alertdialog'))
  const diego = await dialog.findByRole('checkbox', { name: 'Diego' })
  fireEvent.click(diego)
  fireEvent.click(dialog.getByRole('button', { name: 'Salvar' }))
  await waitFor(() =>
    expect(dialog.getByRole('button', { name: 'Salvar' })).toHaveProperty('disabled', true),
  )
  expect((await dialog.findByRole('alert')).textContent).toBe(SAID)
  expect(diego.getAttribute('aria-checked')).toBe('true')
  fireEvent.click(dialog.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})
