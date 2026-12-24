// `connector-source`: facts.json from a provider's documentation at any address. Provider text is
// data: it is parsed and stored, never run or obeyed, and the provider's file is never written here.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { z } from 'zod'
import type { Document } from './document.ts'
import { download, holds, parseDocument } from './document.ts'
import type { Fact, Says } from './facts.ts'
import {
  Facts,
  NO_FACTS,
  Refused,
  RouteName,
  readFacts,
  routeFor,
  Statement,
  sha256,
  today,
} from './facts.ts'
import type { Stated } from './openapi.ts'
import { documentRoute, extract, serverPrefix } from './openapi.ts'
import { KIT, probeOf, samplesOf } from './requests.ts'
import type { Api } from './schema.ts'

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

type Extraction = Origin & { api: Api; routes: string[]; under?: string }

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

/** How the tool's facts of one route differ from what the file says of it now. */
function toolChanges(read: Fact[], route: string, document: Document): string[] {
  const api = 'api' in document ? document.api : undefined
  const there = api && documentRoute(api, route)
  if (api === undefined || there === undefined) return ['the route is gone']
  const now = new Map(extract(api, there).map((stated) => [keyOf(stated.says), stated]))
  const changed = read.flatMap((fact) => {
    const found = now.get(keyOf(fact.says))
    now.delete(keyOf(fact.says))
    if (found === undefined) return [`${keyOf(fact.says)}: gone`]
    // `says` too: the SHA-256 covers only the excerpt, so a hand could change what a fact says.
    // The route's excerpt names the path the file writes, so only its operation is compared.
    const same =
      isDeepStrictEqual(found.says, fact.says) &&
      (fact.says.about === 'route' || sha256(found.excerpt) === fact.sha256)
    return same ? [] : [`${keyOf(fact.says)}: changed`]
  })
  return [...changed, ...[...now.keys()].map((key) => `${key}: new`)]
}

/** What no longer holds in one address: a fact gone or different, or a new one of a route read there. */
export function changedSince(
  facts: Facts,
  address: string,
  document: Document,
): { route: string; what: string }[] {
  return Object.entries(facts.routes).flatMap(([route, all]) => {
    const recorded = all.filter((fact) => fact.address === address)
    const gone = recorded
      .filter((fact) => fact.by === 'agent' && !holds(document, fact.excerpt))
      .map((fact) => `${keyOf(fact.says)}: the excerpt is gone`)
    const read = recorded.filter((fact) => fact.by === 'tool')
    const differs = read.length === 0 ? [] : toolChanges(read, route, document)
    return [...gone, ...differs].map((what) => ({ route, what }))
  })
}

const SRC = join(import.meta.dirname, '../src')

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
      if (!(error instanceof Refused)) throw error
      console.log(`NOT CHECKED ${address}: ${error.message}`)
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
    const stated = z.array(Statement).safeParse(JSON.parse(readFileSync(values.state, 'utf8')))
    if (!stated.success) throw new Refused(`${values.state}: ${z.prettifyError(stated.error)}`)
    return withAgentFacts(before, stated.data, { address, date, document })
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

type Again = {
  id: string
  file: string
  facts: Facts | undefined
  address: string | undefined
  copy: string | undefined
  bytesOf: Bytes
}

/** `--check`: the one address given, or every one the facts record. */
function checkAgain({ id, file, facts, address, copy, bytesOf }: Again): Promise<boolean> {
  if (facts === undefined) throw new Refused(`${file} does not exist`)
  if (copy !== undefined && address === undefined)
    throw new Refused(`--file needs the address it is a copy of\n${USAGE}`)
  const recorded = Object.values(facts.routes).flatMap((all) => all.map((fact) => fact.address))
  const addresses = address === undefined ? [...new Set(recorded)] : [address]
  return recheck(id, facts, addresses, bytesOf)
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
    if (await checkAgain({ id, file, facts, address, copy, bytesOf })) process.exitCode = 1
    return
  }

  if (address === undefined) throw new Refused(`an address is required\n${USAGE}`)
  const next = read(facts ?? NO_FACTS, parseDocument(await bytesOf(address)), address, values)
  const origins = [...new Set([...next.origins, ...(values.allow ?? [])])]
  if (!existsSync(dirname(file))) throw new Refused(`${dirname(file)} does not exist`)
  writeFileSync(file, `${JSON.stringify(Facts.parse({ ...next, origins }), null, 2)}\n`)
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
      const requests = samplesOf(KIT, operation).built.map(({ request }) => request)
      return [probeOf(KIT, operation), ...requests].some((request) => {
        const found = request && routeFor(facts, request)
        return found && routes.has(found.route)
      })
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
