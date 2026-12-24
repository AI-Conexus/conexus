// `connector-check`: each connector's reads and tables against its facts.json, and its public
// contract against a base commit. Offline: it calls no provider, and names no system.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { Connector, Operation, OperationId, ProviderRequest } from '@conexus/connector-sdk'
import { AccountRef } from '@conexus/connector-sdk'
import type { Tree } from './contract.ts'
import { treeAt, unversionedChanges } from './contract.ts'
import type { Fact, Facts, Says } from './facts.ts'
import { Refused, readFacts, routeFor } from './facts.ts'

export type Finding = {
  level: 'RED' | 'ASK' | 'ANSWERED' | 'NOT CHECKED'
  where: string
  what: string
}

/** The parameters that page a list, by the names providers give them. */
const PAGES =
  /^(page|pagina|offset|start|startat|cursor|pagetoken|nextpagetoken|after|limit|size|per_page|page_?size|maxresults|tamanho_pagina)$/i
/** A source not read again for longer than this no longer speaks for the provider. */
const FRESH_DAYS = 35

const ACCOUNT = { ref: AccountRef.parse('conta-inventada'), label: 'x' }
/** Every earlier read answered one row, so a probe can name a record. */
const ANSWERED = new (class extends Map<OperationId, unknown> {
  override get() {
    return { linhas: [{ id: 'abc' }], temMais: false }
  }
})()
/** An input that has every field, so a request shows each parameter it can send. */
const EVERY_FIELD: unknown = new Proxy(
  {},
  { get: (_, key) => (typeof key === 'string' ? '2026-01-01' : undefined) },
)

function built(operation: Operation<unknown, unknown>, input: unknown): ProviderRequest {
  return operation.request(input, ACCOUNT, new Date(0))
}

/** The smallest request the read sends, then the fullest it can build; the first is absent with no probe. */
export function requestsOf(operation: Operation<unknown, unknown>): ProviderRequest[] {
  const smallest = operation.probe(ANSWERED)
  const requests = smallest === null ? [] : [built(operation, smallest)]
  const full = attempt(operation, EVERY_FIELD)
  return full === null ? requests : [...requests, full]
}

/** Null when the request works a field out (a list, a number) and refuses this input. */
function attempt(operation: Operation<unknown, unknown>, input: unknown): ProviderRequest | null {
  try {
    return built(operation, input)
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return null
    throw error
  }
}

function sent(request: ProviderRequest): [string, 'query' | 'body', unknown][] {
  const body =
    request.body !== null && typeof request.body === 'object' ? Object.entries(request.body) : []
  return [
    ...Object.entries(request.query).map(([name, value]): [string, 'query', unknown] => [
      name,
      'query',
      value,
    ]),
    ...body.map(([name, value]): [string, 'body', unknown] => [name, 'body', value]),
  ]
}

type Parameter = Extract<Says, { about: 'parameter' }>

function parametersOf(facts: Fact[]): Parameter[] {
  return facts.flatMap(({ says }) =>
    says.about === 'parameter' && (says.in === 'query' || says.in === 'body') ? [says] : [],
  )
}

/** The input key that asks a page's size, and the largest sizes the read declares it takes. */
function declaredSizes(operation: Operation<unknown, unknown>): [string, number[]] | null {
  const paging: Readonly<Record<string, unknown>> = operation.list?.paging ?? {}
  const key = paging.limit ?? paging.size
  const sizes = Array.isArray(paging.sizes) ? paging.sizes : [paging.max]
  return typeof key === 'string' ? [key, sizes.map(Number)] : null
}

function sizeProblems(operation: Operation<unknown, unknown>, known: Parameter[]): string[] {
  const declared = declaredSizes(operation)
  const probe = operation.probe(ANSWERED)
  if (declared === null || probe === null || typeof probe !== 'object') return []
  const [key, sizes] = declared
  const problems = new Set<string>()
  for (const size of sizes) {
    for (const [name, place, value] of sent(built(operation, { ...probe, [key]: size }))) {
      const parameter = known.find((one) => one.name === name && one.in === place)
      if (parameter === undefined || !PAGES.test(name)) continue
      if (parameter.max !== undefined && Number(value) > parameter.max)
        problems.add(`sends "${name}" ${value}, over the source's maximum ${parameter.max}`)
      if (parameter.values && !parameter.values.map(String).includes(String(value)))
        problems.add(`sends "${name}" ${value}, not one of ${parameter.values.join(', ')}`)
    }
  }
  return [...problems]
}

