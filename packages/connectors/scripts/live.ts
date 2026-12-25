// `connector-live`: the proof of one connector on the real system, gate 2. It runs only on the
// reviewed commit, with the keys of a released test account, and prints names, counts and codes. The
// real bodies and the labels stay in the folder `--out`, outside the repository.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { Connector } from '@conexus/connectors'
import { CONNECTORS } from '@conexus/connectors'
import { z } from 'zod'
import { Refused, readFacts } from './facts.ts'
import { judge } from './live-judge.ts'
import type { LiveDeps, Login, Observed } from './live-run.ts'
import { observe } from './live-run.ts'

const USAGE = `usage: pnpm run connector-live <id> --at <reviewed commit> --keys <file> --out <folder>
  --at <commit>          the commit the review approved; it must be HEAD, with nothing uncommitted
  --facts <file>         another facts.json than the connector's own: its allowed addresses
  --keys <file>          outside the repository: {"<id>":{"clientId":"…","clientSecret":"…"}} for a
                         login on the system's page, {"<field>":"…"} for pasted fields
  --out <folder>         outside the repository: the real bodies and what was observed
  --filter <read>.<input>=<value>   the value a filter is asked with
  --screen <line>=<count>           what the system's screen shows, e.g. table.registros=25
  --keep-login           do not log out at the end
  --port <n>             the local address the login returns to (8765)
With --screen and no --at, judges again what --out holds and calls nothing.
Exits 1 when a line is different. "Not proved" never counts as passed.`

const ROOT = join(import.meta.dirname, '..', '..', '..')
const RETURN_PATH = '/integrations/return'
const LOGIN_MINUTES = 10

function outside(path: string, flag: string): string {
  const inside = relative(ROOT, resolve(path))
  if (!inside.startsWith('..') && !isAbsolute(inside))
    throw new Refused(`${flag} must be outside the repository: what it holds is real`)
  return resolve(path)
}

function git(...args: string[]): string {
  return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim()
}

/** Gate 2 proves the code a review approved, and no other. */
export function assertReviewed(at: string, run: typeof git = git): string {
  const reviewed = run('rev-parse', '--verify', `${at}^{commit}`)
  if (run('rev-parse', 'HEAD') !== reviewed || run('status', '--porcelain') !== '')
    throw new Refused(
      `check out ${at} with nothing uncommitted: the proof runs on the reviewed commit`,
    )
  return reviewed
}

function pairs(given: readonly string[], flag: string): Record<string, string> {
  return Object.fromEntries(
    given.map((one) => {
      const at = one.indexOf('=')
      if (at < 1) throw new Refused(`${flag} takes <name>=<value>`)
      return [one.slice(0, at), one.slice(at + 1)]
    }),
  )
}

function counts(given: readonly string[]): Record<string, number> {
  return Object.fromEntries(
    Object.entries(pairs(given, '--screen')).map(([name, value]) => [
      name,
      z.coerce.number().int().min(0).parse(value),
    ]),
  )
}

/** The keys file, never quoted: a parse error of its text would print a secret. */
function keysOf(connector: Connector, file: string, port: number): Login {
  const text = readFileSync(outside(file, '--keys'), 'utf8')
  const wrong = new Refused(`--keys is not the file ${connector.id}'s login takes (see --help)`)
  let held: unknown
  try {
    held = z.unknown().parse(JSON.parse(text))
  } catch {
    throw wrong
  }
  if (connector.auth.kind === 'client_credentials') {
    const credential = z.record(z.string(), z.string()).safeParse(held)
    if (!credential.success) throw wrong
    return { kind: 'credential', credential: credential.data }
  }
  const App = z.object({ clientId: z.string().min(1), clientSecret: z.string().min(1) })
  const app = z.record(z.string(), App).safeParse(held).data?.[connector.id]
  if (app === undefined) throw wrong
  const verifier = randomBytes(32).toString('base64url')
  return {
    kind: 'oauth',
    app,
    redirectUri: `http://localhost:${port}${RETURN_PATH}`,
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    consent: (page, state) => returned(page, state, port),
  }
}

