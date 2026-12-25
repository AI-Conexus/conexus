import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  refused,
  venda,
  version,
} from '../test-hub.tsx'

// Defect: the SQL a person typed in "Propor mudança" is thrown away, with no word, when someone else
// moves the table meanwhile (card #2426).
const server = hubServer()
const NOW = 'faturamento__venda'

test('a tabela movida com SQL digitado: o diálogo fica, diz que mudou, e o botão mostra a atual', async () => {
  let moved = false
  openTreatment(server, {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda()] }),
      models: { [MODEL_ID]: modelOf({ versions: [version()] }) },
    },
    answers: {
      list: () =>
        moved ? HttpResponse.json(listOf({ tables: [venda({ name: NOW })] })) : undefined,
      model: () =>
        moved ? HttpResponse.json(modelOf({ name: NOW, versions: [version()] })) : undefined,
      moved: () => (moved ? HttpResponse.json({ name: NOW }) : undefined),
      // Someone moved it just before the person's "Salvar".
      version: () => {
        moved = true
        return refused('WRITE_STALE')
      },
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Propor mudança' }))
  const form = within(await screen.findByRole('dialog', { name: 'Propor mudança' }))
  fireEvent.change(form.getByLabelText('SQL'), { target: { value: 'select 1' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

  // The page behind already shows the table under its new name, and the save is no longer offered.
  await waitFor(() => expect(form.queryByRole('button', { name: 'Salvar' })).toBeNull())
  expect((await form.findByRole('alert')).textContent).toBe(
    'Isto mudou depois que você abriu. Sua alteração não foi salva.',
  )
  expect(form.getByLabelText('SQL')).toHaveProperty('value', 'select 1')
  fireEvent.click(form.getByRole('button', { name: 'Ver como está agora' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