function originsOf(connector: Connector): string[] {
  const { auth } = connector
  const login = auth.kind === 'oauth2_code' ? [auth.authorize.url, auth.token.origin] : []
  return [connector.origin, ...login]
    .filter((url) => url !== undefined)
    .map((url) => new URL(url).origin)
}

function checkRead(operation: Operation<unknown, unknown>, facts: Facts, today: string): Finding[] {
  const findings: Finding[] = []
  function say(level: Finding['level'], what: string): void {
    findings.push({ level, where: operation.id, what })
  }
  const requests = requestsOf(operation)
  const [first] = requests
  if (first === undefined) {
    say('NOT CHECKED', 'no input builds its request')
    return findings
  }
  const path = decodeURIComponent(first.path)
  if (/[{}]/.test(path)) {
    say('RED', `a route with a part left unfilled: ${path}`)
    return findings
  }
  const route = routeFor(facts, first.method, path)
  if (route === undefined) {
    say('RED', `${first.method} ${path} is not in facts.json`)
    return findings
  }
  const all = facts.routes[route] ?? []
  const known = parametersOf(all)
  // Only an OpenAPI file lists every parameter of a route.
  const complete = all.some(({ says, by }) => says.about === 'route' && by === 'tool')
  if (all.every(({ by }) => by === 'agent'))
    say('NOT CHECKED', `${route}: facts by the agent only; open each excerpt`)
  const names = new Set<string>()
  for (const [name, place] of requests.flatMap(sent)) {
    if (names.has(name) || known.some((one) => one.name === name && one.in === place)) continue
    names.add(name)
    if (complete) say('RED', `sends "${name}", which the source does not list`)
    else say('NOT CHECKED', `the source says nothing about "${name}"`)
  }
  if (operation.probe(ANSWERED) !== null)
    for (const { name, in: place, required } of known)
      if (required && !sent(first).some(([one, where]) => one === name && where === place))
        say('RED', `does not send the required "${name}"`)
  const pages = known.filter(({ name }) => PAGES.test(name)).map(({ name }) => name)
  const paging = operation.list?.paging.kind ?? 'NONE'
  if (pages.length > 0 && paging === 'NONE')
    say('RED', `the source pages (${pages.join(', ')}) and the read declares no paging`)
  if (pages.length === 0 && paging !== 'NONE')
    say('NOT CHECKED', `the source shows no paging; the read declares ${paging}`)
  for (const problem of sizeProblems(operation, known)) say('RED', problem)
  const oldest = all.map(({ date }) => date).sort()[0]
  if (oldest && (Date.parse(today) - Date.parse(oldest)) / 86_400_000 > FRESH_DAYS)
    say('NOT CHECKED', `source read on ${oldest}, over ${FRESH_DAYS} days ago: run --check`)
  return findings
}

/** Every default of the source that a table's read does not send: it may hide rows from the lake. */
function checkTables(connector: Connector, facts: Facts): Finding[] {
  const findings: Finding[] = []
  for (const table of connector.tables?.declared ?? []) {
    const where = `table ${table.name}`
    const { source } = table
    if (source.kind !== 'OPERATION') {
      findings.push({ level: 'NOT CHECKED', where, what: 'read by the query door, no facts' })
      continue
    }
    const operation = connector.operations.find(({ id }) => id === source.operation)
    if (operation === undefined) continue
    const request = built(operation, source.input)
    const route = routeFor(facts, request.method, decodeURIComponent(request.path))
    if (route === undefined) {
      findings.push({ level: 'NOT CHECKED', where, what: 'its route is not in facts.json' })
      continue
    }
    const names = new Set(sent(request).map(([name]) => name))
    for (const { name, default: value } of parametersOf(facts.routes[route] ?? [])) {
      if (value === undefined || names.has(name) || PAGES.test(name)) continue
      const found = facts.answers.find((one) => one.table === table.name && one.parameter === name)
      findings.push(
        found
          ? { level: 'ANSWERED', where, what: `"${name}": ${found.answer}, ${found.why}` }
          : {
              level: 'ASK',
              where,
              what: `"${name}" is not sent and the source defaults it to ${JSON.stringify(value)}`,
            },
      )
    }
  }
  return findings
}

