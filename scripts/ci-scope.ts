// Defect: a pull request skips a suite whose package depends on what it changed, or the merge queue
// runs less than everything. The `scope` job of ci.yml runs this file. The areas come from the pnpm
// workspace graph: `pnpm ls --filter '...[<commit>]'` lists the projects with a changed file and every
// project that depends on one. A file outside every package belongs to the root project, so a change
// to it (lockfile, root config, a workflow, scripts/, tests/, infra/) turns every area on. So does a
// run that is no pull request (FULL), and a change the graph cannot be asked about.
// The graph knows declared dependencies only: a test that reads another package's file by path is
// caught in the merge queue, which runs everything.
// It reads only Node's own modules: the job installs no dependency. Proved in ci-scope.test.ts and
// ci-areas.test.ts. Revalidate by 2027-06-25, or when pnpm's changed-since filter changes.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { relative } from 'node:path'

// The documents no suite reads: a change only to them selects no project. The `check` job, which
// always runs, holds them, and the `site` job asks for its own.
const DOCUMENTS = ['docs/**', '.agents/**', '{AGENTS,CLAUDE,README,PRODUCT}.md']

// A rename counts its old path too: the package a file left has changed.
const GIT = {
  ...process.env,
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'diff.renames',
  GIT_CONFIG_VALUE_0: 'false',
}

function run(command: string, args: string[]): string {
  return execFileSync(command, args, { encoding: 'utf8', env: GIT }).trim()
}

/**
 * The folders of the projects the change since `base` reaches ('' is the root project), or
 * `undefined` when that means everything.
 */
function reached(base: string): string[] | undefined {
  try {
    const from = run('git', ['merge-base', base, 'HEAD'])
    const changed = run('git', ['diff', '--name-only', from, 'HEAD'])
    if (changed === '') return undefined
    const folders = run('pnpm', [
      'ls',
      '--recursive',
      '--depth=-1',
      '--parseable',
      `--filter=...[${from}]`,
      ...DOCUMENTS.map((pattern) => `--changed-files-ignore-pattern=${pattern}`),
    ])
      .split('\n')
      .filter(Boolean)
      .map((folder) => relative(process.cwd(), folder))
    // The Lab's set is written by the Python generator, whose test reads it by a path the graph does not see.
    if (changed.split('\n').includes('packages/evals/fixtures/lab-pt.dataset.json')) {
      folders.push('apps/extraction')
    }
    return folders.includes('') ? undefined : folders
  } catch (error) {
    console.log(`::warning title=scope::every area runs: ${String(error)}`)
    // biome-ignore lint/plugin: an unknown scope runs every area, the safe answer, and the warning says why (C53)
    return undefined
  }
}

const folders = process.env.FULL === 'true' ? undefined : reached(process.env.BASE ?? '')

function has(project: string): boolean {
  return folders === undefined || folders.includes(project)
}

const server = has('apps/server')
const web = has('apps/web')
const areas = Object.entries({
  code: folders === undefined || folders.length > 0,
  server,
  web,
  extraction: has('apps/extraction'),
  // The Hub's image holds the server, the web and the packages they depend on.
  image: server || web,
  connectors: has('packages/connectors'),
}).map(([area, on]) => `${area}=${on}`)

appendFileSync(process.env.GITHUB_OUTPUT ?? '/dev/stdout', `${areas.join('\n')}\n`)
appendFileSync(process.env.GITHUB_STEP_SUMMARY ?? '/dev/stdout', `Run: ${areas.join(' ')}\n`)
