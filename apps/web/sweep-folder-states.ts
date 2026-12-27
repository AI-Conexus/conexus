import {
  getTableMoveReach,
  getTreatmentModel,
  ListedFolder,
  listLakeFolders,
  listTableReaders,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/contracts'
import type { Page } from 'playwright-core'
import { failure, ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { MODEL_ID, NOTAS, TABLES, withTreatments } from './sweep-treatment-states.ts'

const COMPANY_API = `/api/companies/${COMPANY.id}`
const DATA = `/${COMPANY.nickname}/data`
const PAGE = `${DATA}/catalog`
export const TABLE = `${COMPANY_API}/lake-layers/silver/tables/sankhya__notas`
const AT = '2026-12-11T17:05:00.000Z'

function withReaders() {
  return {
    ...withTreatments(),
    [`GET ${TABLE}/readers`]: ok(listTableReaders, [{ id: MODEL_ID, name: 'venda' }]),
    [`GET ${TABLE}/move-reach`]: ok(getTableMoveReach, {
      loses: [{ kind: 'PERSON', personId: 'caio', name: 'Caio Lima' }],
      gains: [{ kind: 'COMPANY' }],
    }),
  }
}

/** A Prata table of 60 characters two folders down, for the path and the SQL name on a phone (#2146). */
export const LONG_NAME = 'vendas__norte__metas_de_vendas_por_vendedor_por_mes_corrente'

function withLongName() {
  return {
    ...withTreatments(),
    [`GET ${COMPANY_API}/data/treated`]: ok(
      listTreatedTables,
      TreatedTables.parse({ ...TABLES, tables: [...TABLES.tables, { ...NOTAS, name: LONG_NAME }] }),
    ),
    [`GET ${COMPANY_API}/lake-layers/silver/folders`]: ok(listLakeFolders, [
      ListedFolder.parse({ path: 'vendas__norte', tables: [LONG_NAME] }),
    ]),
  }
}

/** The Mover dialog of the Prata row, with another folder chosen. */
async function chooseFolder(page: Page) {
  await page.getByRole('button', { name: 'Mais ações de silver.sankhya__notas' }).click()
  await page.getByRole('menuitem', { name: 'Mover para outra pasta' }).click()
  await page.getByRole('radio', { name: 'vendas', exact: true }).click()
  await waitFor(page, 'Marca feita na própria tabela vai junto')
}

const moved = {
  number: 1,
  sql: 'select nunota\nfrom silver.vendas__notas',
  inputs: [{ layer: 'silver', table: 'vendas__notas' }],
  tests: [],
  hash: 'a'.repeat(64),
  proposedBy: 'Ana Lima',
  proposedAt: AT,
  approvedBy: 'Ana Lima',
  approvedAt: AT,
  renamed: {
    from: { layer: 'silver', table: 'sankhya__notas' },
    to: { layer: 'silver', table: 'vendas__notas' },
  },
} as const

/** The folders, Nova pasta, Mover and a version a move wrote, so the 320 px and focus checks cover them. */
export const FOLDER_STATES: State[] = [
  {
    name: 'Dados, uma pasta da Prata com tabelas',
    path: `${PAGE}?layer=silver&folder=sankhya`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'silver.sankhya__pedidos'),
  },
  {
    name: 'Dados, uma pasta vazia',
    path: `${PAGE}?layer=silver&folder=vendas__regiao_com_o_nome_mais_comprido_da_empresa`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'Pasta vazia'),
  },
  {
    name: 'Dados, Escolher a tabela para a pasta vazia',
    path: `${PAGE}?layer=silver&folder=vendas__regiao_com_o_nome_mais_comprido_da_empresa`,
    replies: withReaders(),
    settle: async (page) => {
      await page.getByRole('button', { name: 'Mover uma tabela para cá' }).click()
      await page.getByRole('dialog', { name: 'Escolher a tabela' }).waitFor()
    },
  },
  {
    name: 'Dados, uma pasta do Bronze',
    path: `${PAGE}?layer=bronze&folder=sankhya`,
    replies: withTreatments(),
    settle: (p) => waitFor(p, 'bronze.sankhya__notas'),
  },
  {
    name: 'Dados, uma tabela da Prata de nome comprido em duas pastas',
    path: `${DATA}/silver/${LONG_NAME}`,
    replies: withLongName(),
    settle: (p) => waitFor(p, `silver.${LONG_NAME}`),
  },
  {
    name: 'Dados, Nova pasta aberta',
    path: `${PAGE}?layer=silver`,
    replies: withTreatments(),
    settle: async (page) => {
      await page.getByRole('main').getByRole('button', { name: 'Nova pasta' }).click()
      await page.getByRole('dialog', { name: 'Nova pasta' }).waitFor()
    },
  },
  {
    name: 'Dados, Mover com quem lê e o alcance',
    path: `${PAGE}?layer=silver&folder=sankhya`,
    replies: withReaders(),
    settle: chooseFolder,
  },
  {
    name: 'Dados, Mover recusado',
    path: `${PAGE}?layer=silver&folder=sankhya`,
    replies: { ...withReaders(), [`POST ${TABLE}/move`]: failure('LAKE_TABLE_MOVE_TREATING') },
    settle: async (page) => {
      await chooseFolder(page)
      await page.getByRole('button', { name: 'Mover', exact: true }).click()
      await waitFor(page, 'Um tratamento está rodando')
    },
  },
  {
    name: 'Dados, Versões com a que o mover gravou',
    path: `${DATA}/treatments/venda`,
    replies: {
      ...withTreatments(),
      [`GET ${COMPANY_API}/data/treated/models/${MODEL_ID}`]: ok(
        getTreatmentModel,
        TreatmentModel.parse({
          id: MODEL_ID,
          name: 'venda',
          description: 'O que conta como venda',
          versions: [moved],
          active: moved,
          proposal: null,
        }),
      ),
    },
    settle: (p) => waitFor(p, 'Só o nome da tabela trocado'),
  },
]
