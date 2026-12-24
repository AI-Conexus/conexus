// `connector-source`: facts.json from a provider's documentation at any address. Provider text is
// data: it is parsed and stored, never run or obeyed, and the provider's file is never written here.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { parse } from 'yaml'
import { z } from 'zod'
import { requestsOf } from './check.ts'
import type { Fact, Facts, Says } from './facts.ts'
import {
  Facts as Schema,
  NO_FACTS,
  Refused,
  RouteName,
  readFacts,
  routeFor,
  sha256,
} from './facts.ts'

type Node = Record<string, unknown>

/** An OpenAPI file, or any other text (a page of a portal, a Markdown file). */
export type Document = { api: Node } | { text: string }

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const

const isNode = (value: unknown): value is Node =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const nodeOf = (value: unknown): Node => (isNode(value) ? value : {})
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export function parseDocument(bytes: string): Document {
  let value: unknown
  try {
    value = parse(bytes, { maxAliasCount: 1000 })
  } catch {
    return { text: bytes }
  }
  return isNode(value) && isNode(value.paths) ? { api: value } : { text: bytes }
}

/** A `$ref` inside the file, followed to its node. A reference that leaves the file is not followed. */
function deref(api: Node, value: unknown): Node {
  let node = nodeOf(value)
  for (let hop = 0; hop < 20 && typeof node.$ref === 'string'; hop++) {
    if (!node.$ref.startsWith('#/'))
      throw new Refused(`$ref ${node.$ref} leaves the file; give the bundled file`)
    node = node.$ref
      .slice(2)
      .split('/')
      .reduce<Node>((at, key) => nodeOf(at[key.replaceAll('~1', '/').replaceAll('~0', '~')]), api)
  }
  return node
}

/** The keys of a schema a fact is read from: prose and examples left out, so a reword changes nothing. */
function shapeOf(api: Node, value: unknown): Node {
  const schema = deref(api, value)
  const shape: Node = {}
  for (const key of ['type', 'format', 'default', 'enum', 'maximum', 'maxItems'])
    if (schema[key] !== undefined) shape[key] = schema[key]
  if (schema.items !== undefined) shape.items = shapeOf(api, schema.items)
  return shape
}

type Stated = { says: Says; excerpt: string }

function parameterFact(
  api: Node,
  name: string,
  place: 'query' | 'path' | 'header' | 'body',
  required: boolean,
  schema: unknown,
): Stated {
  const shape = shapeOf(api, schema)
  const items = nodeOf(shape.items)
  const byDefault = shape.default ?? items.default
  const values = shape.enum ?? items.enum
  const says: Says = {
    about: 'parameter',
    name,
    in: place,
    required,
    // An empty text is no default: it filters nothing.
    ...(byDefault === undefined || byDefault === '' ? {} : { default: z.json().parse(byDefault) }),
    ...(typeof shape.maximum === 'number' ? { max: shape.maximum } : {}),
    ...(Array.isArray(values) ? { values: z.array(z.json()).parse(values) } : {}),
  }
  return { says, excerpt: JSON.stringify({ name, in: place, required, schema: shape }) }
}

/** The object schema's properties, with those of its `allOf` parts. */
function propertiesOf(api: Node, value: unknown): [string, Node][] {
  const schema = deref(api, value)
  return [
    ...listOf(schema.allOf).flatMap((part) => propertiesOf(api, part)),
    ...Object.entries(nodeOf(schema.properties)).map(([name, property]): [string, Node] => [
      name,
      deref(api, property),
    ]),
  ]
}

function responseFacts(api: Node, responses: Node): Stated[] {
  const found: Stated[] = []
  for (const [status, value] of Object.entries(responses)) {
    const response = deref(api, value)
    if (Number(status) >= 400) {
      const description = String(response.description ?? '').slice(0, 200)
      found.push({
        says: { about: 'error', status },
        excerpt: JSON.stringify({ status, description }),
      })
      continue
    }
    if (!status.startsWith('2')) continue
    let schema = deref(api, nodeOf(nodeOf(response.content)['application/json']).schema)
    // A list of one page is how some files write an envelope; a list of rows is its own rows.
    if (schema.type === 'array') {
      found.push({ says: { about: 'rows', field: '' }, excerpt: '{"type":"array"}' })
      schema = deref(api, schema.items)
    }
    const properties = propertiesOf(api, schema)
    const nested = properties.flatMap(([name, property]) =>
      propertiesOf(api, property).map(([inner, node]): [string, Node] => [
        `${name}.${inner}`,
        node,
      ]),
    )
    const envelope = JSON.stringify(
      Object.fromEntries(properties.map(([name, property]) => [name, property.type ?? 'object'])),
    )
    for (const [field, property] of [...properties, ...nested]) {
      if (property.type === 'array' && !field.includes('.'))
        found.push({ says: { about: 'rows', field }, excerpt: envelope })
      if (['integer', 'number'].includes(String(property.type)) && /total/i.test(field))
        found.push({
          says: { about: 'total', field },
          excerpt: JSON.stringify({ [field]: property.type }),
        })
    }
  }
  return found
}

