import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { read } from '../test-hub.tsx'
import { ReadDetail } from './read-detail.tsx'

const names = { connection: () => undefined }
const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function clipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
}

afterEach(() => {
  if (original) Object.defineProperty(navigator, 'clipboard', original)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

const SQL = 'select count(*) from sync.sankhya__vendas'

test('copiar a consulta leva o texto à área de transferência e diz que copiou', async () => {
  const copied: string[] = []
  clipboard((text) => Promise.resolve(void copied.push(text)))
  render(<ReadDetail read={read({ verb: 'QUERY', query: SQL, tables: [] })} names={names} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copiar a consulta' }))
  expect(await screen.findByRole('button', { name: 'Consulta copiada' })).toBeTruthy()
  expect(copied).toEqual([SQL])
  expect(screen.queryByText('Não deu para copiar.')).toBeNull()
})

test('o navegador recusa a cópia: a pessoa lê que não deu, e o botão segue', async () => {
  clipboard(() => Promise.reject(new DOMException('denied', 'NotAllowedError')))
  render(<ReadDetail read={read({ verb: 'QUERY', query: SQL, tables: [] })} names={names} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copiar a consulta' }))
  expect(await screen.findByText('Não deu para copiar.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Consulta copiada' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Copiar a consulta' })).toBeTruthy()
})
