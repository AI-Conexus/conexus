// Defect: the operations whose contract declares no access, or whose write declares nothing about
// another person's change, are counted by hand, or the lists of them grow unseen.
// `node scripts/not-declared.ts` rewrites both lists beside the server's gate from the contract.
// Over a list that exists it only takes names out: an operation that lost or never had its
// declaration is not added, and access-declared.test.ts or write-declared.test.ts fails for it.
// Revalidate by 2027-06-30, or when both lists are empty: then delete this script and the lists.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Operation } from '@conexus/contracts'
import * as api from '@conexus/contracts'
import { isDeclaredOperation } from '@conexus/contracts'
import { z } from 'zod'

const operations = Object.values(api).flatMap((value): Operation[] =>
  isDeclaredOperation(value) ? [value] : [],
)

function shrink(file: string, still: (operation: Operation) => boolean, what: string): void {
  const path = join(import.meta.dirname, '../apps/server/src/platform/identity', file)
  const bare = operations
    .filter(still)
    .map(({ id }) => id)
    .sort()
  const listed = existsSync(path)
    ? new Set(z.array(z.string()).parse(JSON.parse(readFileSync(path, 'utf8'))))
    : undefined
  const kept = listed === undefined ? bare : bare.filter((id) => listed.has(id))
  writeFileSync(path, `${JSON.stringify(kept, undefined, 2)}\n`)
  console.log(`${kept.length} ${what}`)
}

shrink(
  'access-not-declared.json',
  (operation) => operation.access === undefined,
  'operations declare no access yet',
)
shrink(
  'write-not-declared.json',
  (operation) => operation.method !== 'GET' && operation.write === undefined,
  'writes declare nothing about another change yet',
)
