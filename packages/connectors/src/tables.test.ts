import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { hubspot } from './hubspot/definition.ts'
import type { Connector, TableDeclaration, TableReach } from './index.ts'
import {
  CONNECTORS,
  discoverTables,
  readTablePage,
  sourceOf,
  startDateLimits,
  TABLE_SOURCE_FAILURES,
} from './index.ts'
import { sankhya } from './sankhya/definition.ts'
import {
  DISCOVERED_TYPES,
  HUBSPOT_DISCOVERY,
  hubspotFake,
  SANKHYA_DISCOVERY,
  sankhyaFake,
} from './testing.ts'

function modeOf(table: TableDeclaration): string {
  const { mode } = table
  if (mode.kind === 'FULL') return 'FULL'
  if (mode.kind === 'WINDOW') return `WINDOW ${mode.column} ${mode.reread}`
  return `CHANGED ${mode.column}${mode.registry ? ' registry' : ''}`
}

async function discovered(reach: TableReach) {
  return (await discoverTables(reach)).map(({ declaration, columns }) => ({
    row: {
      name: declaration.name,
      source: sourceOf(declaration),
      key: declaration.key,
      mode: modeOf(declaration),
      limited: startDateLimits(declaration.mode),
      columns: columns?.length ?? null,
    },
    types: Object.fromEntries((columns ?? []).map(({ name, type }) => [name, type])),
  }))
}

function tableOf(connector: Connector, name: string): TableDeclaration {
  return connector.tables?.declared.find((table) => table.name === name) ?? assert.fail(name)
}

test('a descoberta é a lista esperada: as tabelas, as origens, as chaves, os modos e as colunas dos dois dublês', async () => {
  const sankhyaFound = await discovered(await tableReachOf(sankhya, sankhyaFake()))
  assert.deepEqual(
    sankhyaFound.map(({ row }) => row),
    SANKHYA_DISCOVERY,
  )
  const hubspotFound = await discovered(await tableReachOf(hubspot, hubspotFake()))
  assert.deepEqual(
    hubspotFound.map(({ row }) => row),
    HUBSPOT_DISCOVERY,
  )
  for (const [name, types] of Object.entries(DISCOVERED_TYPES)) {
    const found = [...sankhyaFound, ...hubspotFound].find(({ row }) => row.name === name)
    assert.partialDeepStrictEqual(found?.types, types, name)
  }
  assert.ok(
    !sankhyaFound.some(({ types }) => 'VLRLIQCALC' in types),
    'o campo calculado só existe na tela',
  )
})

test('uma página de cada origem: a tabela pela leitura do conector, a operação pela paginação dela, e a última diz que acabou', async () => {
  const reach = await tableReachOf(sankhya, sankhyaFake())
  const [notas] = (await discoverTables(reach)).filter(
    ({ declaration }) => declaration.name === 'notas',
  )
  const columns = notas?.columns ?? assert.fail('notas')
  const page = await readTablePage({
    ...reach,
    table: tableOf(sankhya, 'notas'),
    columns,
    filter: { kind: 'ALL' },
    after: null,
  })
  assert.equal(page.kind, 'PAGE')
  if (page.kind !== 'PAGE') return
  assert.equal(page.rows.length, 10, 'a primeira página pede poucas linhas')
  assert.equal(page.next?.kind, 'KEY', 'a página cheia diz de onde segue')
  const notes = await walkTable(reach, tableOf(sankhya, 'notas'), { kind: 'ALL' }, columns)
  assert.equal(notes.length, 184, 'as notas do dublê, em várias páginas até a mais curta')
  assert.deepEqual(
    Object.keys(page.rows[0] ?? {}),
    columns.map(({ name }) => name),
  )
  assert.partialDeepStrictEqual(page.rows[0], {
    NUNOTA: '100000',
    DTNEG: '2026-09-01',
    DTALTER: '2026-09-01T18:30:00',
    VLRNOTA: '353.8',
  })

  const deals = await walkTable(
    await tableReachOf(hubspot, hubspotFake()),
    tableOf(hubspot, 'negocios'),
  )
  assert.equal(deals.length, 230, 'os 230 negócios, em três páginas do cursor')
  assert.equal(new Set(deals.map((deal) => deal.id)).size, 230)
  assert.deepEqual(deals[0], {
    id: '3000',
    dealname: 'Negócio fictício 1',
    dealstage: 'qualifiedtobuy',
    pipeline: 'default',
    amount: '1000',
    closedate: '2026-09-10T12:00:00.000Z',
    createdate: '2026-09-10T12:00:00.000Z',
    hs_lastmodifieddate: '2026-09-10T12:00:00.000Z',
  })
})

