import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake, readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const LEAD =
  'Escolha as tabelas do Sankhya, quando copiar e desde que data. As linhas ficam no lake da empresa.'
const STAY = 'As linhas ficam no lake da empresa.'
const ONLY = 'Só quem gerencia as cópias muda o que se copia.'
const ROLES = [
  { role: 'owner', mayManage: true, may: true },
  { role: 'admin', mayManage: true, may: true },
  { role: 'member', mayManage: false, may: false },
] as const

test.each(ROLES)(
  'sem cópia: $role vê Escolher o que copiar, ligado só se gerencia cópias, e a frase de quem muda e a do que escolher',
  async ({ role, mayManage, may }) => {
    const { section, sent } = await openTables(server, { role, mayManage, lake: readyLake() })
    const choose = within(section).getByRole('button', { name: 'Escolher o que copiar' })
    expect(choose.hasAttribute('disabled')).toBe(!may)
    expect(within(section).queryByText(ONLY) !== null).toBe(!may)
    expect(within(section).queryByText(LEAD) !== null).toBe(may)
    expect(within(section).queryByText(STAY) !== null).toBe(!may)
    fireEvent.click(choose)
    expect(screen.queryByRole('dialog') !== null).toBe(may)
    expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)
  },
)

test.each(ROLES)(
  'com cópia: $role vê Ler tudo de novo, ligado só se gerencia cópias',
  async ({ role, mayManage, may }) => {
    const { section } = await openTables(server, {
      role,
      mayManage,
      lake: copiedLake(['TGFCAB', 'TGFITE'], { startDate: '2021-11-24' }),
    })
    const again = within(section).getByRole('button', { name: 'Ler tudo de novo' })
    expect(again.hasAttribute('disabled')).toBe(!may)
    fireEvent.click(again)
    expect(screen.queryByRole('alertdialog') !== null).toBe(may)
  },
)

test('a leitura inteira: quem não gerencia cópias lê a escolha e a próxima, sem campo para mudar', async () => {
  const { section } = await openTables(server, {
    role: 'member',
    mayManage: false,
    lake: copiedLake(['TGFCAB']),
  })
  const view = within(section)
  expect(view.queryByRole('combobox', { name: 'Leitura inteira' })).toBeNull()
  expect(view.getByText(/Leitura inteira: Todo domingo de madrugada/)).toBeTruthy()
  expect(view.getByText(/^Próxima: domingo, 13\/12, às \d\d:07$/)).toBeTruthy()
})
