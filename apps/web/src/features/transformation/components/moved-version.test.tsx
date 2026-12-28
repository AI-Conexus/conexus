import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../lib/test-hub.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  venda,
  version,
} from '../test-hub.tsx'

// A version a move wrote says that only a table's name changed (#2145).
const server = hubServer()
const VENDA = `${LIST}/treatments/venda`
const renamed = {
  from: { layer: 'silver', table: 'sankhya__notas' },
  to: { layer: 'silver', table: 'vendas__notas' },
}
const MOVE = 'Só o nome da tabela trocado, ao mover: silver.sankhya__notas → silver.vendas__notas'
const AT = '2026-12-11T17:05:00.000Z'

const proposal = version({ number: 3, hash: 'c'.repeat(64), proposedBy: 'Bruno', renamed })

function open() {
  const versions = [
    proposal,
    // The one the move approved itself: proposed and approved at the same instant.
    bound({
      number: 2,
      proposedBy: 'Ana',
      approvedBy: 'Ana',
      proposedAt: AT,
      approvedAt: AT,
      renamed,
    }),
    // A proposal the move wrote again, approved by someone later.
    bound({
      number: 1,
      proposedBy: 'Bruno',
      approvedBy: 'Carla',
      proposedAt: AT,
      approvedAt: '2026-12-11T18:00:00.000Z',
      renamed,
    }),
  ]
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({ tables: [venda({ active: versions[1], proposal })] }),
      models: { [MODEL_ID]: modelOf({ versions, active: versions[1], proposal }) },
    },
  })
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('a versão do mover diz que só o nome trocou', async () => {
  open()
  const page = await main()
  const versions = within(await page.findByRole('region', { name: 'Versões' }))
  const lines = versions.getAllByRole('listitem').map((item) => item.textContent)
  function line(number: number) {
    return lines.find((text) => text?.startsWith(`v${number}`)) ?? ''
  }
  expect(line(2)).toContain(`${MOVE} · por Ana em 11/12 14:05`)
  // The move's own approval is said once, by its line.
  expect(line(2)).not.toContain('Aprovada por')
  expect(line(3)).toContain(`${MOVE} · na proposta de Bruno`)
  expect(line(1)).toMatch(/Bruno · \d{2}\/\d{2} \d{2}:\d{2}$/)
  expect(line(1)).not.toContain('Só o nome')
  // Only the version in use says who approved it.
  expect(line(1)).not.toContain('Aprovada por')
})

test('a proposta regravada diz que o Conexus trocou o nome', async () => {
  open()
  const page = await main()
  fireEvent.click(await page.findByRole('link', { name: /Espera aprovação/ }))
  fireEvent.click(await page.findByRole('button', { name: /^Aprovar a v\d+$/ }))
  expect((await screen.findByRole('alertdialog')).textContent).toContain(
    'O Conexus trocou o nome de uma tabela nesta proposta, ao mover: silver.sankhya__notas → silver.vendas__notas.',
  )
})