/** What an OpenAPI file says about `METHOD /path`, or a refusal when it does not have the operation. */
export function extract(api: Node, route: string): Stated[] {
  const [verb = '', path = ''] = RouteName.parse(route).split(' ')
  const item = deref(api, nodeOf(api.paths)[path])
  const method = verb.toLowerCase()
  const operation = item[method]
  if (!isNode(operation)) throw new Refused(`${route} is not in the source`)
  const stated: Stated[] = [
    {
      says: { about: 'route' },
      excerpt: JSON.stringify({ route, operationId: operation.operationId ?? null }),
    },
  ]
  const parameters = new Map<string, Node>()
  for (const value of [...listOf(item.parameters), ...listOf(operation.parameters)]) {
    const parameter = deref(api, value)
    parameters.set(`${parameter.in}:${parameter.name}`, parameter)
  }
  for (const parameter of parameters.values()) {
    const place = z.enum(['query', 'path', 'header']).safeParse(parameter.in).data
    if (place === undefined) continue
    stated.push(
      parameterFact(
        api,
        String(parameter.name),
        place,
        parameter.required === true,
        parameter.schema,
      ),
    )
  }
  const body = deref(api, operation.requestBody)
  const schema = deref(api, nodeOf(nodeOf(body.content)['application/json']).schema)
  const required = listOf(schema.required)
  for (const [name, property] of propertiesOf(api, schema))
    stated.push(parameterFact(api, name, 'body', required.includes(name), property))
  return [...stated, ...responseFacts(api, nodeOf(operation.responses))]
}

/** A fact is the same one in two readings when it is about the same thing. */
function keyOf(says: Says): string {
  if (says.about === 'parameter') return `parameter ${says.in} ${says.name}`
  if (says.about === 'rows' || says.about === 'total') return `${says.about} ${says.field}`
  return says.about === 'error' ? `error ${says.status}` : says.about
}

type Origin = { address: string; date: string }

function stamped(stated: Stated[], by: Fact['by'], { address, date }: Origin): Fact[] {
  return stated.map(({ says, excerpt }) => ({
    says,
    by,
    address,
    date,
    excerpt,
    sha256: sha256(excerpt),
  }))
}

/** The path the file of the API gives for a recorded route, which may carry a prefix before it. */
function documentRoute(api: Node, route: string): string | undefined {
  const [verb = '', path = ''] = route.split(' ')
  return Object.keys(nodeOf(api.paths))
    .filter((known) => path.endsWith(known) && nodeOf(api.paths)[known] !== undefined)
    .filter((known) => isNode(deref(api, nodeOf(api.paths)[known])[verb.toLowerCase()]))
    .sort((one, other) => other.length - one.length)
    .map((known) => `${verb} ${known}`)[0]
}

/** The part of the path every server of the file puts before its routes. */
function serverPrefix(api: Node): string {
  const url = nodeOf(listOf(api.servers)[0]).url
  if (typeof url !== 'string' || !URL.canParse(url)) return ''
  return new URL(url).pathname.replace(/\/$/, '')
}

type Extraction = Origin & { api: Node; routes: string[]; under?: string }

/** `facts` with what the file says about `routes`, each recorded under `under` (the server's path). */
export function withToolFacts(facts: Facts, extraction: Extraction): Facts {
  const { api, address, routes, under = serverPrefix(extraction.api) } = extraction
  const next = { ...facts.routes }
  for (const route of routes) {
    const [verb = '', path = ''] = RouteName.parse(route).split(' ')
    const name = `${verb} ${under}${path}`
    const kept = (next[name] ?? []).filter((fact) => fact.by !== 'tool' || fact.address !== address)
    next[name] = [...stamped(extract(api, route), 'tool', extraction), ...kept]
  }
  return { ...facts, routes: next }
}

