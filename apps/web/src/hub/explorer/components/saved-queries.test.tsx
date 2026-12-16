import { SavedQuery } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { EXPLORER, openExplorer } from '../test-hub.tsx'

// Consultas salvas: name the query on screen, find it again, put it back in the field, delete it.
const server = hubServer()
const ROUTE = `*/api/companies/${COMPANY.id}/data/saved-queries`
const SQL = 'select apelido from bronze.sankhya__vendedores'
const DOWN = 'O banco do Conexus não respondeu. O erro foi registrado. Avise quem cuida do Conexus.'

function savedQuery(name: string, sql: string, at = 1): SavedQuery {
  return SavedQuery.parse({
    id: `00000000-0000-4000-8000-00000000000${at}`,
    name,
    sql,
    createdAt: '2026-12-10T12:00:00Z',
    owner: { id: 'person-ana', name: 'Ana Lima' },
    mine: true,
    shared: false,
  })
}

function down() {
  return refusal('DATABASE_UNAVAILABLE')
}

/** The Explorer over a Hub that keeps the saved queries it is given. */
function open(kept: SavedQuery[] = [], path?: string) {
  const sent: unknown[] = []
  const explorer = openExplorer(server, {}, path)
  server.use(
    http.get(ROUTE, () => HttpResponse.json({ queries: kept })),
    http.post(ROUTE, async ({ request }) => {
      const body = Object(await request.json())
      sent.push(body)
      const made = savedQuery(body.name, body.sql, 9)
      kept.unshift(made)
      return HttpResponse.json(made, { status: 201 })
    }),
    http.delete(`${ROUTE}/:id`, ({ params }) => {
      kept.splice(
        kept.findIndex(({ id }) => id === params.id),
        1,
      )
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return { ...explorer, sent }
}

function field() {
  return screen.findByRole('textbox', { name: 'Consulta' })
}

async function openSaveForm() {
  fireEvent.change(await field(), { target: { value: SQL } })
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Salvar consulta' }))
  return within(await screen.findByRole('dialog', { name: 'Salvar consulta' }))
}

test('Salvar consulta pede um nome e põe a consulta em Consultas salvas, sem reler o lake', async () => {
  // With a table chosen, so its first rows are a read that a careless save would repeat.
  const { sent, asked } = open([], `${EXPLORER}?table=bronze.sankhya__notas`)
  expect(await screen.findByText('Nenhuma consulta salva.')).toBeTruthy()
  expect(await screen.findByRole('table', { name: 'Notas e pedidos' })).toBeTruthy()
  const form = await openSaveForm()
  const reads = asked.length
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  expect(await form.findByText('Dê um nome à consulta.')).toBeTruthy()
  expect(sent).toEqual([])

  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), {
    target: { value: 'Vendedores' },
  })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  const list = await screen.findByRole('list', { name: 'Consultas salvas' })
  expect(within(list).getByRole('button', { name: 'Vendedores' })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sent).toEqual([{ name: 'Vendedores', sql: SQL, shared: false }])
  expect(asked.length).toBe(reads)
})

test('tocar numa consulta salva põe o SQL no campo sem rodar, mesmo depois de editado', async () => {
  const { asked } = open([savedQuery('Vendedores', SQL)])
  const kept = await screen.findByRole('button', { name: 'Vendedores' })
  fireEvent.click(kept)
  expect(await field()).toHaveProperty('value', SQL)
  fireEvent.change(await field(), { target: { value: 'select 1' } })
  fireEvent.click(kept)
  expect(await field()).toHaveProperty('value', SQL)
  expect(asked).toEqual([])
})

test('escolher uma tabela deixa a consulta salva para trás', async () => {
  open([savedQuery('Vendedores', SQL)])
  fireEvent.click(await screen.findByRole('button', { name: 'Vendedores' }))
  fireEvent.click(screen.getByRole('link', { name: 'Notas e pedidos' }))
  await waitFor(async () =>
    expect(await field()).toHaveProperty('value', 'select * from bronze.sankhya__notas limit 200'),
  )
})

test('Apagar pergunta antes, e só então tira a consulta da lista', async () => {
  open([savedQuery('Vendedores', SQL)])
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  expect(ask.getByText('Apagar a consulta "Vendedores"?')).toBeTruthy()
  fireEvent.click(ask.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByRole('button', { name: 'Vendedores' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Apagar Vendedores' }))
  const again = within(await screen.findByRole('alertdialog'))
  fireEvent.click(again.getByRole('button', { name: 'Apagar' }))
  expect(await screen.findByText('Nenhuma consulta salva.')).toBeTruthy()
})

test('quando o Hub falha ao listar, a lista mostra a frase da falha e Tentar de novo', async () => {
  openExplorer(server)
  server.use(http.get(ROUTE, down))
  expect(await screen.findByText(DOWN)).toBeTruthy()
  server.use(http.get(ROUTE, () => HttpResponse.json({ queries: [savedQuery('Vendas', SQL)] })))
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('button', { name: 'Vendas' })).toBeTruthy()
})

test('quando o Hub falha ao guardar ou apagar, a janela mostra a frase da falha', async () => {
  open([savedQuery('Vendedores', SQL)])
  server.use(http.post(ROUTE, down), http.delete(`${ROUTE}/:id`, down))
  const form = await openSaveForm()
  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), { target: { value: 'Outra' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  expect(await form.findByText(DOWN)).toBeTruthy()
  fireEvent.click(form.getByRole('button', { name: 'Fechar' }))

  fireEvent.click(await screen.findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  fireEvent.click(ask.getByRole('button', { name: 'Apagar' }))
  expect(await ask.findByText(DOWN)).toBeTruthy()
})

test('apagar uma consulta que já não existe: ao fechar, a lista é lida de novo', async () => {
  const kept = [savedQuery('Vendedores', SQL)]
  open(kept)
  server.use(http.delete(`${ROUTE}/:id`, () => refusal('NOT_FOUND')))
  fireEvent.click(await screen.findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  // Another tab deleted it meanwhile.
  kept.length = 0
  fireEvent.click(ask.getByRole('button', { name: 'Apagar' }))
  await ask.findByText(/não/i)
  fireEvent.click(ask.getByRole('button', { name: 'Cancelar' }))
  expect(await screen.findByText('Nenhuma consulta salva.')).toBeTruthy()
})

test('com o campo esvaziado, o resultado não oferece o que salvar', async () => {
  open()
  const form = await openSaveForm()
  fireEvent.click(form.getByRole('button', { name: 'Fechar' }))
  fireEvent.change(await field(), { target: { value: '  ' } })
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Salvar consulta' })).toBeNull())
  expect(screen.queryByRole('button', { name: 'Salvar como tratamento' })).toBeNull()
})
