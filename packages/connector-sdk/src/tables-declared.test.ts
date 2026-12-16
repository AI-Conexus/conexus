import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  defineConnector,
  defineOperation,
  defineTables,
  ParentsCountInput,
  ParentsInput,
} from '@conexus/connector-sdk'
import { ZodError, z } from 'zod'
import { armazem } from './test-connector.ts'

type Declared = Parameters<typeof defineTables>[0]['declared'][number]

const BASE: Declared = {
  name: 'teste',
  label: { 'pt-BR': 'Teste', en: 'Test' },
  description: { 'pt-BR': 'Uma tabela de teste.', en: 'A test table.' },
  group: 'vendas',
  source: { kind: 'TABLE', table: 'TESTE' },
  key: ['NUNOTA'],
  mode: { kind: 'CHANGED', column: 'ALTERADO', registry: false },
  deletes: { kind: 'WHOLE_READ' },
  history: false,
  columns: {
    kind: 'DECLARED',
    columns: [
      { name: 'NUNOTA', type: 'bigint', description: null, path: 'NUNOTA' },
      { name: 'ALTERADO', type: 'timestamp', description: null, path: 'ALTERADO' },
      { name: 'TIPMOV', type: 'text', description: null, path: 'TIPMOV' },
    ],
  },
}

const CHILD: NonNullable<Declared['childOf']> = {
  column: 'NUNOTA',
  parents: {
    operation: defineOperation({
      id: 'pais',
      class: 'read' as const,
      subject: 'vendas',
      idempotent: true,
      summary: { 'pt-BR': 'Os pais que mudaram.', en: 'The parents that changed.' },
      label: { 'pt-BR': 'Pais', en: 'Parents' },
      input: ParentsInput,
      output: z.object({ keys: z.array(z.string()) }),
      probe: () => ({ since: '2026-01-01', after: null, limit: 1 }),
      request: () => ({ method: 'GET', path: '/pais', query: {}, body: undefined }),
      answer: () => ({ kind: 'OK', value: { keys: [] } }),
    }),
    count: defineOperation({
      id: 'contarPais',
      class: 'read' as const,
      subject: 'vendas',
      idempotent: true,
      summary: { 'pt-BR': 'Conta os pais que mudaram.', en: 'Counts the parents that changed.' },
      label: { 'pt-BR': 'Contagem dos pais', en: 'Parent count' },
      input: ParentsCountInput,
      output: z.object({ rows: z.int() }),
      probe: () => ({ since: '2026-01-01', after: null }),
      request: () => ({ method: 'GET', path: '/pais', query: {}, body: undefined }),
      answer: () => ({ kind: 'OK', value: { rows: 0 } }),
    }),
  },
}

function withTables(
  declared: readonly Declared[],
  a: { discover?: boolean; ceiling?: boolean; id?: string } = {},
) {
  const { id: _id, tables, ...rest } = armazem
  const hooks = {
    ...(a.discover === false ? {} : { discover: tables?.discover }),
    ...(a.ceiling === false ? {} : { ceiling: tables?.ceiling }),
    months: tables?.months,
    readTable: tables?.readTable,
  }
  const kept = tables?.declared ?? []
  return defineConnector({
    ...rest,
    id: a.id ?? 'armazem',
    tables: { ...hooks, declared: [...kept, ...defineTables({ declared }).declared] },
  })
}

