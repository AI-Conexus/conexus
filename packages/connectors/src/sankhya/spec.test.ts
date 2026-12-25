import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { before, describe, it } from 'node:test'
import type { Operation, OperationId, ProviderRequest } from '@conexus/connector-sdk'
import { readToken, requestOf, tokenRequest, toRequest } from '@conexus/connector-sdk'
import { fetchText, SENT_AT } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { sankhya } from './definition.ts'
import { sankhyaFake } from './fake.ts'
import { downloadSpec, fieldsOf, LoginAsked, SITE, SiteDown, Spec } from './spec-source.ts'

// The documentation is Sankhya's ("Licença Sankhya") and the repository is public, so none of it is
// kept here. The check reads it when it runs: SANKHYA_SPEC names a file or an address of the cut
// (`node packages/connectors/scripts/sankhya-spec.ts <file>` writes one), and SANKHYA_SPEC_ONLINE=1
// downloads the public pages (CI's own job). With neither, the check is skipped.

const SKIP =
  'opt-in: sem SANKHYA_SPEC nem SANKHYA_SPEC_ONLINE: a conferência com a documentação não rodou'
const LOGIN = 'a documentação do Sankhya pede login: nada foi conferido'
const DOWN = 'a documentação do Sankhya está fora do ar: nada foi conferido'

async function readSpec(): Promise<Spec | null> {
  // biome-ignore lint/style/noProcessEnv: a switch of this one check, not the app's configuration
  const given = process.env.SANKHYA_SPEC
  if (given) {
    const text = /^https?:\/\//.test(given) ? await fetchText(given) : readFileSync(given, 'utf8')
    return Spec.parse(JSON.parse(text))
  }
  // biome-ignore lint/style/noProcessEnv: a switch of this one check, not the app's configuration
  return process.env.SANKHYA_SPEC_ONLINE === '1' ? downloadSpec() : null
}

/**
 * The failures to read that do not block, warned about with nothing checked: a login asked for, and,
 * only where an outage warns (the Publish), a site that does not answer.
 */
async function unlessThirdParty(read: () => Promise<Spec | null>, outageWarns: boolean) {
  try {
    return { spec: await read(), warning: null }
  } catch (error) {
    if (error instanceof LoginAsked) return { spec: null, warning: LOGIN }
    if (outageWarns && error instanceof SiteDown) return { spec: null, warning: DOWN }
    throw error
  }
}

/** `queried` is every key of the input that `request` puts in the query, not only the ones the probe sends; `bodied`, every field of a write's input as a dotted path. */
type Sample = { id: OperationId; request: ProviderRequest; queried: string[]; bodied: string[] }

/** The routes the documentation has and the kit has no operation for yet: cancelling an order comes later, as one more write. */
const NOT_BUILT = ['POST /v1/vendas/pedidos/{codigoPedido}/cancela']

/** The route of a request: a literal path before one with `{param}`, a parameter standing for one segment. */
function routeOf(spec: Spec, request: ProviderRequest) {
  const entries = Object.entries(spec.routes).filter(([key]) =>
    key.startsWith(`${request.method} `),
  )
  const segments = request.path.split('/')
  const matching = entries.filter(([key]) => {
    const parts = key.slice(request.method.length + 1).split('/')
    return (
      parts.length === segments.length &&
      parts.every((part, index) => part.startsWith('{') || part === segments[index])
    )
  })
  return matching.find(([key]) => !key.includes('{')) ?? matching[0]
}

/**
 * What the documentation says is wrong with one request. Its 200 schema is not checked: the real
 * gateway answers in other shapes (another list key, numbers as text, one object for a list of one;
 * measured 2026-10-30), and the double follows the gateway.
 */
function problemsOf(spec: Spec, sample: Sample): string[] {
  const found = routeOf(spec, sample.request)
  if (!found)
    return [
      `${sample.id}: ${sample.request.method} ${sample.request.path} is not a documented route`,
    ]
  const [key, route] = found
  const problems = [...new Set([...Object.keys(sample.request.query), ...sample.queried])]
    .filter((name) => !route.query.includes(name))
    .map((name) => `${sample.id}: ${key} declares no query parameter ${name}`)
  const fields = sample.bodied
    .filter((name) => !route.body.includes(name))
    .map((name) => `${sample.id}: ${key} declares no body field ${name}`)
  return [...problems, ...fields]
}

