import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { i18n } from '../../../platform/i18n.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, SANKHYA_FOLDER } from '../test-hub.tsx'

// The founder's amendment on #1943: the sentence names the table the round stopped on by its label.
const server = hubServer()

const LABEL = 'Parceiros (clientes e fornecedores)'
const PARTNERS = lakeTable({
  id: '66666666-6666-4666-8666-666666666666',
  name: 'sankhya__parceiros',
  label: { 'pt-BR': LABEL, en: LABEL },
  source: 'TGFPAR',
})
const STOPPED = lakeRun({
  outcome: 'ERROR',
  code: 'COPY_COLUMN_TYPE_CHANGED',
  failedTable: 'sankhya__parceiros',
  system: null,
  changedColumn: {
    name: 'CODPARC',
    from: { type: 'bigint', decimal: null },
    to: { type: 'text', decimal: null },
  },
})
const NOTES = lakeTable({ lastRun: STOPPED })
const HELD = { tables: [NOTES, lakeTable({ ...PARTNERS, lastRun: STOPPED })] }
const CLICK = `clique Ler de novo em ${LABEL}.`

test('Dados: a tabela que a rodada não alcançou nomeia a tabela onde parou pelo rótulo', async () => {
  openData(server, HELD, SANKHYA_FOLDER)
  const main = within(await screen.findByRole('main'))
  const row = (await main.findByRole('link', { name: 'Notas e pedidos' })).closest('tr')
  expect(row?.textContent).toContain(CLICK)
  expect(row?.textContent).not.toContain('em sankhya__parceiros')
})

test('a página da outra tabela nomeia pelo rótulo na Visão geral e na aba Rodadas', async () => {
  openData(server, { ...HELD, runs: { [NOTES.id]: [STOPPED] } }, `${LIST}/bronze/${NOTES.name}`)
  const main = within(await screen.findByRole('main'))
  await main.findAllByText('Com erro')
  expect(main.getByRole('tabpanel').textContent).toContain(CLICK)
  fireEvent.click(main.getByRole('tab', { name: 'Rodadas' }))
  await main.findByRole('table', { name: i18n.t('copies:runs.label') })
  const panel = main.getByRole('tabpanel').textContent
  expect(panel).toContain(CLICK)
  expect(panel).not.toContain('em sankhya__parceiros')
})
