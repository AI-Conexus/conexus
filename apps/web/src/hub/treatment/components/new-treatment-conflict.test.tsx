import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  refused,
  venda,
  version,
} from '../test-hub.tsx'

// Defect: a change proposed while someone else proposed one is written over theirs, or the person
// loses what they typed (card #2379).
const server = hubServer()
const SQL = 'select nunota\nfrom bronze.sankhya__notas'
const MINE = `${SQL}\nwhere nunota > 0`
const THEIRS = `${SQL}\nwhere status <> 'C'`
const DESCRIPTION = 'O que conta como venda'

async function openChange() {
  fireEvent.click(await screen.findByRole('button', { name: 'Propor mudança' }))
  return within(await screen.findByRole('dialog', { name: 'Propor mudança' }))
}

test.each([
  {
    said: 'a descrição',
    bia: { sql: SQL, description: 'Venda faturada' },
    kept: { sql: MINE, description: 'Venda faturada' },
  },
  {
    said: 'o SQL',
    bia: { sql: THEIRS, description: DESCRIPTION },
    kept: { sql: THEIRS, description: DESCRIPTION },
  },
])(
  'Bia propõe antes, mudando $said: o aviso aparece e o digitado fica; Ver como está agora traz só o que ela mudou, e salvar vai sobre a versão dela',
  async ({ bia, kept }) => {
    const held = openTreatment(server, {
      path: `${LIST}/treatments/venda`,
      view: {
        list: listOf({ tables: [venda({ active: bound() })] }),
        models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
      },
      answers: {
        version: () => {
          if (held.sent.length > 1) return undefined
          const theirs = version({ number: 2, sql: bia.sql })
          held.view.models[MODEL_ID] = modelOf({
            versions: [theirs, bound()],
            description: bia.description,
          })
          return refused('WRITE_STALE')
        },
      },
    })
    const form = await openChange()
    const sql = form.getByRole('textbox', { name: 'SQL' })
    fireEvent.change(sql, { target: { value: MINE } })

    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

    expect((await form.findByRole('alert')).textContent).toBe(
      'Isto mudou depois que você abriu. Sua alteração não foi salva.',
    )
    expect(sql).toHaveProperty('value', MINE)

    fireEvent.click(form.getByRole('button', { name: 'Ver como está agora' }))

    expect(form.queryByRole('alert')).toBeNull()
    expect(sql).toHaveProperty('value', kept.sql)
    expect(form.getByRole('textbox', { name: 'O que conta como esta tabela' })).toHaveProperty(
      'value',
      kept.description,
    )

    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(held.sent.map((one) => one.body)).toEqual([
      { basedOn: 1, sql: MINE, description: DESCRIPTION, tests: [] },
      { basedOn: 2, ...kept, tests: [] },
    ])
  },
)