/** Each declaration the conformance refuses (criterion 10), with the refusal it gives. */
const REFUSED: [string, () => unknown, RegExp | typeof ZodError][] = [
  [
    'dois nomes sugeridos iguais',
    () => withTables([BASE, { ...BASE, source: { kind: 'TABLE', table: 'OUTRA' } }]),
    /suggests one lake name twice/,
  ],
  ['um nome fora do padrão', () => withTables([{ ...BASE, name: 'Notas' }]), ZodError],
  ['um nome acima de 40', () => withTables([{ ...BASE, name: 'n'.repeat(41) }]), ZodError],
  [
    'a mesma origem duas vezes com uma coluna que não é da chave',
    () => withTables([BASE, { ...BASE, name: 'teste_dois' }]),
    /read twice with ALTERADO/,
  ],
  [
    'uma chave fora das colunas',
    () => withTables([{ ...BASE, key: ['CODEMP'] }]),
    /names CODEMP, not one of its columns/,
  ],
  [
    'uma coluna de alteração fora das colunas',
    () => withTables([{ ...BASE, mode: { kind: 'CHANGED', column: 'DHALTER', registry: true } }]),
    /names DHALTER/,
  ],
  [
    'uma coluna de janela fora das colunas',
    () =>
      withTables([
        {
          ...BASE,
          mode: { kind: 'WINDOW', column: 'DTREF', step: 'MONTH', reread: 2 },
          deletes: { kind: 'REREAD' },
        },
      ]),
    /names DTREF/,
  ],
  [
    'uma janela sem coluna de data',
    () =>
      withTables([
        {
          ...BASE,
          mode: { kind: 'WINDOW', column: 'TIPMOV', step: 'MONTH', reread: 2 },
          deletes: { kind: 'REREAD' },
        },
      ]),
    /windows by TIPMOV, which is no date/,
  ],
  [
    'colunas descobertas sem o gancho',
    () =>
      withTables([{ ...BASE, columns: { kind: 'DISCOVERED', exclude: [] } }], {
        discover: false,
      }),
    /discovers its columns, and armazem has no discovery/,
  ],
  [
    'uma tabela só do que mudou de uma fonte sem o teto',
    () => withTables([BASE], { ceiling: false }),
    /follows ALTERADO, and armazem asks no ceiling/,
  ],
  [
    'uma filha que não é lida pelo que mudou',
    () => withTables([{ ...BASE, mode: { kind: 'FULL' }, childOf: CHILD }]),
    /is a child, and no source table read by change/,
  ],
  [
    'uma filha pela coluna que não é a primeira da chave',
    () => withTables([{ ...BASE, childOf: { ...CHILD, column: 'TIPMOV' } }]),
    /is a child by TIPMOV, not its first key column/,
  ],
  [
    'um filtro por chaves que não nomeia chave nenhuma',
    () =>
      defineConnector({
        ...armazem,
        tables: {
          ...(armazem.tables ?? assert.fail()),
          readTable: { ...(armazem.tables?.readTable ?? assert.fail()), keys: 0 },
        },
      }),
    /A filter by keys names keys/,
  ],
  [
    'uma descoberta que não pede tabela',
    () =>
      defineConnector({
        ...armazem,
        tables: {
          ...(armazem.tables ?? assert.fail()),
          discover: { ...(armazem.tables?.discover ?? assert.fail()), tables: 0 },
        },
      }),
    /A discovery asks tables/,
  ],
  [
    'uma tabela de operação sem colunas declaradas',
    () =>
      withTables([
        {
          ...BASE,
          source: { kind: 'OPERATION', operation: 'pedidos', input: {} },
          columns: { kind: 'DISCOVERED', exclude: [] },
        },
      ]),
    /reads an operation, so it declares its columns/,
  ],
  [
    'uma tabela de operação com nenhuma coluna',
    () => withTables([{ ...BASE, columns: { kind: 'DECLARED', columns: [] } }]),
    /declares no column/,
  ],
  [
    'um grupo que não é assunto',
    () => withTables([{ ...BASE, group: 'rh' }]),
    /grouped under rh, no subject/,
  ],
  [
    'uma coluna do motor',
    () =>
      withTables([
        {
          ...BASE,
          columns: {
            kind: 'DECLARED',
            columns: [
              { name: '_sdc_extracted_at', type: 'timestamp', description: null, path: 'x' },
            ],
          },
        },
      ]),
    /starts with "_", which the engine owns/,
  ],
  [
    'um prefixo acima de 21',
    () => withTables([BASE], { id: 'conector-de-nome-comprido' }),
    /prefix of conector-de-nome-comprido passes 21/,
  ],
]

test('a declaração por tabela: a conformidade recusa o que não se lê, e aceita a boa', () => {
  assert.doesNotThrow(() => withTables([BASE]))
  for (const [what, define, refusal] of REFUSED) assert.throws(define, refusal, what)
})

