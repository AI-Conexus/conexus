import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ANA } from '../../../platform/fixtures.ts'
import { companyRead, hubServer, memberView } from '../../../platform/test-hub.tsx'
import { accessHub, choose, GIL, MATRIZ, NO_LAKE, openAccess } from '../test-hub.tsx'

// Another administrator changes an access while this screen is open (code C38).

const server = hubServer()
const CHANGED = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'

/** Gil's grants, which the test changes under the screen as the other administrator would. */
async function openGil() {
  const gil = {
    to: { kind: 'PERSON', personId: GIL.personId },
    connections: [{ connectionId: MATRIZ.id, access: { kind: 'READ' } }],
    lake: { ...NO_LAKE, bronze: { kind: 'LAYER' } },
  }
  const sent = accessHub(server, 'owner', [gil])
  openAccess()
  await choose('Grupo ou pessoa', 'Gil Souza')
  await screen.findByRole('region', { name: 'Matriz' })
  return { gil, sent }
}

/** A new read starts the form again, so the box is looked up on each try. */
async function shows(label: string, option: string) {
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: label }).textContent).toBe(option),
  )
}

function saveData() {
  const data = within(screen.getByRole('region', { name: 'Dados' }))
  fireEvent.click(data.getByRole('button', { name: 'Salvar o acesso aos dados' }))
}

test('a camada que outro tirou não volta: a tela diz que mudou e o botão mostra o atual', async () => {
  const { gil } = await openGil()
  gil.lake.bronze = { kind: 'NONE' }
  await choose('Acesso à camada Bronze', 'Escolher tabelas')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Notas e pedidos' }))
  saveData()

  expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
  // What the person chose stays until they ask for what stands.
  await shows('Acesso à camada Bronze', 'Escolher tabelas')
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await shows('Acesso à camada Bronze', 'Nada')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('outra camada muda sem pisar na que outro tirou', async () => {
  const { gil, sent } = await openGil()
  gil.lake.bronze = { kind: 'NONE' }
  await choose('Acesso à camada Ouro', 'A camada inteira')
  saveData()

  expect(await screen.findByText('Acesso salvo.')).toBeTruthy()
  expect(sent[0]?.[1]).toEqual({
    to: gil.to,
    place: { kind: 'LAKE' },
    from: { gold: { kind: 'NONE' } },
    set: { gold: { kind: 'LAYER' } },
  })
  await shows('Acesso à camada Bronze', 'Nada')
})

test('no sistema, o acesso que outro tirou não volta', async () => {
  const { gil } = await openGil()
  gil.connections = []
  await choose('Acesso a Matriz', 'Lê e escreve')
  fireEvent.click(screen.getByRole('button', { name: 'Salvar o acesso a Matriz' }))

  expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
  await shows('Acesso a Matriz', 'Lê e escreve')
  fireEvent.click(screen.getByRole('button', { name: 'Ver como está agora' }))
  await shows('Acesso a Matriz', 'Nada')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('salvar o acesso a um sistema relê a página sem apagar o marcado nas camadas, e o visto não muda', async () => {
  const { gil, sent } = await openGil()
  await choose('Acesso à camada Bronze', 'Escolher tabelas')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Notas e pedidos' }))
  gil.lake.silver = { kind: 'LAYER' }
  await choose('Acesso a Matriz', 'Lê e escreve')
  fireEvent.click(screen.getByRole('button', { name: 'Salvar o acesso a Matriz' }))
  // The list was read again: a layer nobody touched shows what stands now.
  await shows('Acesso à camada Prata', 'A camada inteira')

  await shows('Acesso à camada Bronze', 'Escolher tabelas')
  expect(
    screen.getByRole('checkbox', { name: 'Notas e pedidos' }).getAttribute('aria-checked'),
  ).toBe('true')
  saveData()
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(Object(sent[1]?.[1]).from).toEqual({ bronze: { kind: 'LAYER' } })
})

test('a pessoa sai da empresa com um acesso escolhido: a tela diz que mudou em vez de sumir', async () => {
  const { gil } = await openGil()
  await choose('Acesso à camada Bronze', 'Escolher tabelas')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Notas e pedidos' }))
  // Gil is taken out of the company, and his grants with him.
  gil.lake.bronze = { kind: 'NONE' }
  const ana = memberView({ personId: ANA.id, name: ANA.name, email: ANA.email, role: 'owner' })
  server.use(...companyRead({ role: 'owner', members: [ana] }))
  saveData()

  const see = await screen.findByRole('button', { name: 'Ver como está agora' })
  const data = within(screen.getByRole('region', { name: 'Dados' }))
  expect(data.getByRole('alert').textContent).toBe(CHANGED)
  // A system nothing was changed on says nothing.
  expect(screen.queryByRole('region', { name: 'Matriz' })).toBeNull()
  // The refused save was read again: Gil is no longer offered.
  expect(screen.getByText(/Escolha um grupo para começar\./)).toBeTruthy()
  fireEvent.click(see)
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Dados' })).toBeNull())
  expect(screen.queryByRole('alert')).toBeNull()
})
