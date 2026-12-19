// A connector of an invented system, written as an author writes one: on the package's two public
// entries and nothing else. The core's tests use it wherever they need "a connector".
import type { Answered, ProviderAnswer } from '@conexus/connector-sdk'
import {
  CeilingInput,
  clientCredentials,
  DiscoveredTable,
  defineConnector,
  defineOperation,
  defineTables,
  failedBy,
  continued,
  get,
  nativeOf,
  nextLinkOf,
  post,
  Rows,
  SourceTable,
  TableCountInput,
  TablePage,
  TablePageInput,
} from '@conexus/connector-sdk'
import { z } from 'zod'

export const TOKEN_ENDED = 'TOKEN_ENDED'

const Refusal = z.looseObject({ code: z.string(), message: z.string(), details: z.string() })

function located(body: unknown) {
  const refusal = Refusal.safeParse(body)
  return refusal.success
    ? { code: refusal.data.code, message: `${refusal.data.message} ${refusal.data.details}` }
    : { code: null, message: null }
}

/** One reader for every route: an ended token, the provider's refusal, or a body the schema reads. */
function reading<O>(body: z.ZodType<O>) {
  return (answer: ProviderAnswer): Answered<O> => {
    const native = nativeOf(answer, located)
    if (answer.status === 403 && native.code === TOKEN_ENDED)
      return { kind: 'TOKEN_EXPIRED', native }
    if (answer.status !== 200) return failedBy(answer, native)
    const read = body.safeParse(answer.body)
    return read.success ? { kind: 'OK', value: read.data } : { kind: 'UNREADABLE', native }
  }
}

const Listed = z
  .object({
    items: z.array(z.record(z.string(), z.unknown())),
    total: z.int(),
    offset: z.int(),
    limit: z.int(),
  })
  .transform(({ items, total, offset, limit }) =>
    Rows.parse({ linhas: items, temMais: offset + limit < total, total }),
  )

const Page = z.object({
  offset: z.int().min(0),
  limit: z.int().min(1).max(50),
  changedFrom: z.string().optional(),
})

export const lojas = defineOperation({
  id: 'lojas',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lista as lojas.', en: 'Lists the stores.' },
  label: { 'pt-BR': 'Lojas', en: 'Stores' },
  input: z.object({}),
  output: Listed,
  probe: () => ({}),
  request: () => get('/lojas'),
  answer: reading(Listed),
})

const pedidos = defineOperation({
  id: 'pedidos',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: { 'pt-BR': 'Lista os pedidos.', en: 'Lists the orders.' },
  label: { 'pt-BR': 'Pedidos', en: 'Orders' },
  input: Page,
  output: Listed,
  list: {
    paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 50, ceiling: null },
    changed: { input: 'changedFrom', field: 'alterado' },
  },
  probe: (): z.infer<typeof Page> => ({ offset: 0, limit: 5 }),
  request: (input) =>
    get('/pedidos', { offset: input.offset, limit: input.limit, since: input.changedFrom }),
  answer: reading(Listed),
})

/** A list read whose next page is the full URL the provider returns, in the body (Graph's `@odata.nextLink`): `link` carries it back, `continued` sends it as it came. */
const Ledger = z
  .looseObject({
    items: z.array(z.record(z.string(), z.unknown())),
    proxima: z.string().min(1).max(4000).optional(),
  })
  .transform(({ items, proxima }) =>
    Rows.parse({
      linhas: items,
      temMais: proxima !== undefined,
      ...(proxima === undefined ? {} : { seguinte: proxima }),
    }),
  )

const LedgerPage = z.object({
  link: z.string().min(1).max(4000).optional(),
  limit: z.int().min(1).max(10).optional(),
})

export const lancamentos = defineOperation({
  id: 'lancamentos',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista os lançamentos; `link` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the entries; `link` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Lançamentos', en: 'Entries' },
  input: LedgerPage,
  output: Ledger,
  list: { paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 10 }, changed: null },
  probe: (): z.infer<typeof LedgerPage> => ({ limit: 5 }),
  request: (input) => continued(get('/lancamentos', { limit: input.limit }), input.link),
  answer: reading(Ledger),
})