/** Shows the system's login page and waits for the browser to come back with its code. */
async function returned(page: URL, state: string, port: number): Promise<string> {
  const server = createServer()
  const code = new Promise<string>((done, fail) => {
    server.once('error', fail)
    server.on('request', (incoming, outgoing) => {
      const url = new URL(incoming.url ?? '/', `http://localhost:${port}`)
      const found = url.pathname === RETURN_PATH ? url.searchParams.get('code') : null
      if (found === null || url.searchParams.get('state') !== state) {
        outgoing.writeHead(404).end()
        return
      }
      outgoing.writeHead(200, { 'content-type': 'text/plain' }).end('Pode fechar esta aba.')
      done(found)
    })
    setTimeout(
      () => fail(new Refused(`nobody logged in within ${LOGIN_MINUTES} minutes`)),
      LOGIN_MINUTES * 60_000,
    ).unref()
    server.listen(port, '127.0.0.1')
  })
  console.log(`Open this address and log in with the test account:\n${page.href}`)
  try {
    return await code
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

/** Prints each line and the total; true when nothing is different. */
function report(observed: readonly Observed[], screen: Record<string, number>): boolean {
  const lines = judge(observed, screen)
  for (const { verdict, name, why } of lines) console.log(`  ${verdict} ${name}: ${why}`)
  function count(verdict: string): number {
    return lines.filter((line) => line.verdict === verdict).length
  }
  console.log(
    `connector-live: equal ${count('EQUAL')}, different ${count('DIFFERENT')}, not proved ${count('NOT PROVED')}, done ${count('DONE')}`,
  )
  return count('DIFFERENT') === 0
}

const OPTIONS = {
  at: { type: 'string' },
  keys: { type: 'string' },
  out: { type: 'string' },
  facts: { type: 'string' },
  filter: { type: 'string', multiple: true },
  screen: { type: 'string', multiple: true },
  'keep-login': { type: 'boolean' },
  port: { type: 'string' },
  help: { type: 'boolean' },
} as const

type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>
>['values']

/** What a test puts in place of the network, the list, git and the login. */
type Doors = Readonly<{
  fetch?: LiveDeps['fetch']
  connectors?: readonly Connector[]
  reviewed?: (at: string) => string
  login?: Login
}>

/** The counts a run saved, read back to be judged again with nothing called. */
function savedRun(out: string, id: string): readonly Observed[] {
  return z
    .object({
      connector: z.literal(id),
      // This tool wrote the file.
      observed: z.array(z.custom<Observed>((one) => typeof one === 'object' && one !== null)),
    })
    .parse(JSON.parse(readFileSync(join(out, 'observed.json'), 'utf8'))).observed
}

/** The run on the system: what it saw is saved before it is judged. */
async function prove(
  connector: Connector,
  a: Readonly<{ at: string; out: string; values: Values; doors: Doors }>,
): Promise<readonly Observed[]> {
  const { at, out, values, doors } = a
  const { id } = connector
  const commit = (doors.reviewed ?? assertReviewed)(at)
  const facts = readFacts(values.facts ?? join(ROOT, 'packages/connectors/src', id, 'facts.json'))
  if (facts === undefined) throw new Refused(`${id} has no facts.json: it has not passed gate 1`)
  const login =
    doors.login ??
    keysOf(
      connector,
      values.keys ?? assertPresent('--keys'),
      z.coerce
        .number()
        .int()
        .parse(values.port ?? 8765),
    )
  mkdirSync(join(out, 'bodies'), { recursive: true })
  let kept = 0
  const observed = await observe(connector, {
    fetch: doors.fetch ?? ((request) => fetch(request)),
    origins: facts.origins,
    login,
    filters: pairs(values.filter ?? [], '--filter'),
    keep(name, answer) {
      kept += 1
      const file = `${String(kept).padStart(3, '0')}-${name.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.json`
      writeFileSync(join(out, 'bodies', file), JSON.stringify(answer), { mode: 0o600 })
    },
    keepLogin: values['keep-login'] === true,
    now: () => new Date(),
  })
  const run = { connector: id, commit, observed }
  writeFileSync(join(out, 'observed.json'), `${JSON.stringify(run, null, 2)}\n`)
  console.log(`${id} at ${commit.slice(0, 9)}; the bodies and the table labels are in ${out}`)
  return observed
}

export async function main(args: string[], doors: Doors = {}): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS })
  const [id] = positionals
  if (values.help || id === undefined || values.out === undefined) {
    console.log(USAGE)
    return values.help ? 0 : 1
  }
  const connector = (doors.connectors ?? CONNECTORS).find((one) => one.id === id)
  if (connector === undefined) throw new Refused(`no connector ${id}`)
  const out = outside(values.out, '--out')
  const screen = counts(values.screen ?? [])
  if (values.at === undefined && values.screen === undefined)
    throw new Refused('--at <reviewed commit> is needed to run')
  const observed =
    values.at === undefined
      ? savedRun(out, id)
      : await prove(connector, { at: values.at, out, values, doors })
  return report(observed, screen) ? 0 : 1
}

function assertPresent(flag: string): never {
  throw new Refused(`${flag} is needed to run`)
}

if (import.meta.main)
  process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
    // Only the kit's own refusals are quoted: any other message may hold a value of the answer.
    console.error(
      error instanceof Refused
        ? error.message
        : `connector-live stopped: ${error instanceof Error ? error.name : typeof error}`,
    )
    return 1
  })
