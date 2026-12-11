import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import {
  bound,
  built,
  failed,
  LIST,
  listOf,
  notas,
  openTreatment,
  SANKHYA_FOLDER,
  venda,
} from '../test-hub.tsx'
import { endOf, exists, match, moldView, notNull, unique, versionView } from '../test-tests.ts'

// Prata: the list of treated tables, and Tratar agora beside the last run.
const server = hubServer()

async function layer() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('Tratar agora abre a rodada, sem corpo, e o botão fica desligado enquanto ela roda', async () => {
  const { view, sent } = openTreatment(server, {
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const main = await layer()
  const button = await main.findByRole('button', { name: 'Tratar agora' })

  view.list = listOf({
    lastRun: { state: 'RUNNING', since: '2026-11-26T17:00:00.000Z', stopping: false },
    tables: [notas({ lastRun: built() })],
  })
  fireEvent.click(button)

  await waitFor(() =>
    expect(sent.filter((one) => one.path.endsWith('/treated/run'))).toEqual([
      { method: 'POST', path: expect.stringContaining('/data/treated/run'), body: undefined },
    ]),
  )
  await waitFor(() =>
    expect(main.getByRole('button', { name: 'Tratar agora' }).hasAttribute('disabled')).toBe(true),
  )
})

test.each([
  ['ALREADY_RUNNING', 'Uma rodada de tratamento já está em curso.'],
  ['LAKE_NOT_READY', 'Apague e crie o lake de novo na Central.'],
  ['NOTHING_TO_TREAT', 'A empresa ainda não tem tratamento para rodar.'],
  [
    'TREATMENT_WAITING_COPY',
    'A primeira cópia das tabelas ainda não terminou. O tratamento roda quando ela terminar.',
  ],
] as const)(
  'Tratar agora recusado com %s diz a frase do Hub e o botão volta',
  async (code, phrase) => {
    openTreatment(server, {
      view: { list: listOf({ tables: [notas()] }) },
      answers: { run: () => refusal(code) },
    })
    const main = await layer()

    fireEvent.click(await main.findByRole('button', { name: 'Tratar agora' }))

    expect((await main.findByRole('alert')).textContent).toContain(phrase)
    expect(main.getByRole('button', { name: 'Tratar agora' }).hasAttribute('disabled')).toBe(false)
  },
)

test('só quem pode ligar vê Tratar agora', async () => {
  openTreatment(server, { role: 'member', view: { list: listOf({ tables: [notas()] }) } })
  const main = await layer()
  expect(await main.findByText(/^Seu papel ainda não lê nenhuma tabela/)).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Tratar agora' })).toBeNull()
})

test('quem pode propor mas não ligar não vê Tratar agora', async () => {
  openTreatment(server, {
    may: { approveTreatment: false },
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const main = await layer()
  expect(await main.findByRole('link', { name: 'sankhya' })).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Tratar agora' })).toBeNull()
})

test('com o lago de uma receita anterior, Prata diz para apagar e criar de novo', async () => {
  openTreatment(server, { view: { list: listOf({ lake: 'OUTDATED', tables: [notas()] }) } })
  const main = await layer()
  expect(await main.findByText('Apague e crie o lake de novo na Central para tratar')).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Tratar agora' })).toBeNull()
  expect(main.queryByText('sankhya__notas')).toBeNull()
})

test('sem tabela tratada, Prata diz a frase do vazio', async () => {
  openTreatment(server)
  const main = await layer()
  expect(
    await main.findByText(
      'Nenhuma tabela tratada. As tabelas de um sistema com molde aparecem aqui quando ele copia.',
    ),
  ).toBeTruthy()
})

test('só as tabelas tratadas aparecem em Prata, e as de Ouro ficam em Ouro', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { list: listOf({ tables: [notas({ lastRun: failed('COLUMN_NOT_FOUND') }), venda()] }) },
  })
  const main = await layer()
  expect(await main.findByRole('link', { name: 'Notas e pedidos' })).toBeTruthy()
  expect(main.queryByText('venda')).toBeNull()
})

test('cada tabela mostra o rótulo como o link e o nome no lago embaixo, com o nome inteiro no SQL', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const main = await layer()
  const link = await main.findByRole('link', { name: 'Notas e pedidos' })
  expect(link.getAttribute('href')).toBe(`/companies/${COMPANY.id}/data/treated/sankhya__notas`)
  expect(link.nextElementSibling?.textContent).toBe('silver.sankhya__notas')
})

