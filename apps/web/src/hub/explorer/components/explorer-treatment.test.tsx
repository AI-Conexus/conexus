import { ProposedTreatment } from '@conexus/hub-api'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { pickOption } from '../../../platform/test-hub-access.tsx'
import { listOf, modelOf, NEW_ID, refused, venda, version } from '../../treatment/test-hub.tsx'
import { openExplorer, rows } from '../test-hub.tsx'

// Salvar como tratamento: the query on screen becomes a proposal through Novo tratamento's own form.
const server = hubServer()
const SQL = 'select nunota from bronze.sankhya__notas'
const SAVE_AS = 'Salvar como tratamento'
const MODELS = `*/api/companies/${COMPANY.id}/data/treated/models`

async function run(sql: string) {
  await screen.findByRole('heading', { name: 'Explorer', level: 1 })
  fireEvent.change(await screen.findByRole('textbox', { name: 'Consulta' }), {
    target: { value: sql },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))
  await screen.findByRole('table', { name: 'Consulta' })
}

async function openForm() {
  fireEvent.click(screen.getByRole('button', { name: SAVE_AS }))
  return within(await screen.findByRole('dialog', { name: SAVE_AS }))
}

function save(form: ReturnType<typeof within>) {
  fireEvent.change(form.getByRole('textbox', { name: 'Nome' }), { target: { value: 'venda' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
}

test('Salvar como tratamento abre o formulário com a consulta e, salvo, o tratamento à espera do sim', async () => {
  const sent: unknown[] = []
  const { history } = openExplorer(server)
  server.use(
    http.post(MODELS, async ({ request }) => {
      sent.push(await request.json())
      const proposed = { id: NEW_ID, name: 'venda', description: '', version: version() }
      return HttpResponse.json(ProposedTreatment.parse(proposed), { status: 201 })
    }),
    http.get(`${MODELS}/${NEW_ID}`, () =>
      HttpResponse.json(modelOf({ id: NEW_ID, versions: [version()] })),
    ),
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json(listOf({ tables: [venda({ id: NEW_ID })] })),
    ),
  )
  await run(SQL)
  const form = await openForm()
  expect(form.getByRole('textbox', { name: 'SQL' })).toHaveProperty('value', SQL)
  save(form)
  expect(await screen.findByRole('link', { name: /Espera aprovação/ })).toBeTruthy()
  expect(history.location.pathname).toBe(`/${COMPANY.nickname}/data/treatments/venda`)
  expect(sent).toEqual([{ name: 'venda', description: '', sql: SQL, tests: [] }])
})

test('escolher o teste "existe em" mantém o formulário e a consulta enquanto as tabelas chegam', async () => {
  openExplorer(server)
  const held = Promise.withResolvers<void>()
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, async () => {
      await held.promise
      return HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] })
    }),
  )
  await run(SQL)
  const field = screen.getByRole('textbox', { name: 'Consulta' })
  const form = await openForm()
  fireEvent.click(form.getByRole('button', { name: 'Acrescentar teste' }))
  await pickOption('Tipo', 'existe em', form)
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
  expect(screen.getByRole('dialog', { name: SAVE_AS })).toBeTruthy()
  expect(form.getByRole('textbox', { name: 'SQL' })).toHaveProperty('value', SQL)
  expect(field.isConnected).toBe(true)
  expect(field).toHaveProperty('value', SQL)
  held.resolve()
})

test('um membro vê o resultado sem Salvar como tratamento', async () => {
  openExplorer(server, { role: 'member' })
  await run(SQL)
  expect(screen.queryByRole('button', { name: SAVE_AS })).toBeNull()
})

test('um resultado sem linhas não oferece Salvar como tratamento', async () => {
  openExplorer(server, { read: () => rows({ rows: [] }) })
  await screen.findByRole('heading', { name: 'Explorer', level: 1 })
  fireEvent.change(await screen.findByRole('textbox', { name: 'Consulta' }), {
    target: { value: SQL },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))
  await screen.findByText('A consulta não trouxe linhas.')
  expect(screen.queryByRole('button', { name: SAVE_AS })).toBeNull()
})

test('nome sem área: a recusa do Hub aparece no campo SQL do formulário', async () => {
  openExplorer(server)
  server.use(
    http.post(MODELS, () => refused('TREATMENT_INPUT_UNQUALIFIED', { table: 'sankhya__notas' })),
  )
  await run('select nunota from sankhya__notas')
  const form = await openForm()
  save(form)
  const sql = form.getByRole('textbox', { name: 'SQL' })
  const error = await form.findByRole('alert')
  expect(sql.getAttribute('aria-invalid')).toBe('true')
  expect(sql.getAttribute('aria-describedby')).toBe(error.id)
})
