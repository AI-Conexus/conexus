import type { LabComparison, LabPair, LabScore } from '@conexus/contracts'
import { getLabComparison, ItemIdSchema } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import {
  centralHub,
  homeHub,
  hubServer,
  NO_COMPANIES,
  pageMain,
  refusal,
} from '../../../lib/test-hub.tsx'
import { Conexus, createConexus } from '../../../main.tsx'

const server = hubServer()

const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'
const ITEM = ItemIdSchema.parse('g1.purchasing.purchasing_without_period.0001')

function open(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

async function sheet() {
  return within(await pageMain())
}

function score(correct: number, answered: number, over: Partial<LabScore> = {}): LabScore {
  return {
    ...{ correct, answered, notAttempted: 0, providerErrors: 0, harnessErrors: 0 },
    ...{ costUsd: null, wrong: [] },
    ...over,
  }
}

function pair(verdict: LabPair['verdict'], meanDiff: number): LabPair {
  return {
    ...{ pairs: 40, meanDiff, se: 0.05, seClustered: 0.05, ci95: { low: 0, high: 0.4 } },
    ...{ mcnemar: { onlyArm: 9, onlyBaseline: 0, p: 0.01 }, verdict },
  }
}

function finished(current: LabScore, draft: LabScore, verdict: LabPair['verdict']): LabComparison {
  return {
    ...{ state: 'finished', baseline: current, candidate: draft, decision: null },
    pair: pair(verdict, (draft.correct - current.correct) / current.answered),
  }
}

/** The Hub with these comparisons, newest first; each read answers its own. */
function labHub(comparisons: Record<string, LabComparison>) {
  return [
    http.get('*/api/lab/mastra/experiments', () =>
      HttpResponse.json({
        experiments: Object.keys(comparisons).map((comparisonId) => ({
          id: `${comparisonId}.current`,
          comparisonId,
          variantId: 'current',
          createdAt: '2026-12-28T12:00:00.000Z',
          metadata: { lab: { draft: { instructions: 'Use a data de entrada.' } } },
        })),
        pagination: {
          total: Object.keys(comparisons).length,
          page: 0,
          perPage: 100,
          hasMore: false,
        },
      }),
    ),
    http.get('*/api/lab/mastra/datasets', () =>
      HttpResponse.json({ datasets: [{ id: 'set-1', name: 'Perguntas de teste' }] }),
    ),
    http.get('*/api/lab/mastra/datasets/:datasetId/items', () =>
      HttpResponse.json({
        items: [
          {
            id: 'mastra-1',
            externalId: ITEM,
            input: 'Quanto compramos?',
            groundTruth: { gold: { kind: 'count', value: 197 } },
          },
        ],
        pagination: { total: 40 },
      }),
    ),
    http.get('*/api/lab/comparisons/:comparisonId', ({ params }) => {
      const found = comparisons[String(params.comparisonId)]
      return found
        ? HttpResponse.json(getLabComparison.success.body.parse(found))
        : refusal('NOT_FOUND')
    }),
    ...centralHub([]),
  ]
}

test('sem rodada: "Nenhuma comparação ainda."', async () => {
  server.use(...labHub({}))
  open('/operations/lab')
  const page = await sheet()
  expect(await page.findByText('Nenhuma comparação ainda.')).toBeTruthy()
  expect(await page.findByRole('heading', { name: 'Perguntas do Lab' })).toBeTruthy()
  expect(await page.findByText('40 perguntas com gabarito')).toBeTruthy()
})

test('a lista diz o que cada comparação deu, e abre a comparação', async () => {
  server.use(
    ...labHub({
      [FIRST]: finished(score(26, 40), score(35, 40), 'distinguished'),
      [SECOND]: {
        state: 'running',
        answered: 23,
        total: 80,
        scored: [],
        costUsd: null,
        asking: null,
      },
    }),
  )
  const router = open('/operations/lab')
  const page = await sheet()
  expect(await page.findByText('A nova é melhor.')).toBeTruthy()
  expect(page.getAllByText('mudou a instrução · 28/12')).toHaveLength(2)
  expect(await page.findByText('Rodando: 23 de 80 respostas.')).toBeTruthy()
  ;(await page.findByRole('link', { name: /Rodando/ })).click()
  expect(await page.findByText('Você pode sair da tela e voltar.')).toBeTruthy()
  expect(router.state.location.pathname).toBe(`/operations/lab/${SECOND}`)
})

const SENTENCES: ReadonlyArray<[string, LabComparison, ...string[]]> = [
  [
    'pior',
    finished(score(35, 40), score(26, 40), 'distinguished'),
    'Atual: 35 de 40 certas. Nova: 26 de 40.',
    'A nova é pior.',
  ],
  [
    'pode ser sorte',
    finished(score(15, 20), score(18, 20), 'not_distinguished'),
    'Atual: 15 de 20. Nova: 18 de 20.',
    'A nova acertou mais, mas pode ser sorte. Rode mais perguntas para ter certeza.',
  ],
  [
    'pode ser sorte sem a nova acertar mais',
    finished(score(18, 20), score(15, 20), 'not_distinguished'),
    'Atual: 18 de 20. Nova: 15 de 20.',
    'Pode ser sorte. Rode mais perguntas para ter certeza.',
  ],
  [
    'uma pergunta fora por erro do fornecedor',
    finished(score(30, 39, { providerErrors: 1 }), score(36, 39), 'distinguished'),
    '1 pergunta ficou fora por erro do fornecedor.',
  ],
  [
    'erros demais',
    { state: 'invalid', providerErrors: 3, questions: 40 },
    'Sem veredito: erros do fornecedor demais (3 de 40). Rode de novo.',
  ],
  [
    'parou no máximo',
    { state: 'stopped', why: 'maximum', answered: 61, total: 80, scored: [], costUsd: null },
    'Parou no máximo de US$ 15 com 61 de 80 respostas. Sem veredito.',
  ],
  [
    'interrompida',
    { state: 'stopped', why: 'interrupted', answered: 27, total: 80, scored: [], costUsd: null },
    'O servidor reiniciou no meio. Sem veredito. Rode de novo.',
  ],
  [
    'gabarito',
    { state: 'failed', code: 'GOLD_MISMATCH' },
    'Não rodou, nada foi gasto: o gabarito não confere com os dados.',
  ],
  ['falhou', { state: 'failed', code: 'RUN_FAILED' }, 'A comparação falhou. Sem veredito.'],
]

test.each(SENTENCES)('uma comparação, %s', async (_name, comparison, ...said) => {
  server.use(...labHub({ [FIRST]: comparison }))
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  for (const sentence of said) expect(await page.findByText(sentence)).toBeTruthy()
})

test('uma comparação rodando mostra o custo, cada pergunta e a que está sendo feita', async () => {
  server.use(
    ...labHub({
      [FIRST]: {
        ...{ state: 'running', answered: 1, total: 80, costUsd: 0.5 },
        scored: [],
        asking: ITEM,
      },
    }),
  )
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  expect(await page.findByRole('img', { name: /Custo: US\$\s0,50/ })).toBeTruthy()
  expect(await page.findByRole('listitem', { name: 'Pergunta 1: em andamento' })).toBeTruthy()
  expect(page.getByText('Quanto compramos?')).toBeTruthy()
})

test('uma comparação rodando é lida de novo até terminar', { timeout: 15_000 }, async () => {
  let reads = 0
  server.use(
    http.get('*/api/lab/comparisons/:comparisonId', () => {
      reads += 1
      return HttpResponse.json(
        reads === 1
          ? { state: 'running', answered: 1, total: 80, scored: [], costUsd: null, asking: null }
          : { state: 'failed', code: 'RUN_FAILED' },
      )
    }),
    ...labHub({}),
  )
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  const ended = 'A comparação falhou. Sem veredito.'
  expect(await page.findByText(ended, {}, { timeout: 8_000 })).toBeTruthy()
})

test('uma comparação que falhou mostra o código de suporte', async () => {
  server.use(...labHub({ [FIRST]: { state: 'failed', code: 'RUN_FAILED' } }))
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  expect(await page.findByText(new RegExp(FIRST))).toBeTruthy()
})

test('uma comparação terminada mostra as erradas, o que cada versão respondeu e o gabarito', async () => {
  const wrong = [{ itemId: ITEM, traceId: null, outcome: 'wrong' as const }]
  server.use(
    http.get(
      '*/api/lab/mastra/datasets/:datasetId/experiments/:experimentId/results',
      ({ params }) =>
        HttpResponse.json({
          results: [
            {
              itemId: 'mastra-1',
              output: {
                via: 'text',
                text: String(params.experimentId).endsWith('.draft')
                  ? '197 linhas.'
                  : '128 linhas.',
              },
            },
          ],
        }),
    ),
    ...labHub({ [FIRST]: finished(score(39, 40, { wrong }), score(40, 40), 'not_distinguished') }),
  )
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  const row = await page.findByRole('button', { name: /1\. Quanto compramos\?/ })
  expect(row.textContent).toContain('melhorou')
  expect(await page.findByText('128 linhas.')).toBeTruthy()
  expect(page.getByText('197 linhas.')).toBeTruthy()
  expect(page.getByText('gabarito: 197')).toBeTruthy()
  expect(page.getByText('bate com o gabarito')).toBeTruthy()
  fireEvent.click(row)
  await waitFor(() => expect(row.getAttribute('aria-expanded')).toBe('false'))
})

test('uma comparação que não existe é não encontrada', async () => {
  server.use(...labHub({}))
  open(`/operations/lab/${FIRST}`)
  const page = await sheet()
  expect(
    await page.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
})

test('a lista que falha mostra a falha, nunca "Nenhuma comparação ainda."', async () => {
  server.use(
    http.get('*/api/lab/mastra/experiments', () => refusal('DATABASE_UNAVAILABLE')),
    ...labHub({}),
  )
  open('/operations/lab')
  const page = await sheet()
  expect(await page.findByRole('alert')).toBeTruthy()
  expect(page.queryByText('Nenhuma comparação ainda.')).toBeNull()
})

test('sem o papel de operador, o Lab não é encontrado e nada é pedido', async () => {
  let asked = 0
  function count() {
    asked += 1
    return HttpResponse.json({})
  }
  server.use(
    http.get('*/api/lab/mastra/experiments', count),
    ...homeHub({ signedIn: true }, NO_COMPANIES),
  )
  open('/operations/lab')
  const page = await sheet()
  expect(
    await page.findByRole('heading', { name: 'Não encontramos o que você procurou.' }),
  ).toBeTruthy()
  expect(asked).toBe(0)
})
