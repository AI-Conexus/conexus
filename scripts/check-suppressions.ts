// Defect: a lint or type suppression enters without a cause (code C76).
// Refusals are proved by planting each one in check-suppressions.test.ts.
// Revalidate by 2027-04-13, or when Biome or TypeScript gain a second suppression syntax.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { repositoryFiles } from './repository-files.ts'

const root = resolve(process.argv[2] ?? '.')
const SKIPPED = new Set(['node_modules', '.git', 'dist', 'coverage'])
const SOURCE = /\.(?:[cm]?[jt]sx?|css)$/
const SUPPRESSION =
  /^\s*\{?\s*(?:\/\/|\/\*+)\s*(biome-ignore(?:-all|-start|-end)?|@ts-ignore|@ts-expect-error|@ts-nocheck|oxlint-disable(?:-next-line|-line)?)\b(.*)$/
// Workflow files carry zizmor and ShellCheck suppressions as comments, and the checkers' configs
// carry them as `ignore:` blocks, which need a comment line above for the cause.
const WORKFLOW = /^\.github\/.*\.ya?ml$/
const WORKFLOW_SUPPRESSION =
  /(?:#\s*(zizmor:\s*ignore\[[^\]]*\]|shellcheck\s+disable=\S+)(.*)|^(\s*ignore:)\s*$)/
const CAUSE_AFTER_COLON = /^[^:]*:\s*\S/
const CAUSE_AFTER_DASHES = /\s--\s*\S/

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIPPED.has(name)) return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

function hasCause(kind: string, rest: string): boolean {
  if (kind === 'biome-ignore-end') return true
  if (kind.startsWith('biome-ignore')) return CAUSE_AFTER_COLON.test(rest)
  if (kind.startsWith('oxlint-disable')) return CAUSE_AFTER_DASHES.test(rest)
  return rest.replace(/\*\/\s*\}?\s*$/, '').trim().length > 0
}

const problems: string[] = []
for (const path of repositoryFiles(root, () => walk(root))) {
  const file = relative(root, path)
  const workflow = WORKFLOW.test(file)
  if (!workflow && !SOURCE.test(file)) continue
  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((line, index, lines) => {
      const match = line.match(workflow ? WORKFLOW_SUPPRESSION : SUPPRESSION)
      if (match === null) return
      const cause = !workflow
        ? hasCause(match[1] ?? '', match[2] ?? '')
        : match[3] !== undefined
          ? /^\s*#\s*\S/.test(lines[index - 1] ?? '')
          : (match[2] ?? '').replace(/^[\s#]+/, '').length > 0
      if (!cause) problems.push(`suppression-without-cause: ${file}:${index + 1}`)
    })
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check-suppressions: every suppression names its cause')
