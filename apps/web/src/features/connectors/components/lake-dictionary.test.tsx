import { fireEvent, screen } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()
function lake() {
  return copiedLake(['TGFCAB', 'TGFITE'], { startDate: '2021-11-24' })
}

test('a seção: a lista diz de quando é; Atualizar lista responde na hora e mostra que está lendo', async () => {
  const read = lake()
  let asked = 0
  const { view } = await openTables(server, { lake: read })
  server.use(
    http.post('*/lake-tables/refresh', () => {
      asked += 1
      const readAt = read.dictionary?.readAt ?? null
      view.lake = { ...read, dictionary: { readAt, reading: true } }
      return HttpResponse.json({}, { status: 202 })
    }),
  )
  expect(screen.getByText('Lista de tabelas lida em 07/11 às 09:30.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))
  expect(await screen.findByText('Lendo a lista de tabelas do Sankhya…')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Atualizar lista' })).toHaveProperty('disabled', true)
  expect(asked).toBe(1)
})