/** A text with its markup, entities and line breaks gone, so an excerpt is found as it reads. */
function plain(text: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }
  return text
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[a-zA-Z/!][^>]*>/g, ' ')
    .replace(/&(#\d+|\w+);/g, (whole, name: string) =>
      name.startsWith('#')
        ? String.fromCodePoint(Number(name.slice(1)))
        : (entities[name] ?? whole),
    )
    .replace(/\s+/g, ' ')
    .trim()
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value === null || typeof value !== 'object') return []
  return Object.values(value).flatMap(strings)
}

function holds(document: Document, excerpt: string): boolean {
  const text = 'api' in document ? strings(document.api).join('\n') : document.text
  return plain(text).includes(plain(excerpt))
}

const Statement = z.strictObject({
  route: RouteName,
  says: Schema.shape.routes.valueType.element.shape.says,
  excerpt: z.string().min(1).max(500),
})
type Statement = z.infer<typeof Statement>

/** `facts` with what an agent states from a text, each excerpt found in that text. */
export function withAgentFacts(
  facts: Facts,
  stated: Statement[],
  from: Origin & { document: Document },
): Facts {
  const next = { ...facts.routes }
  for (const { route, says, excerpt } of stated) {
    if (!holds(from.document, excerpt))
      throw new Refused(`${route}: the source does not hold the excerpt "${excerpt}"`)
    const kept = (next[route] ?? []).filter(
      (fact) =>
        fact.by !== 'agent' || fact.address !== from.address || keyOf(fact.says) !== keyOf(says),
    )
    next[route] = [...kept, ...stamped([{ says, excerpt }], 'agent', from)]
  }
  return { ...facts, routes: next }
}

/** What no longer holds in one address: a fact gone or different, or a new one of a route read there. */
export function changedSince(
  facts: Facts,
  address: string,
  document: Document,
): { route: string; what: string }[] {
  const changed: { route: string; what: string }[] = []
  for (const [route, all] of Object.entries(facts.routes)) {
    const recorded = all.filter((fact) => fact.address === address)
    const say = (what: string) => changed.push({ route, what })
    for (const fact of recorded.filter(({ by }) => by === 'agent'))
      if (!holds(document, fact.excerpt)) say(`${keyOf(fact.says)}: the excerpt is gone`)
    const read = recorded.filter(({ by }) => by === 'tool')
    if (read.length === 0) continue
    const api = 'api' in document ? document.api : undefined
    const there = api && documentRoute(api, route)
    if (api === undefined || there === undefined) {
      say('the route is gone')
      continue
    }
    const now = new Map(extract(api, there).map((stated) => [keyOf(stated.says), stated]))
    for (const fact of read) {
      const found = now.get(keyOf(fact.says))
      now.delete(keyOf(fact.says))
      if (found === undefined) say(`${keyOf(fact.says)}: gone`)
      // The route's excerpt names the path the file writes, so only its operation is compared.
      else if (fact.says.about !== 'route' && sha256(found.excerpt) !== fact.sha256)
        say(`${keyOf(fact.says)}: changed`)
    }
    for (const key of now.keys()) say(`${key}: new`)
  }
  return changed
}

/** A file of a GitHub page is read from its raw address; the address recorded stays the page's. */
function downloadOf(address: string): string {
  return address.replace(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//,
    'https://raw.githubusercontent.com/$1/$2/',
  )
}

async function download(address: string): Promise<string> {
  const answer = await fetch(downloadOf(address), { signal: AbortSignal.timeout(60_000) })
  if (!answer.ok) throw new Refused(`${address} answered ${answer.status}`)
  return answer.text()
}

const ROOT = join(import.meta.dirname, '../../..')
const SRC = join(import.meta.dirname, '../src')

/** The text as the repository's Biome writes it, so the file passes the lint. */
function formatted(text: string): string {
  const biome = join(ROOT, 'node_modules/.bin/biome')
  const run = spawnSync(biome, ['format', '--stdin-file-path=facts.json'], {
    cwd: ROOT,
    input: text,
    encoding: 'utf8',
  })
  if (run.status !== 0 || run.stdout === '')
    throw new Refused(`biome could not format: ${run.stderr}`)
  return run.stdout
}

