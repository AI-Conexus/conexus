import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// The repository's own .jscpd.json over a planted tree: `pnpm run duplication` refuses a new clone.
const ROOT = join(import.meta.dirname, '..')
const JSCPD = join(ROOT, 'node_modules/.bin/jscpd')

const BLOCK = `export function total(orders: readonly { price: number; amount: number }[], rate: number) {
  let sum = 0
  for (const order of orders) {
    if (order.amount <= 0) continue
    const gross = order.price * order.amount
    const discounted = order.amount > 10 ? gross * (1 - rate) : gross
    sum += Math.round(discounted * 100) / 100
  }
  const shipping = sum > 500 ? 0 : 25
  return { sum, shipping, total: sum + shipping }
}
`

const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function plant(dir: string, path: string): void {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), BLOCK)
}

function jscpd(dir: string, ...args: string[]) {
  const run = spawnSync(JSCPD, [...args, '.'], { cwd: dir, encoding: 'utf8', timeout: 60_000 })
  return { status: run.status, output: run.stdout + run.stderr }
}

/** A tree with one copy of the block and a baseline recorded over it. */
function recorded(): string {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-duplication-'))
  dirs.push(dir)
  copyFileSync(join(ROOT, '.jscpd.json'), join(dir, '.jscpd.json'))
  plant(dir, 'apps/server/src/orders.ts')
  assert.equal(jscpd(dir, '--update-baseline').status, 0)
  return dir
}

test('a second copy of a block in production code is refused', () => {
  const dir = recorded()
  plant(dir, 'apps/web/src/basket.ts')
  const run = jscpd(dir)
  assert.equal(run.status, 1, run.output)
  assert.match(run.output, /1 new clones/)
})

test('a copy in a test or a test helper is not counted', () => {
  const dir = recorded()
  plant(dir, 'apps/web/src/basket.test.ts')
  plant(dir, 'apps/web/src/test-basket.ts')
  const run = jscpd(dir)
  assert.equal(run.status, 0, run.output)
})
