import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, listOf, notas, openTreatment } from '../test-hub.tsx'

const server = hubServer()

for (const [language, shown] of [
  [
    'en',
    [
      'Invoices and orders',
      'Sankhya invoices',
      'number',
      'Invoice key',
      'Columns',
      'Table columns',
    ],
  ],
  [
    'pt-BR',
    [
      'Notas e pedidos',
      'Notas fiscais do Sankhya',
      'número',
      'Chave da nota',
      'Colunas',
      'Colunas da tabela',
    ],
  ],
] as const) {
  test(`a tabela tratada e as colunas dela na língua da tela: ${language}`, async () => {
    await i18n.changeLanguage(language)
    openTreatment(server, {
      path: `${LIST}/treated/sankhya__notas`,
      view: { list: listOf({ tables: [notas()] }) },
    })
    const [label, description, type, column, tab, name] = shown
    expect(await screen.findByRole('heading', { name: label })).toBeTruthy()
    const page = within(screen.getByRole('main'))
    expect(page.getByText(description)).toBeTruthy()
    fireEvent.click(page.getByRole('tab', { name: tab }))
    const table = await page.findByRole('table', { name })
    expect(within(table).getAllByText(type).length).toBeGreaterThan(0)
    expect(within(table).getAllByText(column).length).toBeGreaterThan(0)
    await i18n.changeLanguage('pt-BR')
  })
}