/** The same, with the next page in the `Link` header (RFC 8288), where GitHub puts it. */
const History = z
  .looseObject({ items: z.array(z.record(z.string(), z.unknown())) })
  .transform(({ items }) => Rows.parse({ linhas: items, temMais: null }))

export const historico = defineOperation({
  id: 'historico',
  class: 'read',
  subject: 'vendas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista o histórico; `link` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the history; `link` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Histórico', en: 'History' },
  input: LedgerPage,
  output: History,
  list: { paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 10 }, changed: null },
  probe: (): z.infer<typeof LedgerPage> => ({ limit: 5 }),
  request: (input) => continued(get('/historico', { limit: input.limit }), input.link),
  answer(answer) {
    const read = reading(History)(answer)
    if (read.kind !== 'OK') return read
    const next = nextLinkOf(answer.headers?.link)
    return {
      kind: 'OK',
      value: {
        ...read.value,
        temMais: next !== undefined,
        ...(next === undefined ? {} : { seguinte: next }),
      },
    }
  },
})

const Written = z.object({ id: z.int() })

export const lancarPedido = defineOperation({
  id: 'lancarPedido',
  class: 'write',
  subject: 'vendas',
  idempotent: false,
  summary: { 'pt-BR': 'Lança um pedido.', en: 'Places an order.' },
  label: { 'pt-BR': 'Lançar pedido', en: 'Place order' },
  input: z.object({ loja: z.int(), produto: z.int() }),
  output: Written,
  fixed: ['loja'],
  uncertain: () => false,
  idOf: (value) => String(value.id),
  probe: () => ({ loja: 1, produto: 7 }),
  request: (input) => post('/pedidos', input),
  answer: reading(Written),
})

const Dictionary = z.object({ tables: z.array(DiscoveredTable) })
const Months = z.object({ months: z.array(z.string()) })
const Ceiling = z.object({ value: z.string().nullable() })

const discover = defineOperation({
  id: 'dicionario',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lê o dicionário.', en: 'Reads the dictionary.' },
  label: { 'pt-BR': 'Dicionário', en: 'Dictionary' },
  input: z.object({ tables: z.array(SourceTable) }),
  output: Dictionary,
  probe: () => null,
  request: (input) => post('/dicionario', input),
  answer: reading(Dictionary),
})

const months = defineOperation({
  id: 'meses',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Conta os meses.', en: 'Counts the months.' },
  label: { 'pt-BR': 'Meses', en: 'Months' },
  input: z.object({ table: SourceTable, column: z.string() }),
  output: Months,
  probe: () => null,
  request: (input) => post('/meses', input),
  answer: reading(Months),
})

const ceiling = defineOperation({
  id: 'teto',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lê o teto.', en: 'Reads the ceiling.' },
  label: { 'pt-BR': 'Teto', en: 'Ceiling' },
  input: CeilingInput,
  output: Ceiling,
  probe: () => null,
  request: (input) => post('/teto', input),
  answer: reading(Ceiling),
})

const readTable = defineOperation({
  id: 'pagina',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: { 'pt-BR': 'Lê uma página de uma tabela.', en: 'Reads a page of a table.' },
  label: { 'pt-BR': 'Página', en: 'Page' },
  input: TablePageInput,
  output: TablePage,
  probe: () => null,
  request: (input) => post('/pagina', input),
  answer: reading(TablePage),
})

const Count = z.object({ rows: z.int().min(0) })

const count = defineOperation({
  id: 'contagem',
  class: 'read',
  subject: 'cadastros',
  idempotent: true,
  summary: {
    'pt-BR': 'Conta as linhas que uma página pede.',
    en: 'Counts the rows a page asks for.',
  },
  label: { 'pt-BR': 'Contagem', en: 'Count' },
  input: TableCountInput,
  output: Count,
  probe: () => null,
  request: (input) => post('/contagem', input),
  answer: reading(Count),
})

const KEPT = { history: false, columns: { kind: 'DISCOVERED', exclude: [] } } as const

