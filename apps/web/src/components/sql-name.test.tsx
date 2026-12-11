import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { SqlName } from './sql-name.tsx'

// The SQL name of a table with its copy button (#2146).
afterEach(() => vi.unstubAllGlobals())

function clipboard(write: (text: string) => Promise<void>) {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } })
}

test('copiar o nome do SQL', async () => {
  const written: string[] = []
  clipboard(async (text) => {
    written.push(text)
  })
  render(<SqlName name="silver.vendas__norte__metas" />)
  fireEvent.click(screen.getByRole('button', { name: 'Copiar silver.vendas__norte__metas' }))
  expect(await screen.findByText('Copiado')).toBeTruthy()
  expect(written).toEqual(['silver.vendas__norte__metas'])
})

test('o navegador que recusa a cópia diz a frase do bloco de código', async () => {
  clipboard(() => Promise.reject(new Error('refused')))
  render(<SqlName name="gold.vendas__metas" />)
  fireEvent.click(screen.getByRole('button', { name: 'Copiar gold.vendas__metas' }))
  expect(await screen.findByText('Não deu para copiar.')).toBeTruthy()
})