test('a fonte recusa: um dos quatro códigos, o que o sistema disse sem o corpo, e a espera do 429', async () => {
  const notas = tableOf(sankhya, 'notas_itens')
  const columns = [{ name: 'NUNOTA', type: 'bigint', description: null } as const]
  async function failed(change: (fake: ReturnType<typeof sankhyaFake>) => void) {
    const fake = sankhyaFake()
    const reach = await tableReachOf(sankhya, fake)
    change(fake)
    const read = await readTablePage({
      ...reach,
      table: notas,
      columns,
      filter: { kind: 'ALL' },
      after: null,
    })
    assert.equal(read.kind, 'FAILED')
    if (read.kind !== 'FAILED') return assert.fail()
    assert.ok(TABLE_SOURCE_FAILURES.includes(read.code))
    assert.ok(read.system === null || !('body' in read.system), 'nunca o corpo')
    return read
  }
  assert.partialDeepStrictEqual(await failed((fake) => fake.switches.refuse.add('consultar')), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_REFUSED',
    system: { status: 200, code: '0', message: 'Serviço recusado' },
    waitMs: null,
    smaller: false,
    rows: 10,
  })
  assert.equal(
    (await failed((fake) => fake.expireTokens())).code,
    'COPY_SOURCE_NEEDS_REAUTH',
    'o token terminou e a renovação não abriu outro',
  )
  assert.equal(
    (
      await failed((fake) => {
        fake.switches.busyReads = 1
      })
    ).code,
    'COPY_SOURCE_UNREACHABLE',
  )
  assert.equal(
    (
      await failed((fake) => {
        fake.switches.malformed = true
      })
    ).code,
    'COPY_SOURCE_UNREADABLE',
  )
  const hub = hubspotFake()
  const reach = await tableReachOf(hubspot, hub)
  hub.switches.readRefused = true
  const refused = await readTablePage({
    ...reach,
    table: tableOf(hubspot, 'negocios'),
    columns: [],
    filter: { kind: 'ALL' },
    after: null,
  })
  assert.partialDeepStrictEqual(refused, {
    kind: 'FAILED',
    system: { status: 403, code: 'MISSING_SCOPES' },
  })
})

test('as listas esperadas dos dois conectores limitam pela data só o movimento e a janela', () => {
  for (const expected of [...SANKHYA_DISCOVERY, ...HUBSPOT_DISCOVERY])
    assert.equal(
      expected.limited,
      expected.mode.startsWith('WINDOW') ||
        (expected.mode.startsWith('CHANGED') && !expected.mode.endsWith('registry')),
      expected.name,
    )
})

