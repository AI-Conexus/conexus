import { FAILURES } from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer } from '../../../lib/test-hub.tsx'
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
  SANKHYA_FOLDER,
  venda,
} from '../test-hub.tsx'

// Prata and the pages of a treated table and of a treatment: the last run, De onde vem, Quem lê, Versões.
const server = hubServer()
const NOTAS = `${LIST}/silver/sankhya__notas`
const VENDA = `${LIST}/gold/venda`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

/** Prata's folder of the Sankhya, holding `table`. */
function openInFolder(table: ReturnType<typeof notas>) {
  openTreatment(server, { path: SANKHYA_FOLDER, view: { list: listOf({ tables: [table] }) } })
}

test('a tabela tratada mostra as linhas e a hora da última rodada boa', async () => {
  openInFolder(notas({ lastRun: built() }))
  const page = await main()
  expect(await page.findByText('128.402 linhas · tratada às 14:05')).toBeTruthy()
  expect(page.queryByText('Esperando a próxima cópia')).toBeNull()
  expect(page.getByText('Notas fiscais do Sankhya')).toBeTruthy()
})

test('antes da primeira rodada a tabela diz Esperando a próxima cópia', async () => {
  openInFolder(notas())
  expect(await (await main()).findByText('Esperando a próxima cópia')).toBeTruthy()
})

test('a rodada que falhou diz o motivo pelo código e a linha do SQL, e a tabela fica sem linhas', async () => {
  openInFolder(notas({ lastRun: failed('COLUMN_NOT_FOUND', 3) }))
  const page = await main()
  expect(
    await page.findByText('A última execução falhou: coluna que não existe, na linha 3'),
  ).toBeTruthy()
  expect(page.queryByText(/linhas · tratada/)).toBeNull()
})

test('um código que a tela não conhece diz que o Athena recusou o SQL, com o código e a linha', async () => {
  openInFolder(notas({ lastRun: failed('TABLE_NOT_FOUND', 7) }))
  expect(
    await (await main()).findByText(
      'A última execução falhou: o Athena recusou o SQL (TABLE_NOT_FOUND), na linha 7',
    ),
  ).toBeTruthy()
})

test('sem linha no resultado, o motivo não leva a linha', async () => {
  openInFolder(notas({ lastRun: failed('TREAT_ENGINE_FAILED', null) }))
  expect(
    await (await main()).findByText('A última execução falhou: o motor de tratamento falhou'),
  ).toBeTruthy()
})

test('uma rodada que não terminou mostra o motivo dela em Tratamentos', async () => {
  openTreatment(server, {
    path: `${LIST}/treatments`,
    view: {
      list: listOf({
        lastRun: { state: 'FAILED', failure: 'TREAT_START_FAILED', at: '2026-11-26T17:05:00.000Z' },
        tables: [notas({ lastRun: built() })],
      }),
    },
  })
  const alert = await (await main()).findByRole('alert')
  expect(alert.textContent).toBe('A última execução não terminou: a execução não conseguiu começar')
})

test('a Linhagem lista a tabela copiada, com o link para ela', async () => {
  openTreatment(server, {
    path: NOTAS,
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Linhagem' }))
  const link = await page.findByRole('link', { name: 'Bronze › sankhya__notas' })
  expect(link.getAttribute('href')).toBe(`/${COMPANY.nickname}/data/bronze/sankhya__notas`)
})

test('a Linhagem, em Lida por, lista os modelos que leem a tabela, com o link para cada um', async () => {
  openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        tables: [notas({ readBy: [{ layer: 'gold', table: 'venda' }] }), venda()],
      }),
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Linhagem' }))
  const link = await page.findByRole('link', { name: 'Ouro › venda' })
  expect(link.getAttribute('href')).toBe(`/${COMPANY.nickname}/data/gold/venda`)
})

test('a Linhagem de um tratamento mostra Prata › com o rótulo da tabela, e Bronze › com o nome', async () => {
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({
        tables: [
          notas(),
          venda({
            active: bound({
              inputs: [
                { layer: 'silver', table: 'sankhya__notas' },
                { layer: 'bronze', table: 'sankhya__notas' },
                { layer: 'gold', table: 'venda' },
              ],
            }),
          }),
        ],
      }),
      models: {
        [MODEL_ID]: modelOf({
          versions: [
            bound({
              inputs: [
                { layer: 'silver', table: 'sankhya__notas' },
                { layer: 'bronze', table: 'sankhya__notas' },
                { layer: 'gold', table: 'venda' },
              ],
            }),
          ],
        }),
      },
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Linhagem' }))
  const treated = await page.findByRole('link', { name: 'Prata › Notas e pedidos' })
  expect(treated.getAttribute('href')).toBe(`/${COMPANY.nickname}/data/silver/sankhya__notas`)
  expect(await page.findByRole('link', { name: 'Bronze › sankhya__notas' })).toBeTruthy()
  expect(await page.findByRole('link', { name: 'Ouro › venda' })).toBeTruthy()
})

test('a aba Colunas traz o nome, o tipo e a descrição da coluna copiada, e o tipo que falta fica vazio', async () => {
  openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        tables: [
          notas({
            columns: [
              { name: 'nunota', type: { 'pt-BR': 'número', en: 'number' }, description: null },
              { name: 'dtalter', type: null, description: null },
            ],
          }),
        ],
      }),
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: /Colunas/ }))
  const table = await page.findByRole('table', { name: 'Colunas da tabela' })
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent),
  ).toEqual(['Coluna', 'Tipo', 'Descrição'])
  const types = within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[1]?.textContent)
  expect(types).toEqual(['número', ''])
})

test('a aba Colunas traz o nome e a descrição da coluna copiada', async () => {
  openTreatment(server, { path: NOTAS, view: { list: listOf({ tables: [notas()] }) } })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: /Colunas/ }))
  const table = await page.findByRole('table', { name: 'Colunas da tabela' })
  expect(within(table).getAllByText('nunota').length).toBeGreaterThan(0)
  expect(within(table).getAllByText('Chave da nota').length).toBeGreaterThan(0)
})

test('a tabela cuja cópia saiu diz que não existe mais e dá o caminho para Dados', async () => {
  openTreatment(server, { path: NOTAS })
  const page = await main()
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(page.getByRole('link', { name: 'Prata' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data/catalog?layer=silver`,
  )
})

test('quem não lê a tabela vê que ela não existe mais', async () => {
  openTreatment(server, { role: 'member', path: NOTAS })
  expect(await (await main()).findByText('Esta tabela não existe mais')).toBeTruthy()
})

test('quem não lê o Ouro vê que ele não existe mais, também num endereço que não existe', async () => {
  openTreatment(server, { role: 'member', path: VENDA })
  expect(await (await main()).findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: FAILURES.NOT_FOUND.phrase })).toBeNull()
})

test('na lista de Ouro, o modelo ligado cuja última rodada falhou diz o motivo', async () => {
  openTreatment(server, {
    path: `${LIST}/catalog?layer=gold`,
    view: {
      list: listOf({ tables: [venda({ active: bound(), lastRun: failed('COLUMN_NOT_FOUND') })] }),
    },
  })
  const page = await main()
  expect(
    await page.findByText(/A última execução falhou: coluna que não existe, na linha 3$/),
  ).toBeTruthy()
})
