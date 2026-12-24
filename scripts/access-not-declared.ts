// Defect: the operations whose contract declares no access are counted by hand, or the list of them
// grows unseen. `node scripts/access-not-declared.ts` rewrites the list beside the server's gate
// from the contract. Over a list that exists it only takes names out: an operation that lost or
// never had its `access` is not added, and access-declared.test.ts fails for it.
// Revalidate by 2027-06-30, or when the list is empty: then delete this script and the list.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Operation } from '@conexus/hub-api'
import * as api from '@conexus/hub-api'
import { isDeclaredOperation } from '@conexus/hub-api'
import { z } from 'zod'

const LIST = join(import.meta.dirname, '../apps/server/src/hub/identity/access-not-declared.json')

const bare = Object.values(api)
  .flatMap((value): Operation[] => (isDeclaredOperation(value) ? [value] : []))
  .filter((operation) => operation.access === undefined)
  .map(({ id }) => id)
  .sort()
const listed = existsSync(LIST)
  ? new Set(z.array(z.string()).parse(JSON.parse(readFileSync(LIST, 'utf8'))))
  : undefined
const kept = listed === undefined ? bare : bare.filter((id) => listed.has(id))
writeFileSync(LIST, `${JSON.stringify(kept, undefined, 2)}\n`)
console.log(`${kept.length} operations declare no access yet`)