/** Fields of a write's input that the kit moves before sending, so they are no field of the body: the order's place goes into each item. */
const MOVED = new Set(['lancarPedido:codigoLocalEstoque'])

/** Every key of a JSON body as a dotted path, a list's keys under the list's name. */
function pathsOf(body: unknown, prefix = ''): string[] {
  if (Array.isArray(body)) return body.flatMap((item) => pathsOf(item, prefix))
  const object = z.record(z.string(), z.unknown()).safeParse(body)
  if (!object.success) return []
  return Object.entries(object.data).flatMap(([name, value]) => [
    `${prefix}${name}`,
    ...pathsOf(value, `${prefix}${name}.`),
  ])
}

/** The keys of an operation's input that its request sends in the query, each tried on its own beside the probe's input. */
function queriedKeys(operation: Operation<unknown, unknown>, probe: unknown): string[] {
  const names = Object.keys(z.toJSONSchema(operation.input, { io: 'input' }).properties ?? {})
  return names.filter(
    (name) =>
      name in
      operation.request({ ...z.looseObject({}).parse(probe), [name]: '1' }, { ref: null }, SENT_AT)
        .query,
  )
}

/** The probes in order, as the conformance runs them, against the fake. */
async function samples(): Promise<Sample[]> {
  const fake = sankhyaFake()
  const login = await fake.handle(
    toRequest(sankhya, tokenRequest(sankhya.auth, fake.credential), null),
  )
  const token = readToken(sankhya.auth, { status: login.status, body: await login.json() })
  assert.equal(token.kind, 'OK')
  if (token.kind !== 'OK') return []
  const earlier = new Map<OperationId, unknown>()
  const out: Sample[] = []
  for (const operation of sankhya.operations) {
    const input = operation.probe(earlier)
    assert.notEqual(input, null, operation.id)
    const request = requestOf(operation, input, { ref: null }, SENT_AT)
    // The searches go through the gateway's DbExplorer, which the documentation of the REST routes does not describe.
    if (request.method !== 'GET') continue
    const response = await fake.handle(toRequest(sankhya, request, token.accessToken))
    const body = z.unknown().parse(await response.json())
    const answered = operation.answer({ status: response.status, body })
    if (answered.kind === 'OK') earlier.set(operation.id, answered.value)
    out.push({ id: operation.id, request, queried: queriedKeys(operation, input), bodied: [] })
  }
  // A write is never sent: its request is built from its probe, and its input is held to the page.
  for (const operation of sankhya.writes ?? []) {
    const input = operation.probe(new Map())
    assert.notEqual(input, null, operation.id)
    const request = requestOf(operation, input, { ref: null }, SENT_AT)
    const declared = fieldsOf(z.toJSONSchema(operation.input, { io: 'input' })).filter(
      (name) => !MOVED.has(`${operation.id}:${name}`),
    )
    const bodied = [...new Set([...declared, ...pathsOf(request.body)])]
    out.push({ id: operation.id, request, queried: [], bodied })
  }
  return out
}