test('o modo e as exclusões: cada modo aceita só o que o motor faz com ele, e recusa o resto ao importar', () => {
  const window = { kind: 'WINDOW', column: 'ALTERADO', step: 'MONTH', reread: 2 } as const
  const modes = {
    FULL: { kind: 'FULL' },
    WINDOW: window,
    CHANGED: { kind: 'CHANGED', column: 'ALTERADO', registry: false },
  } as const
  const ways = {
    WHOLE_READ: { kind: 'WHOLE_READ' },
    REREAD: { kind: 'REREAD' },
    LISTED: { kind: 'LISTED', list: 'teste_lista', key: ['NUNOTA'] },
    MARKED: { kind: 'MARKED', column: 'TIPMOV' },
  } as const
  const list: Declared = { ...BASE, name: 'teste_lista', source: { kind: 'TABLE', table: 'EXC' } }
  function imported(mode: keyof typeof modes, way: keyof typeof ways) {
    return () => withTables([{ ...BASE, mode: modes[mode], deletes: ways[way] }, list])
  }
  const accepted = [
    ['FULL', 'WHOLE_READ'],
    ['WINDOW', 'REREAD'],
    ['CHANGED', 'WHOLE_READ'],
    ['CHANGED', 'LISTED'],
    ['CHANGED', 'MARKED'],
  ] as const
  const refused = [
    ['FULL', 'REREAD'],
    ['FULL', 'LISTED'],
    ['FULL', 'MARKED'],
    ['WINDOW', 'WHOLE_READ'],
    ['WINDOW', 'LISTED'],
    ['WINDOW', 'MARKED'],
    ['CHANGED', 'REREAD'],
  ] as const
  for (const [mode, way] of accepted) assert.doesNotThrow(imported(mode, way), `${mode} ${way}`)
  for (const [mode, way] of refused)
    assert.throws(
      imported(mode, way),
      new RegExp(`^Error: teste is read ${mode}, and ${way} is no way its deleted rows leave$`),
      `${mode} ${way}`,
    )
})

test('a marca é uma coluna: a tabela de colunas declaradas recusa a marca numa coluna que não é dela', () => {
  assert.doesNotThrow(() =>
    withTables([{ ...BASE, deletes: { kind: 'MARKED', column: 'TIPMOV' } }]),
  )
  assert.throws(
    () => withTables([{ ...BASE, deletes: { kind: 'MARKED', column: 'CANCELADO' } }]),
    /teste is marked deleted in CANCELADO, not one of its columns/,
  )
})

test('os textos da tabela: um idioma vazio é recusado com a tabela e o campo', () => {
  const noEnglish = { ...BASE, description: { 'pt-BR': 'Uma tabela.', en: '' } }
  assert.throws(() => withTables([noEnglish]), /armazem\.teste: description\.en/)
  const column = {
    name: 'NUNOTA',
    type: 'bigint' as const,
    description: { 'pt-BR': '', en: 'The number.' },
    path: 'NUNOTA',
  }
  const blank = { ...BASE, columns: { kind: 'DECLARED' as const, columns: [column] } }
  assert.throws(() => withTables([blank]), /armazem\.teste: columns\.NUNOTA\.description\.pt-BR/)
  const label = { ...BASE, label: { 'pt-BR': 'Teste', en: ' ' } }
  assert.throws(() => withTables([label]), /armazem\.teste: label\.en/)
  const mold = { description: { 'pt-BR': 'Um molde.', en: '' }, columns: [] }
  assert.throws(
    () => withTables([{ ...BASE, treated: mold }]),
    /armazem\.teste: treated\.description\.en/,
  )
})

test('a classe da credencial: um login sem a classe é recusado', () => {
  const { id: _id, auth, ...rest } = armazem
  const { credentialClass: _class, ...unclassed } = auth
  const without = { ...rest, id: 'armazem', auth: { ...unclassed, credentialClass: undefined } }
  assert.throws(() => defineConnector(Object(without)), /credentialClass|Invalid/)
})

/** A declaration that reaches `defineConnector` without `defineTables`, as JSON or `as` does. */
function imported(declared: readonly unknown[]) {
  const { id: _id, tables, ...rest } = armazem
  return () =>
    defineConnector({
      ...rest,
      id: 'armazem',
      tables: { ...tables, declared: [...(tables?.declared ?? []), ...declared] } as never,
    })
}

test('a declaração que não passa por defineTables recusa o deletes mal feito, com a tabela', () => {
  const branded = defineTables({ declared: [BASE] }).declared[0]
  const { deletes: _deletes, ...without } = branded as unknown as Record<string, unknown>
  assert.throws(imported([without]), /^Error: teste declares no way its deleted rows leave$/)
  assert.throws(
    imported([{ ...branded, deletes: { kind: 'SOFT' } }]),
    /^Error: teste declares no way its deleted rows leave$/,
  )
  assert.throws(
    imported([{ ...branded, deletes: { kind: 'LISTED', list: 'fantasma', key: ['NUNOTA'] } }]),
    /^Error: fantasma removes from teste, not declared$/,
  )
  assert.doesNotThrow(imported([branded]))
})
