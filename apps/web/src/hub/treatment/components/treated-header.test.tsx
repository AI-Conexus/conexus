import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  built,
  failed,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
} from '../test-hub.tsx'
import { endOf, match, versionView } from '../test-tests.ts'

// The header of a table's page: held, swapped with warnings, or the swap that failed.
const server = hubServer()
const NOTAS = `${LIST}/treated/sankhya__notas`
const VENDA = `${LIST}/business/${MODEL_ID}`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('o cabeçalho do tratamento travado diz Travada e a Conferência que não bateu', async () => {
  const lastRun = { status: 'HELD', tests: [], at: '2026-11-26T18:00:00.000Z' }
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({
        tables: [
          venda({
            active: bound(),
            lastRun,
            tests: [versionView(match({ kind: 'COUNT' }), endOf('FAIL', 1))],
            lastBuiltAt: '2026-11-26T17:05:00.000Z',
          }),
        ],
      }),
      models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
    },
  })

  expect(
    await (await main()).findByText(
      'Travada: segue a versão das 14:05 · Conferência: Falhou: o número não bateu',
    ),
  ).toBeTruthy()
})

test.each([
  [{ ...built(), tests: [endOf('FAIL', 3)] }, 'Trocou, com 1 aviso'],
  [failed('TREAT_SWAP_FAILED', null), 'A troca da tabela falhou; a versão anterior segue no ar.'],
])('o cabeçalho da tabela tratada diz o que houve: %#', async (lastRun, said) => {
  openTreatment(server, { path: NOTAS, view: { list: listOf({ tables: [notas({ lastRun })] }) } })

  const page = await main()
  expect(await page.findByText(said)).toBeTruthy()
  expect(page.queryByText(/TREAT_SWAP_FAILED/)).toBeNull()
})
