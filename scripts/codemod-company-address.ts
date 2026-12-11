// Card #2136, unit 6: a company's Hub address starts with its nickname, `/<nickname>/...`, not
// `/companies/<id>/...`; a Projeto is addressed by its address name and a connection by its slug. The
// mechanical part of that change, rerun when the routes moved under it, on the commit below its own
// (main and the Projeto's address name), with the web as that commit has it:
//   git checkout HEAD -- apps/web tests/e2e && pnpm run codemod:company-address
// then the pull request's later commit, written by hand, goes on top. It moves the company's route
// files with scripts/codemod-web.ts, rewrites every route path and route id, turns a link's
// `companyId` into the company of the page it is on (the router keeps a parameter the link leaves
// out), a Projeto's id into its address name and a connection's id into its slug, makes the screens
// read the ids from their route's context, and writes the route tree again. Each change it cannot
// make alone is printed, for the hand. Run again, it finds nothing to do.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Hand } from './codemod-company-links.ts'
import { astEdited, fromContext } from './codemod-company-links.ts'
import { isCode } from './codemod-imports.ts'

const WEB = 'apps/web'
const ROUTES = `${WEB}/src/routes/_app`
const TREE = `${WEB}/src/routeTree.gen.ts`
const HOUSE = '/$company'
/**
 * Files whose links to a company sit outside its frame, or lead to another company: they keep its
 * id, as `/companies/<id>/...` opens a company by its id and goes to its nickname's address.
 */
const OTHER_COMPANY = [
  `${WEB}/src/hub/connectors/components/sign-in-return.tsx`,
  `${WEB}/src/hub/identity/components/company-switcher.tsx`,
  `${WEB}/src/hub/identity/components/invitation.tsx`,
  `${WEB}/src/hub/identity/components/welcome-team.tsx`,
  `${WEB}/src/hub/identity/utils/enter-company.ts`,
  `${WEB}/src/hub/operations/components/central-header.tsx`,
  `${ROUTES}/index.tsx`,
  `${ROUTES}/welcome/$companyId/index.tsx`,
]
/** The test of a screen outside the frame, whose links keep the id. */
const BY_ID_TESTS = [`${WEB}/src/hub/connectors/components/sign-in-return.test.tsx`]

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
}

function listed(...where: string[]): string[] {
  return git('ls-files', '-z', '--', ...where)
    .split('\0')
    .filter(Boolean)
}

/** Where a route file of the company goes: under `$company`, the welcome under `welcome/$companyId`. */
function destinationOf(file: string): string | undefined {
  const welcome = `${ROUTES}/companies/$companyId_/welcome/`
  const house = `${ROUTES}/companies/$companyId/`
  if (file.startsWith(welcome)) return `${ROUTES}/welcome/$companyId/${file.slice(welcome.length)}`
  if (!file.startsWith(house)) return undefined
  const rest = file
    .slice(house.length)
    .replace(/^projects\/\$projectId/, () => 'projects/$project')
    .replace(/^integrations\.\$connectionId/, () => 'integrations.$connection')
  return `${ROUTES}/$company/${rest}`
}

function moveRoutes(): void {
  const moves = listed(`${ROUTES}/companies`).flatMap((from) => {
    const to = destinationOf(from)
    return to === undefined ? [] : [{ from, to }]
  })
  if (moves.length === 0) return
  const list = join(mkdtempSync(join(tmpdir(), 'company-address-')), 'moves.json')
  writeFileSync(list, JSON.stringify(moves))
  execFileSync('node', ['scripts/codemod-web.ts', list], { stdio: 'inherit' })
}

/** The paths, ids and test addresses that only change their words. */
const WORDS: [RegExp, string][] = [
  [/\/_app\/companies\/\$companyId_\/welcome/g, '/_app/welcome/$companyId'],
  [/\/companies\/\$companyId\/welcome/g, '/welcome/$companyId'],
  [/\/_app\/companies\/\$companyId(?![\w$])/g, '/_app/$company'],
  [/\/projects\/\$projectId(?=[_/'"`]|$)/gm, '/projects/$project'],
  [/\/integrations\/\$connectionId(?=['"`/]|$)/gm, '/integrations/$connection'],
]
/** A template literal's text, written with `#` for its `$`. */
function template(text: string): string {
  return text.replaceAll('#', '$$$$')
}
/** A test opens a page at the address the Hub now gives it. */
const TEST_WORDS: [RegExp, string][] = [
  [/(?<!\/api)\/companies\/\$\{COMPANY\.id\}\/welcome/g, template('/welcome/#{COMPANY.id}')],
  [/(?<!\/api)\/companies\/\$\{COMPANY\.id\}/g, template('/#{COMPANY.nickname}')],
  [/(\$\{COMPANY\.nickname\}\/projects\/)\$\{(\w+)\.id\}/g, template('$1#{$2.addressName}')],
]

function reworded(file: string, text: string): string {
  let out = text
  const words = BY_ID_TESTS.includes(file) ? WORDS : [...WORDS, ...TEST_WORDS]
  for (const [from, to] of words) out = out.replace(from, to)
  if (OTHER_COMPANY.includes(file)) return out
  return out.replace(/\/companies\/\$companyId(?![\w$])/g, () => HOUSE)
}

function rewrite(): string[] {
  const hands: Hand[] = []
  const changed: string[] = []
  for (const file of listed(WEB, 'tests/e2e')) {
    if (!isCode(file) || file === TREE) continue
    const text = readFileSync(file, 'utf8')
    const worded = reworded(file, text)
    const linked = file.startsWith(`${WEB}/src/`) ? astEdited(file, worded, hands) : worded
    const next = fromContext(file, linked)
    if (next === text) continue
    writeFileSync(file, next)
    changed.push(file)
  }
  for (const hand of hands) console.log(`by hand: ${hand.file}:${hand.line} ${hand.why}`)
  return changed
}

/** The route tree, written by the plugin and options of apps/web/vite.config.ts, as its build does. */
const WRITE_TREE = `
import config from './vite.config.ts'
const plugin = config.plugins.flat().find((one) => one?.name === 'tanstack:router-generator')
await plugin.configResolved({ root: process.cwd() })
`

function writeTree(): void {
  execFileSync('node', ['--input-type=module', '-e', WRITE_TREE], { cwd: WEB, stdio: 'inherit' })
}

function main(): void {
  moveRoutes()
  const changed = rewrite()
  writeTree()
  const written = [...changed, TREE]
  spawnSync('pnpm', ['exec', 'biome', 'check', '--write', '--no-errors-on-unmatched', ...written], {
    stdio: 'inherit',
  })
  console.log(`${changed.length} files rewritten`)
}

main()