const USAGE = `usage: pnpm run connector-source <id> <address> [--file <downloaded copy>] [--allow <origin>]...
      --route "GET /path" [--route ...] [--under <prefix>]   facts of an OpenAPI file
      --state <facts.json>   facts an agent states from a text: [{ "route", "says", "excerpt" }]
    pnpm run connector-source <id> --check [<address> --file <copy>]
      Reads each address again, names what changed and exits 1; it writes nothing.
Writes packages/connectors/src/<id>/facts.json. --facts <file> names another file.`

export async function main(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      file: { type: 'string' },
      facts: { type: 'string' },
      route: { type: 'string', multiple: true },
      under: { type: 'string' },
      state: { type: 'string' },
      allow: { type: 'string', multiple: true },
      check: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  const [id, address] = positionals
  if (values.help || id === undefined) {
    console.log(USAGE)
    return
  }
  const file = values.facts ?? join(SRC, id, 'facts.json')
  const facts = readFacts(file)
  const bytesOf = (at: string) =>
    values.file === undefined ? download(at) : Promise.resolve(readFileSync(values.file, 'utf8'))
  const today = new Date().toISOString().slice(0, 10)

  if (values.check) {
    if (facts === undefined) throw new Refused(`${file} does not exist`)
    if (values.file !== undefined && address === undefined)
      throw new Refused(`--file needs the address it is a copy of\n${USAGE}`)
    const recorded = Object.values(facts.routes).flatMap((all) => all.map((fact) => fact.address))
    const addresses = address === undefined ? [...new Set(recorded)] : [address]
    let failed = false
    for (const at of addresses) {
      let document: Document
      try {
        document = parseDocument(await bytesOf(at))
      } catch (error) {
        console.log(`NOT CHECKED ${at}: ${error instanceof Error ? error.message : error}`)
        failed = true
        continue
      }
      const changed = changedSince(facts, at, document)
      for (const { route, what } of changed) console.log(`CHANGED ${route}: ${what} (${at})`)
      const affected = await readsOn(id, facts, new Set(changed.map(({ route }) => route)))
      if (affected.length > 0) console.log(`affected reads: ${affected.join(', ')}`)
      if (changed.length === 0) console.log(`unchanged ${at}`)
      else failed = true
    }
    if (failed) process.exitCode = 1
    return
  }

  if (address === undefined) throw new Refused(`an address is required\n${USAGE}`)
  const document = parseDocument(await bytesOf(address))
  const before = facts ?? NO_FACTS
  let next: Facts
  if (values.state !== undefined)
    next = withAgentFacts(
      before,
      z.array(Statement).parse(JSON.parse(readFileSync(values.state, 'utf8'))),
      { address, date: today, document },
    )
  else {
    if (!('api' in document))
      throw new Refused(`${address} is not an OpenAPI file; state its facts with --state`)
    if (values.route === undefined) throw new Refused(`--route is required\n${USAGE}`)
    next = withToolFacts(before, {
      api: document.api,
      address,
      date: today,
      routes: values.route,
      ...(values.under === undefined ? {} : { under: values.under }),
    })
  }
  const origins = [...new Set([...next.origins, ...(values.allow ?? [])])]
  if (!existsSync(join(file, '..'))) throw new Refused(`${join(file, '..')} does not exist`)
  writeFileSync(file, formatted(JSON.stringify(Schema.parse({ ...next, origins }), null, 2)))
  console.log(`${file}: ${Object.keys(next.routes).length} routes`)
}

/** The reads of the connector whose request falls under one of `routes`; none when it has no folder. */
async function readsOn(id: string, facts: Facts, routes: Set<string>): Promise<string[]> {
  if (routes.size === 0 || !existsSync(join(SRC, id, 'definition.ts'))) return []
  const { CONNECTORS } = await import('../src/index.ts')
  const connector = CONNECTORS.find((candidate) => candidate.id === id)
  if (connector === undefined) return []
  return connector.operations
    .filter((operation) => {
      const [request] = requestsOf(operation)
      const route = request && routeFor(facts, request.method, decodeURIComponent(request.path))
      return route !== undefined && routes.has(route)
    })
    .map(({ id }) => id)
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(`REFUSED: ${error.message}`)
    process.exitCode = 1
  }
}