export function checkConnector(
  connector: Connector,
  facts: Facts | undefined,
  today: string,
): Finding[] {
  if (facts === undefined)
    return [{ level: 'NOT CHECKED', where: 'connector', what: 'no facts.json' }]
  const allowed = facts.origins.map((url) => new URL(url).origin)
  const outside = [...new Set(originsOf(connector))].filter((url) => !allowed.includes(url))
  const apart = [...(connector.writes ?? []), ...Object.values(connector.readDoor ?? {})].map(
    ({ id }): Finding => ({ level: 'NOT CHECKED', where: id, what: 'not compared: no probe' }),
  )
  return [
    ...outside.map(
      (url): Finding => ({
        level: 'RED',
        where: 'connector',
        what: `${url} is not an address facts.json allows`,
      }),
    ),
    ...connector.operations.flatMap((operation): Finding[] => {
      try {
        return checkRead(operation, facts, today)
      } catch (error) {
        const what = `cannot build its request: ${error instanceof Error ? error.message : error}`
        return [{ level: 'RED', where: operation.id, what }]
      }
    }),
    ...checkTables(connector, facts),
    ...apart,
  ]
}

const USAGE = `usage: pnpm run connector-check [<id>...] [--base <ref>] [--at <ref>] [--facts <file>]
  --base <ref>   red when a public contract changed since <ref> and the version did not go up
  --at <ref>     check the connectors a commit holds, without checking it out
  --facts <file> the facts of the one <id> named, instead of its folder's facts.json
Exits 1 on a red or an unanswered question. "Not checked" never counts as passed.`

function count(findings: Finding[], level: Finding['level']): number {
  return findings.filter((finding) => finding.level === level).length
}

function totals(findings: Finding[]): string {
  return `red ${count(findings, 'RED')}, to answer ${count(findings, 'ASK')}, not checked ${count(findings, 'NOT CHECKED')}`
}

function contractFindings(connector: Connector, base: Tree | undefined): Finding[] {
  const where = 'contract'
  if (base === undefined) return [{ level: 'NOT CHECKED', where, what: 'no --base given' }]
  const before = base.connectors.find(({ id }) => id === connector.id)
  if (before === undefined) return []
  const changed = unversionedChanges(before, connector)
  if (changed.length === 0) return []
  const what = `changed with the version still ${connector.version}: ${changed.join(', ')}`
  return [{ level: 'RED', where, what }]
}

export async function main(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      at: { type: 'string' },
      facts: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log(USAGE)
    return 0
  }
  if (values.facts !== undefined && positionals.length !== 1)
    throw new Refused(`--facts takes one connector id\n${USAGE}`)
  const head = await treeAt(values.at)
  const base = values.base === undefined ? undefined : await treeAt(values.base)
  try {
    const unknown = positionals.filter((id) => !head.connectors.some((one) => one.id === id))
    if (unknown.length > 0) throw new Refused(`no connector ${unknown.join(', ')}`)
    const chosen = head.connectors.filter(
      ({ id }) => positionals.length === 0 || positionals.includes(id),
    )
    const today = new Date().toISOString().slice(0, 10)
    const found: Finding[] = []
    for (const connector of chosen) {
      const facts = readFacts(values.facts ?? join(head.folder, connector.id, 'facts.json'))
      const findings = [
        ...contractFindings(connector, base),
        ...checkConnector(connector, facts, today),
      ]
      found.push(...findings)
      console.log(`${connector.id} ${connector.version}: ${totals(findings)}`)
      for (const { level, where, what } of findings) console.log(`  ${level} ${where}: ${what}`)
    }
    console.log(`connector-check, ${chosen.length} connectors: ${totals(found)}`)
    return count(found, 'RED') + count(found, 'ASK') > 0 ? 1 : 0
  } finally {
    head.close?.()
    base?.close?.()
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(`REFUSED: ${error.message}`)
    process.exitCode = 1
  }
}
