import type { LakeTablesOfConnection } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../test-hub.tsx'
import { choose } from '../test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake, RUNNING_ROUND } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const COPIED = ['TGFCAB', 'TGFITE']
function lake(fields: Partial<LakeTablesOfConnection> = {}) {
  return copiedLake(COPIED, { startDate: '2021-11-24', ...fields })
}

test('ler tudo de novo: o diálogo lista toda tabela copiada, cada uma com o que o lago troca, e Ler de novo pede whole: true', async () => {
  const { section, sent } = await openTables(server, {
    lake: copiedLake(['TGFCAB', 'TGFITE', 'TGFPAR'], { startDate: '2021-11-24' }),
  })
  fireEvent.click(within(section).getByRole('button', { name: 'Ler tudo de novo' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Ler tudo de novo?' })
  expect(within(dialog).getByText('O lake troca o que tem destas tabelas:')).toBeTruthy()
  const rows = within(dialog)
    .getAllByRole('listitem')
    .map((one) => one.textContent)
  expect(rows).toEqual([
    'Notas e pedidosSó o que mudou: o que veio antes da data, ou foi apagado no Sankhya, sai do lake.',
    'Itens das notasJanela por mês: trocam-se só os meses desde o mês da data.',
    'ParceirosVem inteira: o que foi apagado no Sankhya sai do lake.',
  ])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ler de novo' }))
  await waitFor(() => expect(sent.some((one) => one.path.endsWith('/lake-copy/run'))).toBe(true))
  expect(sent.find((one) => one.path.endsWith('/lake-copy/run'))?.body).toEqual({ whole: true })
  expect(await within(section).findAllByText('Rodando…')).toHaveLength(3)
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('ler tudo de novo: sem data toda tabela vem inteira, e Cancelar não chama nada', async () => {
  const { section, sent } = await openTables(server, { lake: copiedLake(COPIED) })
  fireEvent.click(within(section).getByRole('button', { name: 'Ler tudo de novo' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Ler tudo de novo?' })
  for (const row of within(dialog).getAllByRole('listitem')) {
    expect(row.textContent).toContain('Vem inteira')
  }
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)
})

test('ler tudo de novo: vale também sem tabela que a data limite', async () => {
  const { section } = await openTables(server, {
    lake: copiedLake(['TGFPAR', 'TGFNFE'], { startDate: '2021-11-24' }),
  })
  expect(within(section).getByText('Parceiros')).toBeTruthy()
  expect(within(section).getByRole('button', { name: 'Ler tudo de novo' })).toBeTruthy()
})

test('ler tudo de novo: com a resposta already nada muda e as tabelas seguem Rodando…', async () => {
  const held: { view?: View } = {}
  const { view, section, sent } = await openTables(
    server,
    { lake: lake() },
    {
      run: () => {
        if (held.view) held.view.lake = { ...lake(), lastRun: RUNNING_ROUND }
        return HttpResponse.json({ already: true }, { status: 200 })
      },
    },
  )
  held.view = view
  fireEvent.click(within(section).getByRole('button', { name: 'Ler tudo de novo' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ler de novo' }))
  expect(await within(section).findAllByText('Rodando…')).toHaveLength(2)
  expect(sent.filter((one) => one.path.endsWith('/lake-copy/run'))).toHaveLength(1)
  expect(sent.filter((one) => one.method === 'PUT')).toHaveLength(0)
})

test('a leitura inteira: o campo mostra a próxima, e Desligada grava por Salvar', async () => {
  const { section, sent } = await openTables(server, { lake: lake() })
  const view = within(section)
  const field = view.getByRole('combobox', { name: 'Leitura inteira' })
  expect(field.textContent).toContain('Todo domingo de madrugada')
  expect(view.getByText(/^Próxima: domingo, 13\/12, às \d\d:07$/)).toBeTruthy()
  await choose(field, 'Desligada')
  expect(view.queryByText(/^Próxima:/)).toBeNull()
  fireEvent.click(view.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(sent.filter((one) => one.method === 'PUT')).toHaveLength(1))
  expect(sent.filter((one) => one.method === 'PUT')[0]?.body).toEqual({
    from: { fullRead: 'WEEKLY' },
    set: { fullRead: 'OFF' },
  })
  await waitFor(() =>
    expect(view.getByRole('button', { name: 'Salvar' }).hasAttribute('disabled')).toBe(true),
  )
  expect(view.getByRole('combobox', { name: 'Leitura inteira' }).textContent).toContain('Desligada')
})

test('a leitura inteira: com Só manual a linha diz que nada roda sozinho', async () => {
  const { section } = await openTables(server, { lake: lake() })
  const view = within(section)
  expect(view.queryByText('Com Só manual, nada roda sozinho.')).toBeNull()
  await choose(view.getByRole('combobox', { name: 'Intervalo' }), 'Só manual')
  expect(view.getByText('Com Só manual, nada roda sozinho.')).toBeTruthy()
  expect(view.queryByText(/^Próxima:/)).toBeNull()
})
