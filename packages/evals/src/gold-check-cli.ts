import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { CompanyId } from '@conexus/contracts'
import { readDatasetFile } from './dataset.ts'
import { checkGoldOnLake, GoldCheckFailed, writeReceipt } from './gold-check.ts'
import { hubLake } from './lake.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    origin: { type: 'string' },
    company: { type: 'string' },
    lake: { type: 'string' },
    'cookie-file': { type: 'string' },
  },
})
const [path] = positionals
const cookieFile = values['cookie-file']
if (!path || !values.origin || !values.company || !values.lake || !cookieFile) {
  console.error(
    'usage: pnpm --filter @conexus/evals gold:check <dataset.json> --origin <hub> --company <id> --lake <name> --cookie-file <file with the Cookie header value>',
  )
  process.exit(2)
}

const cookie = (await readFile(cookieFile, 'utf8')).trim()
const { file, digest } = await readDatasetFile(path)
const lake = hubLake({
  origin: values.origin,
  companyId: CompanyId.parse(values.company),
  cookie,
  send: globalThis.fetch,
})
const receipt = await checkGoldOnLake(file, digest, lake, { lakeName: values.lake, paceMs: 2200 })
try {
  await writeReceipt(join(dirname(path), `gold-check.${values.lake}.json`), receipt)
} catch (error) {
  if (error instanceof GoldCheckFailed) {
    console.error(
      `${error.code} ${error.externalId} (${receipt.mismatches.length} of ${receipt.items} differ)`,
    )
    process.exit(1)
  }
  throw error
}
console.log(`GOLD_CHECK ${receipt.items}/${receipt.items} lake=${values.lake}`)
