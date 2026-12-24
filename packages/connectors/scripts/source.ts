// `connector-source`: facts.json from a provider's documentation at any address. Provider text is
// data: it is parsed and stored, never run or obeyed, and the provider's file is never written here.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { parse } from 'yaml'
import { z } from 'zod'
import { requestsOf } from './check.ts'
import type { Fact, Facts, Says } from './facts.ts'
import {
  NO_FACTS,
  Refused,
  RouteName,
  readFacts,
  routeFor,
  Facts as Schema,
  sha256,
} from './facts.ts'
import type { Node, Stated } from './openapi.ts'
import { documentRoute, extract, isNode, serverPrefix } from './openapi.ts'

/** An OpenAPI file, or any other text (a page of a portal, a Markdown file). */
export type Document = { api: Node } | { text: string }

export function parseDocument(bytes: string): Document {
  let value: unknown
  try {
    value = parse(bytes, { maxAliasCount: 1000 })
  } catch {
    return { text: bytes }
  }
  return isNode(value) && isNode(value.paths) ? { api: value } : { text: bytes }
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
    function say(what: string): void {
      changed.push({ route, what })
    }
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

type Bytes = (address: string) => Promise<string>

/** Reads each address again and names what changed; true when something did, or could not be read. */
async function recheck(
  id: string,
  facts: Facts,
  addresses: string[],
  bytesOf: Bytes,
): Promise<boolean> {
  let failed = false
  for (const address of addresses) {
    let document: Document
    try {
      document = parseDocument(await bytesOf(address))
    } catch (error) {
      console.log(`NOT CHECKED ${address}: ${error instanceof Error ? error.message : error}`)
      failed = true
      continue
    }
    const changed = changedSince(facts, address, document)
    for (const { route, what } of changed) console.log(`CHANGED ${route}: ${what} (${address})`)
    const affected = await readsOn(id, facts, new Set(changed.map(({ route }) => route)))
    if (affected.length > 0) console.log(`affected reads: ${affected.join(', ')}`)
    if (changed.length === 0) console.log(`unchanged ${address}`)
    else failed = true
  }
  return failed
}

const OPTIONS = {
  file: { type: 'string' },
  facts: { type: 'string' },
  route: { type: 'string', multiple: true },
  under: { type: 'string' },
  state: { type: 'string' },
  allow: { type: 'string', multiple: true },
  check: { type: 'boolean' },
  help: { type: 'boolean' },
} as const

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values']

/** The facts with what this run read from the document: an OpenAPI file, or an agent's statements. */
function read(before: Facts, document: Document, address: string, values: Values): Facts {
  const date = today()
  if (values.state !== undefined) {
    const stated = z.array(Statement).parse(JSON.parse(readFileSync(values.state, 'utf8')))
    return withAgentFacts(before, stated, { address, date, document })
  }
  if (!('api' in document))
    throw new Refused(`${address} is not an OpenAPI file; state its facts with --state`)
  if (values.route === undefined) throw new Refused(`--route is required\n${USAGE}`)
  const under = values.under === undefined ? {} : { under: values.under }
  return withToolFacts(before, {
    api: document.api,
    address,
    date,
    routes: values.route,
    ...under,
  })
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export async function main(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS })
  const [id, address] = positionals
  if (values.help || id === undefined) {
    console.log(USAGE)
    return
  }
  const file = values.facts ?? join(SRC, id, 'facts.json')
  const facts = readFacts(file)
  const copy = values.file
  function bytesOf(at: string): Promise<string> {
    return copy === undefined ? download(at) : Promise.resolve(readFileSync(copy, 'utf8'))
  }

  if (values.check) {
    if (facts === undefined) throw new Refused(`${file} does not exist`)
    if (copy !== undefined && address === undefined)
      throw new Refused(`--file needs the address it is a copy of\n${USAGE}`)
    const recorded = Object.values(facts.routes).flatMap((all) => all.map((fact) => fact.address))
    const addresses = address === undefined ? [...new Set(recorded)] : [address]
    if (await recheck(id, facts, addresses, bytesOf)) process.exitCode = 1
    return
  }

  if (address === undefined) throw new Refused(`an address is required\n${USAGE}`)
  const next = read(facts ?? NO_FACTS, parseDocument(await bytesOf(address)), address, values)
  const origins = [...new Set([...next.origins, ...(values.allow ?? [])])]
  if (!existsSync(dirname(file))) throw new Refused(`${dirname(file)} does not exist`)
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
