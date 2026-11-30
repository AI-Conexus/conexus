// Defect: a pull request changes the skills or the guides beside product code, or without the
// founder's word recorded in docs/approvals/metodo.md (delivery L20).
// Refusals are proved by planting each one in check-method-freeze.test.ts.
// Revalidate by 2027-05-30, or when L20 changes.
import { resolve } from 'node:path'
import { option, STEP_CARD } from './cli.ts'
import { runCommand } from './command.ts'
import { trackOfFile } from './tracks.ts'

const FROZEN = ['.agents/skills/', 'docs/guides/']
const WORD = 'docs/approvals/metodo.md'
const CARDS = 'docs/steps/'

const base = option('--base')
if (base === undefined) {
  console.error('check-method-freeze: --base <ref> is required')
  process.exit(2)
}
const root = resolve(option('--root') ?? '.')

function diff(...args: string[]): string[] {
  return runCommand('git', ['diff', '--name-only', '--no-renames', ...args, `${base}...HEAD`], {
    cwd: root,
  })
    .split('\n')
    .filter(Boolean)
}

const changed = diff()
const method = changed.filter((file) => FROZEN.some((prefix) => file.startsWith(prefix)))
if (method.length === 0) {
  console.log('check-method-freeze: the method is untouched')
  process.exit(0)
}
const closing = diff('--diff-filter=D').some(
  (file) => file.startsWith(CARDS) && STEP_CARD.test(file.slice(CARDS.length)),
)
if (closing) {
  console.log('check-method-freeze: a step closing changes the method (L19)')
  process.exit(0)
}
const product = changed.filter((file) => trackOfFile(file) !== undefined)
if (product.length > 0) {
  console.error(`method-change-with-product: ${product.join(', ')}`)
  process.exit(1)
}
if (!changed.includes(WORD)) {
  console.error(`method-change-without-word: ${method.join(', ')}`)
  process.exit(1)
}
console.log('check-method-freeze: a method change with the founder word')