const tables = defineTables({
  discover: { operation: discover, tables: 5 },
  months,
  ceiling,
  readTable: { operation: readTable, page: { rows: 100, bytes: 1_048_576 }, keys: 100, count },
  declared: [
    {
      ...KEPT,
      name: 'notas',
      label: { 'pt-BR': 'Notas', en: 'Invoices' },
      description: { 'pt-BR': 'O cabeçalho de cada nota.', en: 'The header of each invoice.' },
      group: 'vendas',
      source: { kind: 'TABLE', table: 'NOTAS' },
      key: ['NUNOTA'],
      mode: { kind: 'CHANGED', column: 'ALTERADO', registry: false },
      deletes: { kind: 'WHOLE_READ' },
      treated: {
        description: { 'pt-BR': 'Notas.', en: 'The invoices.' },
        columns: [{ column: 'nunota', as: 'nota', cast: 'KEEP' }],
      },
    },
    {
      // The double's dictionary has no such table: a company may lack one the connector declares.
      ...KEPT,
      name: 'financeiro',
      label: { 'pt-BR': 'Financeiro', en: 'Financials' },
      description: { 'pt-BR': 'Os títulos.', en: 'The bills.' },
      group: 'vendas',
      source: { kind: 'TABLE', table: 'TITULOS' },
      key: ['NUFIN'],
      mode: { kind: 'FULL' },
      deletes: { kind: 'WHOLE_READ' },
    },
  ],
})

export const armazem = defineConnector({
  id: 'armazem',
  name: 'Armazém',
  version: '1.0.0',
  origin: 'https://armazem.test',
  auth: clientCredentials({
    credentialClass: 'SHAREABLE',
    fields: {
      clientId: {
        label: { 'pt-BR': 'Client ID', en: 'Client ID' },
        maxLength: 200,
        help: {
          text: { 'pt-BR': 'Na área do desenvolvedor.', en: 'In the developer area.' },
          url: 'https://armazem.test/chaves',
        },
        visible: true,
      },
      clientSecret: {
        label: { 'pt-BR': 'Client Secret', en: 'Client Secret' },
        maxLength: 200,
        help: {
          text: { 'pt-BR': 'Na área do desenvolvedor.', en: 'In the developer area.' },
          url: 'https://armazem.test/chaves',
        },
        visible: false,
      },
      appKey: {
        label: { 'pt-BR': 'Chave do aplicativo', en: 'Application key' },
        maxLength: 200,
        help: {
          text: { 'pt-BR': 'Na tela de integrações.', en: 'On the integrations screen.' },
          url: 'https://armazem.test/integracoes',
        },
        visible: false,
      },
    },
    token: {
      path: '/token',
      form: {
        client_id: { field: 'clientId' },
        client_secret: { field: 'clientSecret' },
        grant_type: { value: 'client_credentials' },
      },
      headers: { 'X-App-Key': { field: 'appKey' } },
    },
    logout: { path: '/logout', query: {}, body: {}, ended: z.object({ ended: z.literal(true) }) },
    answer: z
      .object({ access_token: z.string().min(1), expires_in: z.int().positive() })
      .transform((token) => ({
        accessToken: token.access_token,
        expiresInSeconds: token.expires_in,
      })),
  }),
  account: { kind: 'none' },
  category: { 'pt-BR': 'Gestão', en: 'Management' },
  summary: { 'pt-BR': 'Um sistema inventado de vendas.', en: 'An invented sales system.' },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
  numbers: 'DOUBLE',
  perProject: 'one',
  subjects: {
    cadastros: { 'pt-BR': 'Cadastros', en: 'Records' },
    vendas: { 'pt-BR': 'Vendas', en: 'Sales' },
  },
  operations: [lojas, pedidos, lancamentos, historico],
  writes: [lancarPedido],
  refusals: [
    {
      operation: lancarPedido.id,
      status: 400,
      body: { code: 'E1', message: 'Pedido recusado.', details: 'O produto [999] não existe.' },
      kind: 'REFUSED',
    },
  ],
  check: lojas,
  callLimit: { countedBy: 'ACCOUNT' },
  skill: {
    written: {
      content: '---\nname: conexus-armazem\ndescription: O sistema inventado.\n---\n# Armazém\n',
      references: {},
    },
  },
  tables,
})