const HELD_AT = '2026-11-26T18:00:00.000Z'
const HELD = { status: 'HELD', tests: [], at: HELD_AT }
// The first test only warns and the second passed: the third is the first that holds the table.
const HOLDING = [
  moldView(notNull('codparc', 'teste_1', 'WARN'), endOf('FAIL', 3)),
  moldView(notNull('dtalter', 'teste_2'), endOf('PASS')),
  moldView(unique(['nunota'], 'BLOCK', 'teste_3'), endOf('FAIL', 12)),
  moldView(notNull('nunota', 'teste_4'), endOf('ERROR')),
]

test('a tabela travada diz a hora da versão que segue e o primeiro teste que a travou', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: {
      list: listOf({
        tables: [notas({ lastRun: HELD, tests: HOLDING, lastBuiltAt: '2026-11-26T17:05:00.000Z' })],
      }),
    },
  })

  const line = await (await layer()).findByText(
    'Travada: segue a versão das 14:05 · nunota: único: Falhou: 12 linhas',
  )
  expect(line.className).toContain('text-danger-text')
})

test('a tabela que nunca trocou diz que ainda não tem versão, e o primeiro teste que falhou', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { list: listOf({ tables: [notas({ lastRun: HELD, tests: HOLDING })] }) },
  })

  expect(await (await layer()).findByText('Ainda sem versão: nunota: único falhou')).toBeTruthy()
})

test.each([
  [1, 'Trocou, com 1 aviso'],
  [2, 'Trocou, com 2 avisos'],
])('a tabela que trocou com %s teste que avisa e falhou diz %s', async (count, said) => {
  const ends = [0, 1].map((at) => endOf(at < count ? 'FAIL' : 'PASS', 3, `teste_${at}`))
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { list: listOf({ tables: [notas({ lastRun: { ...built(), tests: ends } })] }) },
  })

  expect(
    await (await layer()).findByText(`128.402 linhas · tratada às 14:05 · ${said}`),
  ).toBeTruthy()
})

test('a troca que falhou diz a frase dela, nunca o código', async () => {
  openTreatment(server, {
    path: SANKHYA_FOLDER,
    view: { list: listOf({ tables: [notas({ lastRun: failed('TREAT_SWAP_FAILED', null) })] }) },
  })

  const main = await layer()
  expect(
    await main.findByText('A troca da tabela falhou; a versão anterior segue no ar.'),
  ).toBeTruthy()
  expect(main.queryByText(/TREAT_SWAP_FAILED/)).toBeNull()
})

test.each([
  ['2026-11-26T17:05:00.000Z', 'Travada: segue a versão das 14:05 · espera Notas e pedidos'],
  [null, 'Ainda sem versão: espera Notas e pedidos'],
])(
  'a tabela que passou nos testes e foi travada pela mãe diz que espera por ela: %#',
  async (lastBuiltAt, said) => {
    const related = exists('nunota', 'silver', 'sankhya__notas', 'teste_3', 'BLOCK')
    openTreatment(server, {
      path: `${LIST}?layer=business`,
      view: {
        list: listOf({
          tables: [
            notas({ lastRun: HELD, tests: HOLDING }),
            venda({
              active: bound(),
              lastRun: HELD,
              tests: [versionView(related, endOf('PASS'))],
              lastBuiltAt,
            }),
          ],
        }),
      },
    })

    expect(await (await layer()).findByText(said)).toBeTruthy()
  },
)

test('no Ouro a linha do tratamento diz Travada e a Conferência que não bateu', async () => {
  const check = versionView(match({ kind: 'COUNT' }), endOf('FAIL', 1))
  openTreatment(server, {
    path: `${LIST}?layer=business`,
    view: {
      list: listOf({
        tables: [
          venda({
            active: bound(),
            lastRun: HELD,
            tests: [check],
            lastBuiltAt: '2026-11-26T17:05:00.000Z',
          }),
        ],
      }),
    },
  })

  expect(
    await (await layer()).findByText(
      /Travada: segue a versão das 14:05 · Conferência: Falhou: o número não bateu/,
    ),
  ).toBeTruthy()
})
