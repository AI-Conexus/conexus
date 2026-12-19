// An invented system whose list is read in windows on its first read, and its double, written as
// an author writes one: the tap's tests of the kit's windows read it through the testing entry.
import type { Answered, ProviderAnswer } from '@conexus/connector-sdk'
import {
  clientCredentials,
  defineConnector,
  defineOperation,
  defineTables,
  failedBy,
  get,
  Instant,
  locateOf,
  nativeOf,
  Rows,
} from '@conexus/connector-sdk'
import { z } from 'zod'

const DAY_MS = 24 * 60 * 60_000
const PAGE_ROWS = 10

const Listed = z
  .object({ items: z.array(z.record(z.string(), z.unknown())), next: z.string().optional() })
  .transform(({ items, next }) =>
    Rows.parse({ linhas: items, temMais: next !== undefined, seguinte: next }),
  )

const Asked = z.object({
  pageToken: z.string().optional(),
  maxResults: z.int().min(1).max(PAGE_ROWS),
  after: Instant.optional(),
  before: Instant.optional(),
})

function reading(answer: ProviderAnswer): Answered<z.infer<typeof Listed>> {
  const native = nativeOf(answer, locateOf)
  if (answer.status !== 200) return failedBy(answer, native)
  const read = Listed.safeParse(answer.body)
  return read.success ? { kind: 'OK', value: read.data } : { kind: 'UNREADABLE', native }
}

const itens = defineOperation({
  id: 'itens',
  class: 'read',
  subject: 'itens',
  idempotent: true,
  summary: { 'pt-BR': 'Lista os itens.', en: 'Lists the items.' },
  label: { 'pt-BR': 'Itens', en: 'Items' },
  input: Asked,
  output: Listed,
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'pageToken',
      limit: 'maxResults',
      max: PAGE_ROWS,
      start: {},
      ttlMs: DAY_MS,
    },
    changed: { input: 'after', field: 'alterado' },
    window: { before: 'before', days: 30, origin: '2004-04-01T00:00:00Z' },
  },
  probe: (): z.infer<typeof Asked> => ({ maxResults: PAGE_ROWS }),
  request: (input) =>
    get('/itens', {
      pageToken: input.pageToken,
      maxResults: input.maxResults,
      after: input.after,
      before: input.before,
    }),
  answer: reading,
})

const Item = z
  .object({ item: z.record(z.string(), z.unknown()) })
  .transform(({ item }) => Rows.parse({ linhas: [item], temMais: false }))

/** One item whole, by the key the list gives: the detail of the `detalhes` table. */
const item = defineOperation({
  id: 'item',
  class: 'read',
  subject: 'itens',
  idempotent: true,
  summary: { 'pt-BR': 'Lê um item inteiro.', en: 'Reads one whole item.' },
  label: { 'pt-BR': 'Item', en: 'Item' },
  input: z.object({ id: z.string().regex(/^i\d+$/) }),
  output: Item,
  from: ['itens'],
  probe: (earlier) => {
    const listed = Rows.safeParse(earlier.get(itens.id))
    const id = listed.success ? listed.data.linhas[0]?.id : undefined
    return typeof id === 'string' ? { id } : null
  },
  request: (input) => get(`/itens/${input.id}`),
  answer: (answer) => {
    const native = nativeOf(answer, locateOf)
    if (answer.status !== 200) return failedBy(answer, native)
    const read = Item.safeParse(answer.body)
    return read.success ? { kind: 'OK', value: read.data } : { kind: 'UNREADABLE', native }
  },
})

const field = {
  label: { 'pt-BR': 'Chave', en: 'Key' },
  maxLength: 40,
  help: {
    text: { 'pt-BR': 'A chave.', en: 'The key.' },
    url: 'https://janelas.test/chave' as const,
  },
  visible: false,
}

