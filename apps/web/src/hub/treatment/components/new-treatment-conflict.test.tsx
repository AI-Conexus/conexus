import type { VersionView } from '@conexus/contracts'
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

const { tests: TESTS } = version({
  tests: [{ id: 'sem_nulos', level: 'BLOCK', kind: 'NOT_NULL', column: 'vlrnota' }],
})
const WAITING = version({ number: 2, sql: `${SQL}\nwhere vlrnota > 0`, tests: TESTS })
/** A version saved with the SQL in use carries its tests, none; any other SQL carries one. */
function testsOf(sql: string) {
  return sql === SQL || sql === MINE ? [] : TESTS
}

/** What another person saves before "Salvar", and what "Ver como está agora" then leaves in the form. */
type Round = Readonly<{
  theirs: { sql: string; description: string }
  kept: { sql: string; description: string }
}>

test.each<{ said: string; waiting?: VersionView; rounds: Round[] }>([
  {
    said: 'só a descrição',
    rounds: [
      {
        theirs: { sql: SQL, description: 'Venda faturada' },
        kept: { sql: MINE, description: 'Venda faturada' },
      },
    ],
  },
  {
    said: 'o SQL',
    rounds: [
      {
        theirs: { sql: THEIRS, description: DESCRIPTION },
        kept: { sql: THEIRS, description: DESCRIPTION },
      },
    ],
  },
  {
    said: 'só a descrição, com outra proposta já à espera',
    waiting: WAITING,
    rounds: [
      {
        theirs: { sql: SQL, description: 'Venda faturada' },
        kept: { sql: MINE, description: 'Venda faturada' },
      },
    ],
  },
  {
    said: 'só a descrição sobre a proposta à espera, e depois outra vez com o SQL em uso',
    waiting: WAITING,
    rounds: [
      {
        theirs: { sql: WAITING.sql, description: 'Venda faturada' },
        kept: { sql: MINE, description: 'Venda faturada' },
      },
      {
        theirs: { sql: SQL, description: 'Venda líquida' },
        kept: { sql: MINE, description: 'Venda líquida' },
      },
    ],
  },
  {
    said: 'o SQL, e depois de volta ao SQL em uso',
    rounds: [
      {
        theirs: { sql: THEIRS, description: DESCRIPTION },
        kept: { sql: THEIRS, description: DESCRIPTION },
      },
      {
        theirs: { sql: SQL, description: DESCRIPTION },
        kept: { sql: SQL, description: DESCRIPTION },
      },
    ],
  },
])(
  'outra pessoa propõe antes, mudando $said: o aviso aparece e o digitado fica; Ver como está agora traz só o que ela mudou, e salvar vai sobre a versão dela',
  async ({ waiting, rounds }) => {
    const before = waiting === undefined ? [bound()] : [waiting, bound()]
    let versions = before
    const held = openTreatment(server, {
      path: `${LIST}/treatments/venda`,
      view: {
        list: listOf({ tables: [venda({ active: bound(), proposal: waiting ?? null })] }),
        models: { [MODEL_ID]: modelOf({ versions }) },
      },
      answers: {
        version: () => {
          const round = rounds[held.sent.length - 1]
          if (round === undefined) return undefined
          const { sql, description } = round.theirs
          versions = [
            version({ number: versions.length + 1, sql, tests: testsOf(sql) }),
            ...versions,
          ]
          held.view.models[MODEL_ID] = modelOf({ versions, description })
          return refused('WRITE_STALE')
        },
      },
    })
    const form = await openChange()
    const sql = form.getByRole('textbox', { name: 'SQL' })
    const description = form.getByRole('textbox', { name: 'O que conta como esta tabela' })
    fireEvent.change(sql, { target: { value: MINE } })
    let typed = MINE

    for (const { kept } of rounds) {
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

      expect((await form.findByRole('alert')).textContent).toBe(
        'Isto mudou depois que você abriu. Sua alteração não foi salva.',
      )
      expect(sql).toHaveProperty('value', typed)

      fireEvent.click(form.getByRole('button', { name: 'Ver como está agora' }))

      expect(form.queryByRole('alert')).toBeNull()
      expect(sql).toHaveProperty('value', kept.sql)
      expect(form.queryAllByRole('textbox', { name: 'Coluna' })).toHaveLength(
        testsOf(kept.sql).length,
      )
      expect(description).toHaveProperty('value', kept.description)
      typed = kept.sql
    }

    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const last = rounds.at(-1)
    expect(held.sent.at(-1)?.body).toEqual({
      basedOn: before.length + rounds.length,
      ...last?.kept,
      tests: testsOf(last?.kept.sql ?? SQL),
    })
  },
)

test('outra pessoa muda só a descrição com outra proposta à espera: o teste acrescentado no formulário fica', async () => {
  const waiting = version({
    number: 2,
    tests: [{ id: 'sem_nulos', level: 'BLOCK', kind: 'NOT_NULL', column: 'vlrnota' }],
  })
  const held = openTreatment(server, {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda({ active: bound(), proposal: waiting })] }),
      models: { [MODEL_ID]: modelOf({ versions: [waiting, bound()] }) },
    },
    answers: {
      version: () => {
        if (held.sent.length > 1) return undefined
        held.view.models[MODEL_ID] = modelOf({
          versions: [version({ number: 3 }), waiting, bound()],
          description: 'Venda faturada',
        })
        return refused('WRITE_STALE')
      },
    },
  })
  const form = await openChange()
  fireEvent.click(form.getByRole('button', { name: 'Acrescentar teste' }))
  fireEvent.change(form.getByRole('textbox', { name: 'Coluna' }), { target: { value: 'nunota' } })
  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
  await form.findByRole('alert')

  fireEvent.click(form.getByRole('button', { name: 'Ver como está agora' }))

  expect(form.getByRole('textbox', { name: 'Coluna' })).toHaveProperty('value', 'nunota')
})

test('uma proposta lida com o formulário aberto não move o que o envio diz ter visto', async () => {
  const held = openTreatment(server, {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda({ active: bound() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
    },
    answers: { version: () => refused('WRITE_STALE') },
  })
  const form = await openChange()
  held.view.models[MODEL_ID] = modelOf({
    versions: [version({ number: 2, sql: THEIRS }), bound()],
  })
  fireEvent.focus(window)
  fireEvent(window, new Event('visibilitychange'))
  await screen.findByRole('link', { name: /Espera aprovação/, hidden: true })

  fireEvent.click(form.getByRole('button', { name: 'Salvar' }))

  await form.findByRole('alert')
  expect(held.sent.map((one) => one.body)).toEqual([
    { basedOn: 1, sql: SQL, description: DESCRIPTION, tests: [] },
  ])
})
