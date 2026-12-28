import type { LakeTablesOfConnection } from '@conexus/contracts'
import { fireEvent, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../lib/test-hub.tsx'
import { openTables } from '../test-lake.tsx'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const COPIED = ['TGFCAB', 'TGFITE']
function lake(fields: Partial<LakeTablesOfConnection> = {}) {
  return copiedLake(COPIED, { startDate: '2021-11-24', ...fields })
}

test('a data inicial: mostra a data da cópia e, salva uma mais nova, diz que vale da próxima rodada', async () => {
  const { section, sent } = await openTables(server, { lake: lake() })
  const since = within(section).getByLabelText<HTMLInputElement>('Desde')
  expect(since.value).toBe('2021-11-24')
  fireEvent.change(since, { target: { value: '2022-01-01' } })
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  expect(
    await within(section).findByText(
      'A data nova vale a partir da próxima execução. Na próxima leitura inteira, as linhas de antes dela saem do lake; nas tabelas lidas por mês, elas ficam.',
    ),
  ).toBeTruthy()
  expect(sent.find((one) => one.method === 'PUT')?.body).toEqual({
    from: { startDate: '2021-11-24' },
    set: { startDate: '2022-01-01' },
  })
  expect(within(section).getAllByText('· desde 01/01/2022')).toHaveLength(2)
})

test('a data inicial: uma mais antiga, ou vazia, diz que as próximas rodadas seguem de onde pararam e como trazer as linhas', async () => {
  const { section, sent } = await openTables(server, { lake: lake() })
  const since = within(section).getByLabelText('Desde')
  fireEvent.change(since, { target: { value: '2020-01-01' } })
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  expect(
    await within(section).findByText(
      'As próximas execuções continuam de onde pararam. As linhas desde 01/01/2020 entram na próxima leitura inteira. Para trazer agora, clique Ler tudo de novo.',
    ),
  ).toBeTruthy()
  fireEvent.change(since, { target: { value: '' } })
  fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
  expect(
    await within(section).findByText(
      'As próximas execuções continuam de onde pararam. As linhas desde o começo entram na próxima leitura inteira. Para trazer agora, clique Ler tudo de novo.',
    ),
  ).toBeTruthy()
  expect(sent.filter((one) => one.method === 'PUT').map((one) => one.body)).toEqual([
    { from: { startDate: '2021-11-24' }, set: { startDate: '2020-01-01' } },
    { from: { startDate: '2020-01-01' }, set: { startDate: null } },
  ])
})

test.each([
  { without: 'a leitura inteira desligada', fields: { fullRead: 'OFF', nextFull: null } },
  { without: 'Só manual', fields: { interval: 'MANUAL', nextFull: null } },
] as const)(
  'a data inicial com $without: os dois textos apontam só o botão',
  async ({ fields }) => {
    const { section } = await openTables(server, { lake: lake(fields) })
    const since = within(section).getByLabelText('Desde')
    async function saved(day: string, text: string) {
      fireEvent.change(since, { target: { value: day } })
      fireEvent.click(within(section).getByRole('button', { name: 'Salvar' }))
      expect(await within(section).findByText(text)).toBeTruthy()
    }
    await saved(
      '2022-01-01',
      'A data nova vale a partir da próxima execução. As linhas de antes dela continuam no lake até você clicar Ler tudo de novo; nas tabelas lidas por mês, elas ficam.',
    )
    await saved(
      '2020-01-01',
      'As próximas execuções continuam de onde pararam. Para trazer as linhas desde 01/01/2020, clique Ler tudo de novo.',
    )
  },
)

test('a data inicial: depois de hoje recusa e desliga Salvar; sem data o campo diz Todo o histórico', async () => {
  const { section, sent } = await openTables(server, { lake: copiedLake(COPIED) })
  const since = within(section).getByLabelText<HTMLInputElement>('Desde')
  expect(since.value).toBe('')
  fireEvent.change(since, { target: { value: '2999-01-01' } })
  expect(await within(section).findByText('A data não pode ser depois de hoje.')).toBeTruthy()
  expect(within(section).getByRole('button', { name: 'Salvar' }).hasAttribute('disabled')).toBe(
    true,
  )
  expect(sent.filter((one) => one.method === 'PUT')).toHaveLength(0)
})

test('a data inicial: quem não gerencia cópias vê a data sem o campo e o botão de ler de novo desligado', async () => {
  const { section } = await openTables(server, { role: 'member', mayManage: false, lake: lake() })
  expect(within(section).getAllByText(/Desde 24\/11\/2021/).length).toBeGreaterThan(0)
  expect(within(section).queryByLabelText('Desde')).toBeNull()
  expect(
    within(section).getByRole('button', { name: 'Ler tudo de novo' }).hasAttribute('disabled'),
  ).toBe(true)
})
