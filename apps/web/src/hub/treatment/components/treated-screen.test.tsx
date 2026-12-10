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
const NOTAS = `${LIST}/treated/sankhya__notas`
const VENDA = `${LIST}/business/${MODEL_ID}`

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

test('em Negócio, a frase de falha do modelo ligado sai em vermelho, como em Tratado', async () => {
  openTreatment(server, FAILING)
  const failure = await (await main()).findByText(/^A última rodada falhou/)
  expect(failure.className).toContain('text-danger-text')
})

test('em Negócio, a rodada que deu certo não sai em vermelho', async () => {
  openTreatment(server, {
    ...FAILING,
    view: {
      ...FAILING.view,
      list: listOf({ tables: [venda({ active: bound(), lastRun: built() })] }),
    },
  })
  const line = await (await main()).findByText('128.402 linhas · tratada às 14:05')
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
  expect(await page.findByText('Nenhuma versão ligada')).toBeTruthy()
  expect(page.queryByText('Esperando a próxima cópia')).toBeNull()
  expect(page.queryByText('Última rodada')).toBeNull()
})

test('um modelo ligado que ainda não rodou diz que espera a próxima cópia', async () => {
  openTreatment(server, {
    ...FAILING,
    view: { ...FAILING.view, list: listOf({ tables: [venda({ active: bound() })] }) },
  })
  const page = await main()
  expect(await page.findByText('Esperando a próxima cópia')).toBeTruthy()
  expect(page.getByText('Última rodada')).toBeTruthy()
})

test('a Visão geral diz Ligada uma vez só: no rótulo, e o valor traz a versão e quem ligou', async () => {
  openTreatment(server, FAILING)
  const page = await main()
  expect(await page.findByText('v1 · ligada por Ana Lima em 25/11')).toBeTruthy()
  expect(page.getByText('Ligada')).toBeTruthy()
  expect(page.queryByText(/^Ligada:/)).toBeNull()
})

test('quem não lê tratamento tem o caminho de volta a Dados, na tabela e no modelo', async () => {
  openTreatment(server, { role: 'member', path: NOTAS })
  const page = await main()
  expect(await page.findByText(/^Seu papel ainda não lê nenhuma tabela/)).toBeTruthy()
  expect(page.getByRole('link', { name: 'Dados' }).getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/data`,
  )
  expect(page.getByRole('link', { name: 'Tratado' }).getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/data?layer=treated`,
  )
})

test('quem não lê tratamento tem o caminho de volta a Dados na página do modelo', async () => {
  openTreatment(server, { role: 'member', path: VENDA })
  const page = await main()
  expect(await page.findByText(/^Seu papel ainda não lê nenhuma tabela/)).toBeTruthy()
  expect(page.getByRole('link', { name: 'Dados' }).getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/data`,
  )
  expect(page.getByRole('link', { name: 'Negócio' }).getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/data?layer=business`,
  )
})

test('a leitura de uma tabela tratada em De onde vem sai na mesma fonte das outras', async () => {
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({ tables: [notas(), venda({ active: bound() })] }),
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
  fireEvent.click(await page.findByRole('tab', { name: 'De onde vem' }))
  const treated = await page.findByRole('link', { name: 'Tratado › Notas e pedidos' })
  const copied = await page.findByRole('link', { name: 'Copiado › sankhya__notas' })
  expect(treated.closest('.font-mono')).not.toBeNull()
  expect(copied.closest('.font-mono')).not.toBeNull()
})

test('na tela estreita, o tipo e a descrição da coluna vão sob o nome, separados por ·', async () => {
  openTreatment(server, { path: NOTAS, view: { list: listOf({ tables: [notas()] }) } })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'Colunas' }))
  expect(await page.findByText('número · Chave da nota')).toBeTruthy()
})
