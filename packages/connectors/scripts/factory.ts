// The Connector Factory, offline and at build time: `pnpm run factory <command> --help` says how each step runs.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Refused } from './factory/canonical.ts'
import { compose, publish } from './factory/compose.ts'
import { Approval, Brief, makePlan, Plan } from './factory/plan.ts'
import { report } from './factory/report.ts'
import { loadJson, Pins, snapshot } from './factory/source.ts'

const ROOT = join(import.meta.dirname, '../../..')
const SRC = join(import.meta.dirname, '../src')
const USAGE = `usage: pnpm run factory <command> [...]
  snapshot <pins.json> --sources <dir>
      Checks each pinned source file against its SHA-256 and prints the evidence digest of each operation.
  plan <brief.json> <pins.json> --sources <dir> --out <plan.json> [--previous <plan.json>]
      Binds the brief's operations to their evidence. An operation without evidence, held by the pins file
      or on LINK paging stays "review" and writes no file. --previous lists the operations affected, unchanged, added and removed.
  approve <plan.json> --approver <name> --card <comment url> --out <approval.json>
      Records the approval that the card holds as "approved at <digest>", on the current HEAD.
  compose <plan.json> <approval.json> <pins.json> --sources <dir> --staging <new dir>
      Checks the approval, the base and the evidence, then writes the connector into staging and change.diff.
  publish <staging>
      Writes the staged generated files and the manifest into packages/connectors/src/<id>/ if HEAD is as composed.
  report <staging> [--out <report.md>]
      The offline report: evidence, diff, conformance, lines still to fill.
Folders: pinned sources are <sources>/<source id><extension of its path>.`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sources: { type: 'string' },
    out: { type: 'string' },
    previous: { type: 'string' },
    approver: { type: 'string' },
    card: { type: 'string' },
    staging: { type: 'string' },
    help: { type: 'boolean' },
  },
})
const [command = '', ...args] = positionals
function need(value: string | undefined, flag: string): string {
  if (value === undefined) throw new Refused(`--${flag} is required\n${USAGE}`)
  return value
}

function head(): string {
  return spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
}

function json(file: string | undefined, value: unknown): void {
  const text = `${JSON.stringify(value, null, 2)}\n`
  if (file === undefined) console.log(text)
  else writeFileSync(file, text)
}

function arg(at: number): string {
  return need(args[at], `argument ${at + 1}`)
}

try {
  if (values.help || command === '') console.log(USAGE)
  else if (command === 'snapshot')
    json(undefined, snapshot(loadJson(Pins, arg(0)), need(values.sources, 'sources')))
  else if (command === 'plan') {
    const pins = loadJson(Pins, arg(1))
    const inventory = snapshot(pins, need(values.sources, 'sources'))
    const previous = values.previous === undefined ? undefined : loadJson(Plan, values.previous)
    json(need(values.out, 'out'), makePlan(loadJson(Brief, arg(0)), pins, inventory, previous))
  } else if (command === 'approve') {
    const plan = loadJson(Plan, arg(0))
    const approval = Approval.safeParse({
      plan: plan.digest,
      base: head(),
      approver: values.approver,
      card: values.card,
    })
    if (!approval.success) throw new Refused(`the approval is not valid: ${approval.error.message}`)
    json(need(values.out, 'out'), approval.data)
  } else if (command === 'compose') {
    const done = compose({
      plan: loadJson(Plan, arg(0)),
      approval: loadJson(Approval, arg(1)),
      pins: loadJson(Pins, arg(2)),
      sourcesDir: need(values.sources, 'sources'),
      connectorsDir: SRC,
      staging: need(values.staging, 'staging'),
      head: head(),
    })
    console.log(
      `composed ${done.folder}\nwritten: ${done.written.join(', ') || 'none'}\nchange.diff: ${done.diff.length} bytes`,
    )
  } else if (command === 'publish') {
    publish({ staging: arg(0), connectorsDir: SRC, head: head() })
    console.log('published')
  } else if (command === 'report') {
    const text = report(arg(0), SRC)
    if (values.out === undefined) console.log(text)
    else writeFileSync(values.out, text)
  } else throw new Refused(`no command "${command}"\n${USAGE}`)
} catch (error) {
  if (!(error instanceof Refused)) throw error
  console.error(`REFUSED: ${error.message}`)
  process.exit(1)
}