export const WINDOWED = defineConnector({
  id: 'janelas',
  name: 'Janelas',
  version: '1.0.0',
  origin: 'https://janelas.test',
  auth: clientCredentials({
    credentialClass: 'SHAREABLE',
    fields: { key: field },
    token: { path: '/token', form: { key: { field: 'key' } }, headers: {} },
    answer: z.object({ access_token: z.string(), expires_in: z.int() }).transform((token) => ({
      accessToken: token.access_token,
      expiresInSeconds: token.expires_in,
    })),
  }),
  account: { kind: 'none' },
  category: { 'pt-BR': 'Teste', en: 'Test' },
  summary: { 'pt-BR': 'Um sistema inventado.', en: 'An invented system.' },
  logo: '',
  perProject: 'one',
  subjects: { itens: { 'pt-BR': 'Itens', en: 'Items' } },
  operations: [itens, item],
  callLimit: { countedBy: 'ACCOUNT' },
  check: itens,
  numbers: 'DOUBLE',
  skill: { written: { content: '---\nname: janelas\n---\nitens', references: {} } },
  tables: defineTables({
    declared: [
      {
        name: 'itens',
        label: { 'pt-BR': 'Itens', en: 'Items' },
        description: { 'pt-BR': 'Cada item.', en: 'Each item.' },
        group: 'itens',
        source: { kind: 'OPERATION', operation: 'itens', input: {} },
        key: ['id'],
        mode: { kind: 'CHANGED', column: 'alterado', registry: false },
        history: false,
        deletes: { kind: 'WHOLE_READ' },
        columns: {
          kind: 'DECLARED',
          columns: [
            { name: 'id', type: 'text', description: null, path: 'id' },
            { name: 'alterado', type: 'timestamp', description: null, path: 'alterado' },
          ],
        },
      },
      {
        name: 'detalhes',
        label: { 'pt-BR': 'Detalhes', en: 'Details' },
        description: { 'pt-BR': 'Cada item inteiro.', en: 'Each whole item.' },
        group: 'itens',
        source: {
          kind: 'OPERATION',
          operation: 'itens',
          input: {},
          detail: { operation: item, input: 'id', field: 'id', skips: [404] },
        },
        key: ['id'],
        mode: { kind: 'FULL' },
        history: false,
        deletes: { kind: 'WHOLE_READ' },
        columns: {
          kind: 'DECLARED',
          columns: [
            { name: 'id', type: 'text', description: null, path: 'id' },
            { name: 'peso', type: 'bigint', description: null, path: 'peso' },
          ],
        },
      },
    ],
  }),
})

export type WindowedAsk = Readonly<{
  after: string | null
  before: string | null
  pageToken: string | null
}>

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}

/**
 * The double: one item a day for the `days` days before `now`, the list by `after` and `before`,
 * paged by an offset in `pageToken`; each item whole at `/itens/<id>`. Each list call is noted in
 * `asked` and each item read in `details`; what `answer` or `detail` gives for a call is sent
 * instead: a refused page marker, a 429, a refused item. `ids` lists other keys after the items.
 */
export function windowedFake(a: Readonly<{ now: number; days: number }>) {
  const items = Array.from({ length: a.days }, (_, at) => ({
    id: `i${at}`,
    alterado: new Date(a.now - (a.days - at) * DAY_MS).toISOString(),
  }))
  const asked: WindowedAsk[] = []
  const details: string[] = []
  const switches: {
    answer: (ask: WindowedAsk) => Response | null
    detail: (id: string) => Response | null
    ids: readonly string[]
  } = { answer: () => null, detail: () => null, ids: [] }
  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/token') return json({ access_token: 'token', expires_in: 3600 })
    const id = /^\/itens\/([^/]+)$/.exec(url.pathname)?.[1]
    if (id !== undefined) {
      details.push(id)
      const at = items.findIndex((each) => each.id === id)
      const whole = at === -1 ? null : { ...items[at], peso: at }
      return switches.detail(id) ?? (whole === null ? json({}, 404) : json({ item: whole }))
    }
    if (url.pathname !== '/itens') return json({ message: 'No route.' }, 404)
    const query = url.searchParams
    const ask = {
      after: query.get('after'),
      before: query.get('before'),
      pageToken: query.get('pageToken'),
    }
    asked.push(ask)
    const instead = switches.answer(ask)
    if (instead !== null) return instead
    const held = [
      ...items.filter(
        ({ alterado }) =>
          (ask.after === null || alterado >= ask.after) &&
          (ask.before === null || alterado < ask.before),
      ),
      ...switches.ids.map((other) => ({ id: other, alterado: '' })),
    ]
    const offset = Number(ask.pageToken ?? 0)
    const limit = Number(query.get('maxResults'))
    const next = offset + limit < held.length ? String(offset + limit) : undefined
    return json({
      items: held.slice(offset, offset + limit),
      ...(next === undefined ? {} : { next }),
    })
  }
  return { credential: { key: 'invented-key' }, handle, asked, details, switches }
}
