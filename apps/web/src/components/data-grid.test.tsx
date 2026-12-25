import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { DataGrid } from './data-grid.tsx'

// The grid as a piece: one Tab stop with the arrows inside (WAI-ARIA grid pattern), each cell
// named by its value, and a foot that says a total only when one is known.

const COLUMNS = [
  { name: 'pagamento', type: 'varchar' },
  { name: 'valor', type: 'double' },
]
const ROWS = [
  ['pix', '27.5'],
  [null, '38'],
]

function grid(fields: { total?: number | null; rows?: typeof ROWS } = {}) {
  const onSelect = vi.fn()
  render(
    <DataGrid
      label="Linhas de vendas"
      columns={COLUMNS}
      rows={fields.rows ?? ROWS}
      total={fields.total === undefined ? 128_402 : fields.total}
      freshness="Em dia"
      written="14:05"
      more={<a href="/explorer">Ver mais</a>}
      onSelect={onSelect}
    />,
  )
  return { table: within(screen.getByRole('grid', { name: 'Linhas de vendas' })), onSelect }
}

test('a grade é uma parada de Tab: só a primeira célula entra na ordem do teclado', () => {
  const { table } = grid()
  const stops = table.getAllByRole('gridcell').filter((cell) => cell.tabIndex === 0)
  expect(stops.map((cell) => cell.textContent)).toEqual(['pix'])
  expect(table.queryAllByRole('button')).toEqual([])
})

test('as setas, Home e End andam pela grade e Enter escolhe a célula', () => {
  const { table, onSelect } = grid()
  const first = table.getByRole('gridcell', { name: 'pix' })
  first.focus()

  fireEvent.keyDown(first, { key: 'ArrowRight' })
  const value = table.getByRole('gridcell', { name: '27.5' })
  expect(document.activeElement).toBe(value)
  fireEvent.keyDown(value, { key: 'ArrowDown' })
  const below = table.getByRole('gridcell', { name: '38' })
  expect(document.activeElement).toBe(below)
  fireEvent.keyDown(below, { key: 'Home' })
  const missing = table.getByRole('gridcell', { name: 'nulo' })
  expect(document.activeElement).toBe(missing)
  expect(missing.tabIndex).toBe(0)
  expect(first.tabIndex).toBe(-1)

  fireEvent.keyDown(missing, { key: 'Enter' })
  expect(onSelect).toHaveBeenCalledWith(
    expect.objectContaining({ row: 2, column: 'pagamento', value: null }),
  )
  expect(missing.getAttribute('aria-selected')).toBe('true')
})

test('o cabeçalho mostra o tipo só pelo ícone, e o leitor de tela ainda o ouve', () => {
  const { table } = grid()
  const head = table.getByRole('columnheader', { name: /^pagamento ?varchar$/ })
  expect(head.querySelector('.sr-only')?.textContent).toBe('varchar')
  expect(head.querySelector('svg')).toBeTruthy()
})

test('o pé diz o total com plural, o que mostra, o frescor e a escrita', () => {
  grid({ total: 1, rows: [['pix', '1']] })
  expect(screen.getByText('1 linha · mostrando 1')).toBeTruthy()
  expect(screen.getByText('Em dia · escrita às 14:05')).toBeTruthy()
})

test('sem total conhecido o pé não inventa um', () => {
  grid({ total: null })
  expect(screen.getByText('mostrando 2')).toBeTruthy()
  expect(screen.queryByText(/linhas? ·/)).toBeNull()
})

test('com menos linhas numa nova leitura, a parada de Tab fica dentro da grade', () => {
  const props = {
    label: 'Linhas de vendas',
    columns: COLUMNS,
    total: null,
    freshness: 'Em dia',
    written: null,
    more: null,
    onSelect: vi.fn(),
  }
  const { rerender } = render(<DataGrid {...props} rows={ROWS} />)
  const table = within(screen.getByRole('grid'))
  const first = table.getByRole('gridcell', { name: 'pix' })
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown' })

  rerender(<DataGrid {...props} rows={[ROWS[0] ?? []]} />)

  const stops = table.getAllByRole('gridcell').filter((cell) => cell.tabIndex === 0)
  expect(stops.map((cell) => cell.textContent)).toEqual(['pix'])
})

test('o ícone do tipo vem depois do nome da coluna, como a captura aprovada', () => {
  const { table } = grid()
  const head = table.getAllByRole('columnheader')[1]
  const drawn = [...(head?.querySelector('[title]')?.children ?? [])].map((one) =>
    one.tagName === 'svg' ? 'icon' : one.textContent,
  )
  expect(drawn.slice(0, 2)).toEqual(['pagamento', 'icon'])
})

test('um número perde os zeros da escala, sem arredondar, e um texto fica como veio', () => {
  const { table, onSelect } = grid({
    rows: [
      ['12.50', '3696.950000000'],
      ['001.000', '100.000'],
      [null, '0.100000001'],
    ],
  })
  const shown = table.getAllByRole('gridcell').map((cell) => cell.textContent)
  expect(shown).toEqual(['12.50', '3696.95', '001.000', '100', 'nulo', '0.100000001'])

  fireEvent.click(table.getByRole('gridcell', { name: '3696.95' }))
  expect(onSelect).toHaveBeenCalledWith(
    expect.objectContaining({ value: '3696.95', record: ['12.50', '3696.95'] }),
  )
})
