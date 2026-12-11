import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { giveChartsASize } from '../../../components/ui/test-chart-size.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openExplorer, rows } from '../test-hub.tsx'

// Tabela | Gráfico on a query's result: bars for one text and one number column.
const server = hubServer()

async function run() {
  await screen.findByRole('heading', { name: 'Explorer', level: 1 })
  fireEvent.change(await screen.findByRole('textbox', { name: 'Consulta' }), {
    target: { value: 'select 1' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }))
  await screen.findByRole('table', { name: 'Consulta' })
}

function choose(name: 'Tabela' | 'Gráfico') {
  fireEvent.click(screen.getByRole('button', { name }))
}

function bars(): number {
  return document.querySelectorAll('.recharts-bar-rectangle path').length
}

function pressed(name: string): string | null {
  return screen.getByRole('button', { name }).getAttribute('aria-pressed')
}

test('Gráfico desenha uma barra por linha com valor, e Tabela volta às linhas', async () => {
  giveChartsASize()
  openExplorer(server, {
    read: () =>
      rows({
        rows: [
          ['Ana', '10.5'],
          ['Bia', null],
          ['Caio', '3'],
        ],
      }),
  })
  await run()
  expect(pressed('Tabela')).toBe('true')
  choose('Gráfico')
  expect(screen.getByRole('figure', { name: 'Gráfico' })).toBeTruthy()
  expect(screen.queryByRole('table', { name: 'Consulta' })).toBeNull()
  expect(bars()).toBe(2)
  expect(screen.getByText('Bia')).toBeTruthy()
  choose('Gráfico')
  expect(pressed('Gráfico')).toBe('true')
  choose('Tabela')
  expect(screen.getByRole('table', { name: 'Consulta' })).toBeTruthy()
  expect(screen.queryByRole('figure')).toBeNull()
})

test('um resultado que não cabe em barras diz o que o gráfico precisa', async () => {
  openExplorer(server, {
    read: () =>
      rows({
        columns: [
          { name: 'a', type: 'bigint' },
          { name: 'b', type: 'double' },
        ],
        rows: [['1', '2']],
      }),
  })
  await run()
  choose('Gráfico')
  expect(screen.getByText('O gráfico precisa de uma coluna de texto e uma de número.')).toBeTruthy()
  expect(bars()).toBe(0)
})