describe('a documentação do Sankhya', () => {
  // Read once for the whole file (the online source takes a minute); a failed read fails the hook.
  let loaded: Spec | null = null
  let skipped = SKIP
  before(async () => {
    // biome-ignore lint/style/noProcessEnv: a switch of this one check, not the app's configuration
    const outageWarns = process.env.SANKHYA_OUTAGE_WARNS === 'true'
    const { spec, warning } = await unlessThirdParty(readSpec, outageWarns)
    loaded = spec
    if (!warning) return
    skipped = `opt-in: ${warning}`
    // A GitHub workflow command: `test:docs` runs without process isolation so this line reaches the job's log.
    process.stdout.write(`::warning::${warning}\n`)
  })

  it('baixou', (t) => {
    const spec = loaded
    if (!spec) return t.skip(skipped)
    assert.ok(Object.keys(spec.routes).length > 0, `a documentação do Sankhya não baixou (${SITE})`)
  })

  it('cada leitura confere com a documentação do Sankhya', async (t) => {
    const spec = loaded
    if (!spec) return t.skip(skipped)
    const all = await samples()
    assert.deepEqual(
      all.flatMap((sample) => problemsOf(spec, sample)),
      [],
    )
    const used = new Set(all.flatMap((sample) => routeOf(spec, sample.request)?.[0] ?? []))
    assert.deepEqual(
      Object.keys(spec.routes).filter((key) => !used.has(key) && !NOT_BUILT.includes(key)),
      [],
      'rota sem operação',
    )
  })

  it('recusa a rota que não existe e o filtro que a rota não declara', async (t) => {
    const spec = loaded
    if (!spec) return t.skip(skipped)
    const all = await samples()
    const clientes = all.find((sample) => sample.id === 'clientes')
    assert.ok(clientes)
    const moved = { ...clientes.request, path: '/v1/parceiros/clientes-x' as const }
    assert.equal(problemsOf(spec, { ...clientes, request: moved }).length, 1)
    const extra = { ...clientes.request, query: { ...clientes.request.query, bogus: '1' } }
    assert.equal(problemsOf(spec, { ...clientes, request: extra }).length, 1)
    assert.equal(problemsOf(spec, { ...clientes, queried: ['dataInicio'] }).length, 1)
  })
})

describe('o download da documentação do Sankhya, sem rede', () => {
  const block = JSON.stringify({
    paths: { '/v1/exemplo': { get: { parameters: [{ name: 'page', in: 'query' }] } } },
  })
  const good = `# OpenAPI definition\n\`\`\`json\n${block}\n\`\`\``

  function answering(t: TestContext, url: string, body: string, status = 200) {
    t.mock.method(globalThis, 'fetch', async () =>
      Object.defineProperty(new Response(body, { status }), 'url', { value: url }),
    )
  }

  function read(outageWarns = false) {
    return unlessThirdParty(() => downloadSpec(['exemplo']), outageWarns)
  }

  function failing(t: TestContext, error: Error) {
    t.mock.method(globalThis, 'fetch', async () => {
      throw error
    })
  }

  it('lê a página boa', async (t) => {
    answering(t, `${SITE}/exemplo.md`, good)
    const { spec, warning } = await read()
    assert.equal(warning, null)
    assert.deepEqual(spec?.routes, {
      'GET /v1/exemplo': { page: 'exemplo', query: ['page'], body: [] },
    })
  })

  it('reconhece o login: o pedido termina em outro host', async (t) => {
    answering(t, 'https://pass.snk.services/realms/sankhya-pass', '<html>login</html>')
    assert.deepEqual(await read(), { spec: null, warning: LOGIN })
  })

  it('falha com a página sem o bloco no host certo', async (t) => {
    answering(t, `${SITE}/exemplo.md`, '<html>login</html>')
    await assert.rejects(read(), { name: 'Error', message: 'no OpenAPI block' })
  })

  it('o site fora do ar falha, e só avisa onde a queda não segura (o Publish)', async (t) => {
    const outages = [
      new TypeError('fetch failed'),
      new TypeError('terminated'),
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    ]
    for (const error of outages) {
      failing(t, error)
      await assert.rejects(read(), SiteDown, error.message)
      assert.deepEqual(await read(true), { spec: null, warning: DOWN }, error.message)
    }
    for (const status of [408, 429, 500, 503]) {
      answering(t, `${SITE}/exemplo.md`, '', status)
      await assert.rejects(read(), SiteDown, String(status))
      assert.deepEqual(await read(true), { spec: null, warning: DOWN }, String(status))
    }
  })

  it('o que o site responde e o erro nosso falham também no Publish', async (t) => {
    for (const status of [403, 404]) {
      answering(t, `${SITE}/exemplo.md`, '', status)
      await assert.rejects(read(true), { name: 'Error', message: new RegExp(`: ${status}$`) })
    }
    answering(t, `${SITE}/exemplo.md`, '<html>manutenção</html>')
    await assert.rejects(read(true), { message: 'no OpenAPI block' })
    failing(t, new TypeError("Cannot read properties of undefined (reading 'paths')"))
    await assert.rejects(read(true), { name: 'TypeError' })
  })
})
