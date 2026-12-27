import { screen, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { failed, listOf, notas, openTreatment, refused } from '../../transformation/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// Rodar agora on a table's page: the copy's round on the Bronze, the treatment run on a treated
// table that failed; a refusal says its sentence and an open round keeps the button off.
const server = hubServer()
const BRONZE = `${LIST}/bronze/sankhya__notas`
const SILVER = `${LIST}/silver/sankhya__notas`
const ROWS = { kind: 'ROWS' as const, columns: [], rows: [], more: false, copiedAt: null }
const RUN = `*/api/companies/${COMPANY.id}/connections/:connectionId/lake-copy/run`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('Bronze: Rodar agora recusado diz a frase da recusa', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  server.use(http.post(RUN, () => refusal('COPY_LAKE_NOT_READY')))
  const page = await main()
  ;(await page.findByRole('button', { name: 'Rodar agora' })).click()
  expect(
    await page.findByText('O lake desta empresa não está pronto. Peça ao operador do Conexus.', {
      exact: false,
    }),
  ).toBeTruthy()
})

test('Bronze: com a rodada da ligação aberta, Rodar agora fica desligado', async () => {
  const running = lakeRun({ outcome: 'RUNNING', endedAt: null, progress: null })
  openData(
    server,
    { tables: [lakeTable(), lakeTable({ name: 'sankhya__itens', lastRun: running })], rows: ROWS },
    BRONZE,
  )
  const page = await main()
  expect(await page.findByRole('button', { name: 'Rodar agora' })).toHaveProperty('disabled', true)
})

test('Bronze: sem gerir cópias, não há Rodar agora', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE, 'member')
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'bronze.sankhya__notas' })
  expect(page.queryByRole('button', { name: 'Rodar agora' })).toBeNull()
})

function silverFailed(may?: { approveTreatment: boolean }) {
  return openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    ...(may !== undefined && { may }),
    view: { list: listOf({ tables: [notas({ lastRun: failed('TREAT_ENGINE_FAILED') })] }) },
    answers: { run: () => refused('ALREADY_RUNNING') },
  })
}

test('Prata caída: Rodar agora da faixa é o da rodada de tratamento e diz a recusa', async () => {
  const { sent } = silverFailed()
  const page = await main()
  await page.findByRole('alert')
  page.getByRole('button', { name: 'Rodar agora' }).click()
  expect(
    await page.findByText('Uma rodada de tratamento já está em curso.', { exact: false }),
  ).toBeTruthy()
  expect(sent.map((one) => one.path)).toContain(`/api/companies/${COMPANY.id}/data/treated/run`)
})

test('Prata caída: sem approveTreatment, a faixa não roda nada', async () => {
  silverFailed({ approveTreatment: false })
  const page = await main()
  await page.findByRole('alert')
  expect(page.queryByRole('button', { name: 'Rodar agora' })).toBeNull()
  expect(page.queryByRole('button', { name: 'Copiar de novo' })).toBeNull()
})
