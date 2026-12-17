import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  built,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
} from '../test-hub.tsx'
import {
  accepted,
  endOf,
  exists,
  match,
  moldView,
  notNull,
  unique,
  versionView,
} from '../test-tests.ts'

// The Qualidade tab of a treated table and of a treatment: each test as a sentence, with its level and last result.
const server = hubServer()
const NOTAS = `${LIST}/silver/sankhya__notas?tab=quality`
const VENDA = `${LIST}/gold/venda?tab=quality`

async function panel() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(await screen.findByRole('tabpanel'))
}

async function selectedTab() {
  await panel()
  return screen.getByRole('tab', { selected: true }).textContent
}

/** Each rule's sentence and what follows it, apart. */
async function rows() {
  const items = await (await panel()).findAllByRole('listitem')
  return items.map((item) =>
    [...item.querySelectorAll('span span')].map((part) => part.textContent).join(' | '),
  )
}

test('os testes do molde dizem a regra em frase, o nível, do molde e o resultado, e não se editam', async () => {
  openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        tables: [
          notas({
            lastRun: built(),
            tests: [
              moldView(notNull('nunota'), endOf('PASS')),
              moldView(unique(['nunota'], 'BLOCK'), endOf('PASS')),
            ],
          }),
        ],
      }),
    },
  })

  expect(await rows()).toEqual([
    'A coluna nunota nunca vem vazia. | Trava · do molde · Passou',
    'A coluna nunota nunca se repete. | Trava · do molde · Passou',
  ])
  expect(await selectedTab()).toBe('Qualidade')
  expect((await panel()).queryByRole('button')).toBeNull()
  expect((await panel()).queryByRole('textbox')).toBeNull()
})

test('cada resultado tem a sua frase: passou, falhou, avisou, deu erro, não rodou, e a Conferência não conta linhas', async () => {
  openTreatment(server, {
    path: VENDA,
    view: {
      list: listOf({
        tables: [
          notas(),
          {
            ...notas({
              name: 'sankhya__parceiros',
              label: { 'pt-BR': 'Parceiros', en: 'Partners' },
            }),
          },
          venda({
            active: bound(),
            tests: [
              versionView(accepted('tipmov', ['V', 'P']), endOf('PASS')),
              versionView(notNull('codparc', 'teste_2'), endOf('FAIL', 12)),
              versionView(exists('codparc', 'silver', 'sankhya__parceiros'), endOf('FAIL', 3)),
              versionView(unique(['nunota', 'sequencia'], 'BLOCK'), endOf('ERROR')),
              versionView(notNull('nunota', 'teste_5'), null),
              versionView(match({ kind: 'SUM', column: 'vlrnota' }), endOf('FAIL', 1, 'teste_6')),
              versionView(match({ kind: 'COUNT' }, 'teste_7'), null),
              versionView(notNull('vlrnota', 'teste_8'), endOf('FAIL', 1, 'teste_8')),
            ],
          }),
        ],
      }),
      models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
    },
  })

  expect(await rows()).toEqual([
    'A coluna tipmov só traz V, P. | Trava · Passou',
    'A coluna codparc nunca vem vazia. | Trava · Falhou: 12 linhas',
    'Cada valor de codparc existe em Parceiros. | Avisa · Avisou: 3 linhas',
    'As colunas nunota, sequencia, juntas, nunca se repetem. | Trava · Deu erro ao rodar',
    'A coluna nunota nunca vem vazia. | Trava · Não rodou',
    'A soma de vlrnota bate com a da conferência. | Trava · Falhou: o número não bateu',
    'A contagem de linhas bate com a da conferência. | Trava · Não rodou',
    'A coluna vlrnota nunca vem vazia. | Trava · Falhou: 1 linha',
  ])
  expect(await selectedTab()).toBe('Qualidade')
})

test('um tratamento sem testes diz a frase e oferece Propor mudança', async () => {
  openTreatment(server, {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda({ active: bound() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
    },
  })

  await screen.findByRole('navigation', { name: 'Dados' })
  const page = within(screen.getByRole('main'))
  expect(await page.findByText('Esta tabela não tem testes.')).toBeTruthy()
  expect(page.getByRole('button', { name: 'Propor mudança' })).toBeTruthy()
})

test('uma tabela tratada sem testes diz a frase, sem botão', async () => {
  openTreatment(server, { path: NOTAS, view: { list: listOf({ tables: [notas()] }) } })

  const page = await panel()
  expect(await page.findByText('Esta tabela não tem testes.')).toBeTruthy()
  expect(page.queryByRole('button')).toBeNull()
})

test('com a receita antiga a aba diz a frase de hoje, sem os testes', async () => {
  openTreatment(server, {
    path: NOTAS,
    view: {
      list: listOf({
        lake: 'OUTDATED',
        tables: [notas({ tests: [moldView(notNull('nunota'), null)] })],
      }),
    },
  })

  const page = await panel()
  expect(await page.findByText('Apague e crie o lake de novo na Central para tratar')).toBeTruthy()
  expect(page.queryByRole('listitem')).toBeNull()
})
