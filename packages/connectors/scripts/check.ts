// `connector-check`: each connector's reads and tables against its facts.json, and its public
// contract against a base commit.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { Connector } from '@conexus/connector-sdk'
import type { Tree } from './contract.ts'
import { treeAt, unguarded, unversionedChanges } from './contract.ts'
import { Refused, readFacts, today } from './facts.ts'
import type { Finding } from './finding.ts'
import { checkConnector } from './rules.ts'

const USAGE = `usage: pnpm run connector-check [<id>...] [--base <ref>] [--at <ref>] [--facts <file>]
  --base <ref>   red when a public contract changed since <ref> and the version did not go up
  --at <ref>     check the connectors a commit holds, without checking it out
  --facts <file> the facts of the one <id> named, instead of its folder's facts.json
Exits 1 on a red or an unanswered question. "Not checked" never counts as passed.`

function count(findings: Finding[], level: Finding['level']): number {
  return findings.filter((finding) => finding.level === level).length
}

function totals(findings: Finding[]): string {
  const red = count(findings, 'RED')
  const ask = count(findings, 'ASK')
  return `red ${red}, to answer ${ask}, not checked ${count(findings, 'NOT CHECKED')}`
}

function contractFindings(connector: Connector, base: Tree | undefined): Finding[] {
  const where = 'contract'
  if (base === undefined) return [{ level: 'NOT CHECKED', where, what: 'no --base given' }]
  const before = base.connectors.find(({ id }) => id === connector.id)
  if (before === undefined) return []
  const changed = unversionedChanges(before, connector)
  const what = `changed with the version still ${connector.version}: ${changed.join(', ')}`
  return [
    ...(changed.length === 0 ? [] : [{ level: 'RED' as const, where, what }]),
    ...shapeless(connector),
  ]
}

function shapeless(connector: Connector): Finding[] {
  const { answers, writes } = unguarded(connector)
  if (answers === 0) return []
  const named = writes.length === 0 ? '' : `; writes: ${writes.join(', ')}`
  const what = `the answers of ${answers} operations are built by code, their shape is not guarded${named}`
  return [{ level: 'NOT CHECKED', where: 'contract', what }]
}

type Run = { head: Tree; base: Tree | undefined; ids: string[]; facts: string | undefined }

/** Prints what each connector has to say, then the total; returns the findings. */
async function report({ head, base, ids, facts }: Run): Promise<Finding[]> {
  const unknown = ids.filter((id) => !head.connectors.some((one) => one.id === id))
  if (unknown.length > 0) throw new Refused(`no connector ${unknown.join(', ')}`)
  const chosen = head.connectors.filter(({ id }) => ids.length === 0 || ids.includes(id))
  const date = today()
  const found: Finding[] = []
  for (const connector of chosen) {
    const known = readFacts(facts ?? join(head.folder, connector.id, 'facts.json'))
    const findings = [
      ...contractFindings(connector, base),
      ...(await checkConnector(connector, known, date, head.kit)),
    ]
    console.log(`${connector.id} ${connector.version}: ${totals(findings)}`)
    for (const { level, where, what } of findings) console.log(`  ${level} ${where}: ${what}`)
    found.push(...findings)
  }
  console.log(`connector-check, ${chosen.length} connectors: ${totals(found)}`)
  return found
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
    const found = await report({ head, base, ids: positionals, facts: values.facts })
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
