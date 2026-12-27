import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { Conexus, createConexus } from '../../../main.tsx'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../../platform/test-hub.tsx'
import {
  accessRead,
  accessView,
  CARLA,
  changedAccess,
  changedRole,
  pickOption,
} from '../../../platform/test-hub-access.tsx'

const server = hubServer()
const ACCESS = `/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}/access`
const MIGRATED = { ...CARLA, role: null, everyRole: true, roleDeclared: false }

/** Pedidos with its list in `view`, opened; every change of a role is recorded and answered. */
async function open(view: { list: ReturnType<typeof accessView> }, answer: () => Response) {
  const bodies: unknown[] = []
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: true }),
    accessRead(view),
    http.put(`*${ACCESS}/:personId`, async ({ request }) => {
      bodies.push(await request.json())
      return answer()
    }),
  )
  const address = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}/access`
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [address] }))} />)
  await screen.findByRole('heading', { name: 'Quem usa o app' })
  return bodies
}

test('quem a migração pôs: "Todos os papéis, como antes", sem aviso de papel; escolher um papel troca', async () => {
  const view = { list: accessView({ people: [MIGRATED], invitations: [] }) }
  const bodies = await open(view, () => changedRole('gerente'))
  const field = await screen.findByLabelText('Papel de Carla Souza')
  expect(field.textContent).toBe('Todos os papéis, como antes')
  expect(screen.queryByText('Papel que a versão publicada não tem mais')).toBeNull()
  await pickOption('Papel de Carla Souza', 'Gerente')
  await waitFor(() => expect(bodies).toEqual([changedAccess(MIGRATED, 'gerente')]))
})

test('o papel mudou depois que a tela leu: a linha diz, "Ver como está agora" mostra o atual, e uma nova escolha salva tira o aviso', async () => {
  const view = { list: accessView() }
  let refuses = true
  const bodies = await open(view, () => {
    if (!refuses) return changedRole('gerente')
    view.list = accessView({ people: [{ ...CARLA, role: null, everyRole: true }] })
    return refusal('WRITE_STALE')
  })
  await pickOption('Papel de Carla Souza', 'Gerente')
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Isto mudou depois que você abriu. Sua alteração não foi salva.',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(screen.getByLabelText('Papel de Carla Souza').textContent).toBe(
    'Todos os papéis, como antes',
  )
  expect(bodies).toHaveLength(1)
  await pickOption('Papel de Carla Souza', 'Gerente')
  await screen.findByRole('alert')
  refuses = false
  await pickOption('Papel de Carla Souza', 'Vendedor')
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(bodies).toHaveLength(3)
})
