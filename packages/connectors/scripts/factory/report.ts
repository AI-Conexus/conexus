// U4: the offline report of a composed staging: evidence, diff, conformance and what is left to fill.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { sha256 } from './canonical.ts'
import { MANIFEST, Manifest } from './compose.ts'
import { Plan } from './plan.ts'
import { evidenceUrl } from './source.ts'

/** The lines of a folder that hold a `.invalid` address: what the template invented and a person must fill. */
function inventedLines(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, at) =>
          /\.invalid\b/.test(line) ? [`${relative(folder, file)}:${at + 1}`] : [],
        ),
    )
}

function conformance(staging: string, folder: string, id: string): string {
  const test = join(folder, `${id}.test.ts`)
  if (!existsSync(test)) return `not run: ${id}.test.ts is not in the folder`
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', test], {
    cwd: staging,
    encoding: 'utf8',
    env: {},
  })
  function count(word: string) {
    return Number(new RegExp(`^# ${word} (\\d+)$`, 'm').exec(run.stdout)?.[1])
  }
  return `${run.status === 0 ? 'PASS' : 'FAIL'}: ${count('pass')} passed, ${count('fail')} failed (\`${id}.test.ts\`, in staging)`
}

export function report(staging: string, connectorsDir: string): string {
  const plan = Plan.parse(JSON.parse(readFileSync(join(staging, 'plan.json'), 'utf8')))
  const { id } = plan.connector
  const folder = join(staging, 'after', id)
  const manifest = Manifest.parse(JSON.parse(readFileSync(join(folder, MANIFEST), 'utf8')))
  const wiring = ['operations/index.ts', 'definition.ts'].map((file) =>
    readFileSync(join(folder, file), 'utf8'),
  )
  const stat = spawnSync('git', ['diff', '--no-index', '--no-color', '--stat', 'before', 'after'], {
    cwd: staging,
    encoding: 'utf8',
  }).stdout.trim()
  const index = join(connectorsDir, 'index.ts')
  const registered =
    existsSync(index) && readFileSync(index, 'utf8').includes(`./${id}/definition.ts`)
  const invented = inventedLines(folder)
  const rows = plan.operations.map((operation) => {
    const source = plan.sources.find(({ id: sourceId }) => sourceId === operation.source)
    const where =
      source === undefined || operation.evidence === undefined
        ? 'none'
        : `${evidenceUrl(source, operation.evidence)} (${operation.ref})`
    const file = manifest.operations.find(({ id: made }) => made === operation.id)
    const wired = wiring.every((text) => text.includes(operation.id)) ? 'wired' : 'not wired'
    return `| ${operation.id} | ${operation.state === 'review' ? `review: ${operation.reason}` : 'ready'} | ${where} | ${file === undefined ? 'none' : `operations/${operation.id}.ts, ${wired}`} |`
  })
  return `# Factory report: ${id}, plan ${plan.digest}

Laboratory report. It is offline: the fixtures are documentary or synthetic, and no call reached a live provider. Live validation is its own gate with its own authorization.

Approved by ${manifest.approval.approver} at ${manifest.approval.card}, on base ${manifest.base}.

## Sources

${plan.sources.map((source) => `- ${source.id}: https://github.com/${source.repo}/blob/${source.commit}/${source.path} (SHA-256 ${source.sha256})`).join('\n')}

## Operations

| Operation | State | Evidence | Generated file |
| --- | --- | --- | --- |
${rows.join('\n')}

## Diff

\`change.diff\` (SHA-256 ${sha256(readFileSync(join(staging, 'change.diff')))}):

\`\`\`
${stat === '' ? 'no change' : stat}
\`\`\`

## Conformance

${conformance(staging, folder, id)}

## To review beside the diff

- ${registered ? `\`CONNECTORS\` already lists ${id}.` : `\`CONNECTORS\` (\`packages/connectors/src/index.ts\`) does not list ${id}: the registration is manual and shared.`}
- Not generated, by design: \`definition.ts\`, \`operations/index.ts\`, \`fake.ts\`, the recordings and the skill.

## Lines still to fill (\`catalog.test.ts\`, \`.invalid\`)

${invented.length === 0 ? 'none' : invented.map((line) => `- ${line}`).join('\n')}
`
}
