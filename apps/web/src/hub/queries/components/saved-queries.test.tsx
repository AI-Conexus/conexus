import type { SavedQuery } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { openQueries, savedQuery } from '../test-hub.tsx'

// Salvas: name the query on screen, say who sees it, find it again, delete it.
const server = hubServer()
const ROUTE = `*/api/companies/${COMPANY.id}/data/saved-queries`
const SQL = 'select apelido from bronze.sankhya__vendedores'
const DOWN = 'O banco do Conexus não respondeu. O erro foi registrado. Avise quem cuida do Conexus.'
const WARNING = 'Todos que leem o lake vão ver este texto, com os nomes das tabelas.'

function down() {
  return refusal('DATABASE_UNAVAILABLE')
}

/** Consultas over a Hub that keeps the saved queries it is given. */
function open(kept: SavedQuery[] = []) {
  const sent: unknown[] = []
  const queries = openQueries(server, { saved: kept })
  server.use(
    http.get(ROUTE, () => HttpResponse.json({ queries: kept })),
    http.post(ROUTE, async ({ request }) => {
      const body = Object(await request.json())
      sent.push(body)
      const made = savedQuery({ name: body.name, sql: body.sql, shared: body.shared, at: 9 })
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
  return { ...queries, sent }
}

function field() {
  return screen.findByRole('textbox', { name: 'Consulta' })
}

async function panel() {
  return within(await screen.findByRole('navigation', { name: 'Consultas e tabelas' }))
}

async function openSaveForm(sql = SQL) {
  fireEvent.change(await field(), { target: { value: sql } })
  fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
  return within(await screen.findByRole('dialog', { name: 'Salvar consulta' }))
}

test('Salvar pede um nome e põe a consulta em Minhas, sem rodar nada', async () => {
  const { sent, asked } = open()
  expect(await (await panel()).findByText('Nenhuma consulta salva.')).toBeTruthy()
  const form = await openSaveForm()
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  expect(await form.findByText('Dê um nome à consulta.')).toBeTruthy()
  expect(sent).toEqual([])

  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), {
    target: { value: 'Vendedores' },
  })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  const mine = await (await panel()).findByRole('list', { name: 'Minhas' })
  expect(within(mine).getByRole('link', { name: /Vendedores/ })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sent).toEqual([{ name: 'Vendedores', sql: SQL, shared: false }])
  expect(asked).toEqual([])
})

test('aviso da empresa: marcar "Da empresa" mostra a frase, e desmarcar a tira (critério 31)', async () => {
  const { sent } = open()
  const form = await openSaveForm()
  const share = form.getByRole('checkbox', { name: 'Da empresa' })
  expect(share.getAttribute('aria-checked')).toBe('false')
  expect(form.queryByText(WARNING)).toBeNull()
  fireEvent.click(share)
  expect(await form.findByText(WARNING)).toBeTruthy()
  fireEvent.click(share)
  await waitFor(() => expect(form.queryByText(WARNING)).toBeNull())
  fireEvent.click(share)
  expect(await form.findByText(WARNING)).toBeTruthy()

  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), { target: { value: 'Para todos' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(sent).toEqual([{ name: 'Para todos', sql: SQL, shared: true }]))
})

test('com o texto esvaziado, Salvar não se oferece', async () => {
  open()
  fireEvent.change(await field(), { target: { value: '  ' } })
  expect(await screen.findByRole('button', { name: 'Salvar' })).toHaveProperty('disabled', true)
})

test('Apagar pergunta antes, e só então tira a consulta da lista', async () => {
  open([savedQuery({ name: 'Vendedores', sql: SQL })])
  const side = await panel()
  fireEvent.click(await side.findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  expect(ask.getByText('Apagar a consulta "Vendedores"?')).toBeTruthy()
  fireEvent.click(ask.getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(side.getByRole('link', { name: /Vendedores/ })).toBeTruthy()

  fireEvent.click(side.getByRole('button', { name: 'Apagar Vendedores' }))
  const again = within(await screen.findByRole('alertdialog'))
  fireEvent.click(again.getByRole('button', { name: 'Apagar' }))
  expect(await side.findByText('Nenhuma consulta salva.')).toBeTruthy()
})

test('quando o Hub falha ao listar, o painel mostra a frase da falha e Tentar de novo', async () => {
  openQueries(server)
  server.use(http.get(ROUTE, down))
  const side = await panel()
  expect(await side.findByText(DOWN)).toBeTruthy()
  server.use(
    http.get(ROUTE, () =>
      HttpResponse.json({ queries: [savedQuery({ name: 'Vendas', sql: SQL })] }),
    ),
  )
  fireEvent.click(side.getByRole('button', { name: 'Tentar de novo' }))
  expect(await side.findByRole('link', { name: /Vendas/ })).toBeTruthy()
})

test('quando o Hub falha ao guardar ou apagar, a janela mostra a frase da falha', async () => {
  open([savedQuery({ name: 'Vendedores', sql: SQL })])
  server.use(http.post(ROUTE, down), http.delete(`${ROUTE}/:id`, down))
  const form = await openSaveForm()
  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), { target: { value: 'Outra' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  expect(await form.findByText(DOWN)).toBeTruthy()
  fireEvent.click(form.getByRole('button', { name: 'Fechar' }))

  fireEvent.click(await (await panel()).findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  fireEvent.click(ask.getByRole('button', { name: 'Apagar' }))
  expect(await ask.findByText(DOWN)).toBeTruthy()
})

test('apagar uma consulta que já não existe: ao fechar, a lista é lida de novo', async () => {
  const kept = [savedQuery({ name: 'Vendedores', sql: SQL })]
  open(kept)
  server.use(http.delete(`${ROUTE}/:id`, () => refusal('NOT_FOUND')))
  const side = await panel()
  fireEvent.click(await side.findByRole('button', { name: 'Apagar Vendedores' }))
  const ask = within(await screen.findByRole('alertdialog'))
  // Another tab deleted it meanwhile.
  kept.length = 0
  fireEvent.click(ask.getByRole('button', { name: 'Apagar' }))
  await ask.findByText(/não/i)
  fireEvent.click(ask.getByRole('button', { name: 'Cancelar' }))
  expect(await side.findByText('Nenhuma consulta salva.')).toBeTruthy()
})
