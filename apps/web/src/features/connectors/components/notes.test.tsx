import type { ConnectionNote } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../test-hub.tsx'
import { connectionOf } from '../utils/test-fixtures.ts'

const server = hubServer()
const NOTE: ConnectionNote = {
  concept: 'Vendedor do pedido',
  mapping: 'TGFCAB.AD_CODVEND → TGFVEN.CODVEND',
  provedAt: '2026-10-30T14:02:00.000Z',
  provedRows: 20,
  writtenBy: 'Bruno',
  approval: { kind: 'PERSON', name: 'Ana' },
}

async function open(fields: { mayManage: boolean; notes: ConnectionNote[] }) {
  const connection = connectionOf({ name: 'Matriz', state: 'ACTIVE' })
  const view = viewOf({ connections: [connection], ...fields })
  server.use(...connectionsHub(view).handlers)
  mount(pageOf(connection))
  // The Caderno is under the page's Acesso; who reads no table of it gets the access alone, no tabs.
  if (fields.mayManage) fireEvent.click(await screen.findByRole('tab', { name: 'Acesso' }))
  return { connection, view }
}

test('o Caderno mostra conceito, mapa, quando, quantas linhas e quem, e a dona apaga com confirmação', async () => {
  const { connection, view } = await open({ mayManage: true, notes: [NOTE] })
  const notebook = within(await screen.findByRole('region', { name: 'Caderno' }))
  expect(notebook.getByText('Vendedor do pedido')).toBeTruthy()
  expect(notebook.getByText('TGFCAB.AD_CODVEND → TGFVEN.CODVEND')).toBeTruthy()
  expect(notebook.getByText(/provado em 30\/10 por Bruno, com 20 linhas/)).toBeTruthy()
  const gone: string[] = []
  server.use(
    http.delete(
      `*/api/companies/${COMPANY.id}/connections/${connection.id}/notes/:concept`,
      ({ params }) => {
        gone.push(String(params.concept))
        view.notes = []
        return new HttpResponse(null, { status: 204 })
      },
    ),
  )
  fireEvent.click(notebook.getByRole('button', { name: 'Apagar: Vendedor do pedido' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText('Apagar a anotação "Vendedor do pedido"?')).toBeTruthy()
  expect(
    within(dialog).getByText(
      'Quem conversa deixa de usar essa anotação. Ela pode ser anotada de novo.',
    ),
  ).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apagar' }))
  await waitFor(() => expect(gone).toEqual(['Vendedor do pedido']))
  expect(await screen.findByText('Nada anotado nesta ligação ainda.')).toBeTruthy()
})

test('o caderno vazio não nomeia quem anota', async () => {
  await open({ mayManage: true, notes: [] })
  expect(await screen.findByText('Nada anotado nesta ligação ainda.')).toBeTruthy()
})

test('o membro lê o Caderno sem Apagar', async () => {
  await open({ mayManage: false, notes: [NOTE] })
  const notebook = within(await screen.findByRole('region', { name: 'Caderno' }))
  expect(notebook.getByText('Vendedor do pedido')).toBeTruthy()
  const erase = notebook.getByRole('button', { name: 'Apagar: Vendedor do pedido' })
  expect(erase.hasAttribute('disabled')).toBe(true)
})

test('quem aprovou: cada anotação diz "Aprovada por <nome>", a de antes desta etapa diz "Gravada sem aprovação" e quem saiu continua nomeado', async () => {
  await open({
    mayManage: false,
    notes: [
      NOTE,
      { ...NOTE, concept: 'Antiga', approval: { kind: 'NONE' } },
      { ...NOTE, concept: 'Saiu', writtenBy: 'Caio', approval: { kind: 'PERSON', name: 'Davi' } },
    ],
  })
  const notebook = within(await screen.findByRole('region', { name: 'Caderno' }))
  expect(notebook.getByText('Aprovada por Ana')).toBeTruthy()
  expect(notebook.getByText('Gravada sem aprovação')).toBeTruthy()
  expect(notebook.getByText('Aprovada por Davi')).toBeTruthy()
  expect(notebook.getByText(/provado em 30\/10 por Caio, com 20 linhas/)).toBeTruthy()
})
