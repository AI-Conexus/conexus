// The screen fixes of the treated table and of the treatment page: failure colour, never-bound model, one font, the way back.
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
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
  version,
} from '../test-hub.tsx'

const server = hubServer()
const NOTAS = `${LIST}/silver/sankhya__notas`
const VENDA = `${LIST}/gold/venda`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

const FAILING = {
  path: VENDA,
  view: {
    list: listOf({ tables: [venda({ active: bound(), lastRun: failed('COLUMN_NOT_FOUND') })] }),
    models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
  },
}

test('em Ouro, a frase de falha do modelo ligado sai em vermelho, como em Prata', async () => {
  openTreatment(server, FAILING)
  const failure = await (await main()).findByRole('alert')
  expect(failure.className).toContain('text-danger-text')
})

test('em Ouro, a rodada que deu certo não sai em vermelho', async () => {
  openTreatment(server, {
    ...FAILING,
    view: {
      ...FAILING.view,
      list: listOf({ tables: [venda({ active: bound(), lastRun: built(), rows: 128_402 })] }),
    },
  })
  const line = await (await main()).findByText(/128\.402 linhas · mostrando/)
  expect(line.className).not.toContain('text-danger-text')
})

test('um modelo proposto que nunca foi ligado não diz que espera a próxima cópia', async () => {
  const waiting = version({ number: 1 })
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({ tables: [venda({ proposal: waiting })] }),
      models: { [MODEL_ID]: modelOf({ versions: [waiting] }) },
    },
  })
  const page = await main()
  expect(await page.findByText(/Proposta à espera: versão 1/)).toBeTruthy()
  expect(page.getAllByText(/Ainda não tratada/).length).toBeGreaterThan(0)
})

test('um modelo ligado que ainda não rodou diz que ainda não foi tratado', async () => {
  openTreatment(server, {
    ...FAILING,
    view: { ...FAILING.view, list: listOf({ tables: [venda({ active: bound() })] }) },
  })
  const page = await main()
  expect((await page.findAllByText(/Ainda não tratada/)).length).toBeGreaterThan(0)
})

test('quem não lê a tabela tem o caminho de volta a Dados', async () => {
  openTreatment(server, { role: 'member', path: NOTAS })
  const page = await main()
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(page.getByRole('link', { name: 'Dados' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data`,
  )
  expect(page.getByRole('link', { name: 'Prata' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data/catalog?layer=silver`,
  )
})

test('quem não lê o Ouro tem o caminho de volta a Dados', async () => {
  openTreatment(server, { role: 'member', path: VENDA })
  const page = await main()
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(page.getByRole('link', { name: 'Dados' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data`,
  )
  expect(page.getByRole('link', { name: 'Ouro' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data/catalog?layer=gold`,
  )
})

test('a leitura de uma tabela tratada em De onde vem sai na mesma fonte das outras', async () => {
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
  const copied = await page.findByRole('link', { name: 'Bronze › sankhya__notas' })
  expect(treated.closest('.font-mono')).not.toBeNull()
  expect(copied.closest('.font-mono')).not.toBeNull()
})

test('na tela estreita, o tipo e a descrição da coluna vão sob o nome, separados por ·', async () => {
  openTreatment(server, { path: NOTAS, view: { list: listOf({ tables: [notas()] }) } })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: /Colunas/ }))
  expect(await page.findByText('número · Chave da nota')).toBeTruthy()
})
