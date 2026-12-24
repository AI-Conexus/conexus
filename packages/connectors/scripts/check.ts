// `connector-check`: each connector's reads and tables against its facts.json, and its public
// contract against a base commit.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { Tree } from './contract.ts'
import { contractJudged, removedJudged, treeAt } from './contract.ts'
import { Refused, readFacts, today } from './facts.ts'
import { checkConnector } from './rules.ts'
import type { Judged, Report } from './verdict.ts'
import { reportOf } from './verdict.ts'

const USAGE = `usage: pnpm run connector-check [<id>...] [--base <ref>] [--at <ref>] [--facts <file>]
  --base <ref>   red when a public contract changed since <ref> and the version did not go up
  --at <ref>     check the connectors a commit holds, without checking it out
  --facts <file> the facts of the one <id> named, instead of its folder's facts.json
Exits 1 on a red or an unanswered question. "Not checked" never counts as passed.`

function totals({ red, ask, unchecked, green }: Report): string {
  return green ? 'green' : `red ${red}, to answer ${ask}, not checked ${unchecked}`
}

type Run = { head: Tree; base: Tree | undefined; ids: string[]; facts: string | undefined }

/** Prints what every rule says of each connector, then the total. */
async function report({ head, base, ids, facts }: Run): Promise<Report> {
  const unknown = ids.filter((id) => !head.connectors.some((one) => one.id === id))
  if (unknown.length > 0) throw new Refused(`no connector ${unknown.join(', ')}`)
  const chosen = head.connectors.filter(({ id }) => ids.length === 0 || ids.includes(id))
  const date = today()
  const found: Judged[] = ids.length === 0 ? removedJudged(head, base) : []
  for (const line of reportOf(found).lines) console.log(line)
  for (const connector of chosen) {
    const known = readFacts(facts ?? join(head.folder, connector.id, 'facts.json'))
    const all = [
      ...contractJudged(connector, base),
      ...(await checkConnector(connector, known, date, head.kit)),
    ]
    const said = reportOf(all)
    console.log(`${connector.id} ${connector.version}: ${totals(said)}`)
    for (const line of said.lines) console.log(`  ${line}`)
    found.push(...all)
  }
  const whole = reportOf(found)
  console.log(`connector-check, ${chosen.length} connectors: ${totals(whole)}`)
  return whole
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
    const { red, ask } = await report({ head, base, ids: positionals, facts: values.facts })
    return red + ask > 0 ? 1 : 0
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
