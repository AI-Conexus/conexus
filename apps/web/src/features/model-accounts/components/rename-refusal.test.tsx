import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import type { View } from '../test-hub.tsx'
import { accountOf, modelHub, pickFromMenu } from '../test-hub.tsx'

const server = hubServer()
const PAGE = `/${COMPANY.nickname}/settings/model-accounts`

test('o nome digitado antes da mudança de outra pessoa é recusado, fica na tela e passa pela releitura que falha', async () => {
  const shown: View = {
    company: [accountOf({ label: 'Time 1', position: 0 })],
    mine: [],
    order: [],
    kinds: [],
    mayManage: true,
  }
  let failing = false
  const hub = modelHub(shown, {
    change: () => {
      failing = true
      return refusal('WRITE_STALE')
    },
  })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/model-accounts`, () =>
      failing ? refusal('DATABASE_UNAVAILABLE') : undefined,
    ),
    ...hub.handlers,
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [PAGE] }))} />)
  await pickFromMenu('Time 1', 'Renomear')
  const field = await screen.findByLabelText('Novo nome de Time 1')
  fireEvent.change(field, { target: { value: 'Meu nome' } })
  shown.company = shown.company.map((one) => ({ ...one, label: 'Nome de outra pessoa' }))
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nome' }))
  const see = await screen.findByRole('button', { name: 'Ver como está agora' })
  // The read after the refusal failed: the screen still holds what was read before and typed.
  fireEvent.click(see)
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2))
  expect(field).toHaveProperty('value', 'Meu nome')
  failing = false
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(screen.getByLabelText('Novo nome de Nome de outra pessoa')).toHaveProperty(
    'value',
    'Nome de outra pessoa',
  )
  expect(hub.sent.map((one) => one.body)).toEqual([
    { from: { label: 'Time 1' }, set: { label: 'Meu nome' } },
  ])
})
