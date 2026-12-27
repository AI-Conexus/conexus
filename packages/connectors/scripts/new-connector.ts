// `pnpm run new-connector <id> "<Name>"` copies the template connector, src/meu-sistema/, under the
// new id. The template is a connector like any other, so the same checks keep it true.
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { ConnectorId } from '@conexus/connector-sdk'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    into: { type: 'string', default: join(import.meta.dirname, '../src') },
    help: { type: 'boolean' },
  },
})
const [id = '', name = ''] = positionals

function refuse(detail: string): never {
  console.error(`new-connector: ${detail}`)
  process.exit(1)
}

if (values.help || positionals.length !== 2) refuse('usage: pnpm run new-connector <id> "<Name>"')
if (!ConnectorId.safeParse(id).success)
  refuse(`"${id}" is no id: 2 to 32 of a-z, 0-9 and -, a letter first, like google-agenda`)
if (!/^[\p{L}\p{N}][\p{L}\p{N} .&-]*$/u.test(name))
  refuse(`"${name}" is no name: letters, digits, space, . & -, a letter or a digit first`)
const folder = join(values.into, id)
if (existsSync(folder)) refuse(`${folder} exists already`)

const variable = id.replace(/-+(.?)/g, (_, next: string) => next.toUpperCase())

cpSync(join(import.meta.dirname, '../src/meu-sistema'), folder, { recursive: true })
renameSync(join(folder, 'meu-sistema.test.ts'), join(folder, `${id}.test.ts`))
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = join(entry.parentPath, entry.name)
  const text = readFileSync(file, 'utf8')
    .replaceAll('meu-sistema', id)
    .replaceAll('meuSistema', variable)
    .replaceAll('Meu Sistema', name)
  writeFileSync(file, text)
}

console.log(`Made packages/connectors/src/${id}/, a connector of an invented system that passes the conformance.

1. See it in Dados, Fontes, Conectores: in packages/connectors/src/index.ts, add ${variable} to CONNECTORS and
   import { ${variable} } from './${id}/definition.ts'
2. Make it real: node --test packages/connectors/src/catalog.test.ts lists each line that still
   holds a value of the template. The guide is .agents/skills/conexus-connector/references/add.md`)
