import { screen, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { built, listOf, notas, openTreatment } from '../../treatment/test-hub.tsx'
import { LIST } from '../test-hub.tsx'

// The Linhas tab of a table as the lake answers its first rows: each answer with its own sentence.
const server = hubServer()
const SILVER = `${LIST}/silver/sankhya__notas`

function open(rows?: NonNullable<Parameters<typeof openTreatment>[1]>['rows']) {
  openTreatment(server, {
    path: SILVER,
    ...(rows !== undefined && { rows }),
    view: { list: listOf({ tables: [notas({ lastRun: built(), rows: 3 })] }) },
  })
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('o lake ocupado diz que está ocupado, não que a tabela não tem linhas', async () => {
  open({ kind: 'BUSY', waitMs: null })
  const page = await main()
  expect(await page.findByText('O lake está ocupado. Tente de novo em instantes.')).toBeTruthy()
  expect(page.queryByText('Ainda sem linhas.')).toBeNull()
  expect(page.getByRole('tab', { name: 'Colunas 2' })).toBeTruthy()
})

test('leituras demais seguidas dizem a frase de hoje, com Tentar de novo', async () => {
  open()
  server.use(
    http.post(`*/api/companies/${COMPANY.id}/data/read`, () => refusal('LAKE_READS_EXCEEDED')),
  )
  const page = await main()
  expect(
    await page.findByText('Muitas leituras do lake seguidas. Espere um minuto e tente de novo.'),
  ).toBeTruthy()
  expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
})

test('uma tabela lida sem nenhuma linha diz Ainda sem linhas', async () => {
  open({
    kind: 'ROWS',
    columns: [{ name: 'nunota', type: 'bigint' }],
    rows: [],
    more: false,
    copiedAt: null,
  })
  const page = await main()
  expect(await page.findByText('Ainda sem linhas.')).toBeTruthy()
})