/** Each registered connector's tables: the name, the mode and how a deleted row leaves, written by hand. */
const DELETES = {
  sankhya: [
    ['notas', 'CHANGED', 'LISTED notas_excluidas NUNOTA'],
    ['notas_itens', 'CHANGED', 'LISTED notas_itens_excluidos NUNOTA SEQUENCIA'],
    ['financeiro', 'CHANGED', 'LISTED financeiro_excluido NUFIN'],
    ['notas_origens', 'FULL', 'WHOLE_READ'],
    ['notas_canceladas', 'FULL', 'WHOLE_READ'],
    ['notas_excluidas', 'CHANGED', 'WHOLE_READ'],
    ['notas_itens_excluidos', 'CHANGED', 'WHOLE_READ'],
    ['financeiro_excluido', 'CHANGED', 'WHOLE_READ'],
    ['precos', 'FULL', 'WHOLE_READ'],
    ['parceiros', 'CHANGED', 'WHOLE_READ'],
    ['produtos', 'CHANGED', 'WHOLE_READ'],
    ['vendedores', 'FULL', 'WHOLE_READ'],
    ['estoque', 'FULL', 'WHOLE_READ'],
    ['precos_tabelas', 'FULL', 'WHOLE_READ'],
    ['tipos_operacao', 'FULL', 'WHOLE_READ'],
    ['tipos_negociacao', 'FULL', 'WHOLE_READ'],
    ['produtos_grupos', 'FULL', 'WHOLE_READ'],
    ['empresas', 'FULL', 'WHOLE_READ'],
    ['centros_resultado', 'FULL', 'WHOLE_READ'],
    ['naturezas', 'FULL', 'WHOLE_READ'],
    ['locais_estoque', 'FULL', 'WHOLE_READ'],
    ['unidades', 'FULL', 'WHOLE_READ'],
    ['cidades', 'FULL', 'WHOLE_READ'],
    ['estados', 'FULL', 'WHOLE_READ'],
    ['custos', 'FULL', 'WHOLE_READ'],
    ['notas_impostos', 'CHANGED', 'WHOLE_READ'],
    ['efd_st_media_diaria', 'WINDOW', 'REREAD'],
    ['estoque_contagens', 'WINDOW', 'REREAD'],
    ['livros_fiscais', 'FULL', 'WHOLE_READ'],
    ['notas_nfe', 'FULL', 'WHOLE_READ'],
    ['aliquotas_icms', 'FULL', 'WHOLE_READ'],
    ['aliquotas_ipi', 'FULL', 'WHOLE_READ'],
    ['cfops', 'FULL', 'WHOLE_READ'],
    ['apuracao_ajustes', 'FULL', 'WHOLE_READ'],
    ['estoque_contagens_serie', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_participantes', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_produtos', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_documentos', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_documentos_itens', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_st_entradas', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_st_saidas', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_documentos_resumo', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_inventario', 'FULL', 'WHOLE_READ'],
    ['efd_fiscal_inventario_st', 'FULL', 'WHOLE_READ'],
    ['efd_contrib_participantes', 'FULL', 'WHOLE_READ'],
    ['efd_contrib_produtos', 'FULL', 'WHOLE_READ'],
    ['efd_contrib_documentos', 'FULL', 'WHOLE_READ'],
    ['efd_contrib_documentos_itens', 'FULL', 'WHOLE_READ'],
    ['lancamentos_contabeis', 'WINDOW', 'REREAD'],
    ['saldos_contabeis', 'FULL', 'WHOLE_READ'],
    ['saldos_contabeis_empresa', 'FULL', 'WHOLE_READ'],
    ['contabilizacao', 'FULL', 'WHOLE_READ'],
    ['plano_contas', 'FULL', 'WHOLE_READ'],
  ],
  'mercado-livre': [],
  gmail: [],
  hubspot: [['negocios', 'FULL', 'WHOLE_READ']],
  'google-agenda': [['eventos', 'CHANGED', 'MARKED status']],
  'conta-azul': [
    ['pessoas', 'FULL', 'WHOLE_READ'],
    ['produtos', 'FULL', 'WHOLE_READ'],
    ['servicos', 'FULL', 'WHOLE_READ'],
    ['vendas', 'FULL', 'WHOLE_READ'],
    ['contas_financeiras', 'FULL', 'WHOLE_READ'],
    ['categorias', 'FULL', 'WHOLE_READ'],
    ['centros_de_custo', 'FULL', 'WHOLE_READ'],
    ['dre', 'FULL', 'WHOLE_READ'],
  ],
}

function deletesOf({ deletes }: TableDeclaration): string {
  if (deletes.kind === 'LISTED') return `LISTED ${deletes.list} ${deletes.key.join(' ')}`
  if (deletes.kind === 'MARKED') return `MARKED ${deletes.column}`
  return deletes.kind
}

test('cada tabela declara como as exclusões saem: o nome, o modo e a regra de cada tabela de cada conector registrado', () => {
  const seen = Object.fromEntries(
    CONNECTORS.map(({ id, tables }) => [
      id,
      (tables?.declared ?? []).map((table) => [table.name, table.mode.kind, deletesOf(table)]),
    ]),
  )
  assert.deepEqual(seen, DELETES)
})
