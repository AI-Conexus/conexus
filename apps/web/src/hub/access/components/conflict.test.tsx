import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { accessHub, choose, GIL, MATRIZ, NO_LAKE, openAccess } from '../test-hub.tsx'

// Another administrator changes an access while this screen is open (code C38).

const server = hubServer()
const CHANGED =
  'Isto mudou enquanto você olhava. Confira o que está na tela agora e faça a mudança de novo.'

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

test('a camada que outro tirou não volta: a tela lê de novo e diz que mudou', async () => {
  const { gil } = await openGil()
  gil.lake.bronze = { kind: 'NONE' }
  await choose('Acesso à camada Bronze', 'Escolher tabelas')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Notas e pedidos' }))
  saveData()

  expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
  await shows('Acesso à camada Bronze', 'Nada')
  expect(screen.getByRole('alert').textContent).toBe(CHANGED)
})

test('outra camada muda sem pisar na que outro tirou', async () => {
  const { gil, sent } = await openGil()
  gil.lake.bronze = { kind: 'NONE' }
  await choose('Acesso à camada Ouro', 'A camada inteira')
  saveData()

  expect(await screen.findByText('Acesso salvo.')).toBeTruthy()
  expect(Object(sent[0]?.[1]).lake).toEqual({
    gold: { from: { kind: 'NONE' }, access: { kind: 'LAYER' } },
  })
  await shows('Acesso à camada Bronze', 'Nada')
})

test('no sistema, o acesso que outro tirou não volta', async () => {
  const { gil } = await openGil()
  gil.connections = []
  await choose('Acesso a Matriz', 'Lê e escreve')
  fireEvent.click(screen.getByRole('button', { name: 'Salvar o acesso a Matriz' }))

  expect((await screen.findByRole('alert')).textContent).toBe(CHANGED)
  await shows('Acesso a Matriz', 'Nada')
  expect(screen.getByRole('alert').textContent).toBe(CHANGED)
})
