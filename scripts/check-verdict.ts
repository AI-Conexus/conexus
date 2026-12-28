// Defect: a full-risk pull request enters `main` at a head no review approved (delivery L9, L13).
// The verdict is the comment conexus-review posts: `Reviewed: <head commit>` and `approve` under
// `## Verdict`, or on a `Verdict:` line. The newest verdict by an account with write access must
// approve exactly the head. A rebase or a merge of `main` into the branch makes a new head, so it
// needs a new verdict. In the merge queue the head is read from the pull request the group is for,
// so a later "request changes" still stops it. The gate cannot tell the builder from the reviewer
// when both post with one account.
// Risk is read from the changed files, as delivery L30 says the list alone decides. A pull request
// that changes only releases/note.md is a release on the founder's order (L17), not a build.
// Refusals are proved by planting each one in check-verdict.test.ts.
// Revalidate by 2027-06-28, or when L30's list or the verdict template changes.
import { resolve } from 'node:path'
import { option } from './cli.ts'
import { runCommand } from './command.ts'
import { commentsOf, gh, mayWrite, ownLines, repository } from './github.ts'

export const LOW_WEB_FEATURES = [
  'access',
  'apps',
  'connectors',
  'identity',
  'model-accounts',
  'network',
  'operations',
  'projects',
  'saved-queries',
  'transformation',
]

const FULL_IN_WEB = [
  /^apps\/web\/(AGENTS\.md|index\.html|vite\.config\.ts|package\.json)$/,
  /^apps\/web\/src\/routes\//,
  /^apps\/web\/src\/lib\/(auth-client|auth-failures|hub|storage)\.ts$/,
  new RegExp(`^apps/web/src/features/(${LOW_WEB_FEATURES.join('|')})/`),
  /^apps\/web\/src\/features\/data\/components\/export-reads\.tsx$/,
]

function isLow(file: string): boolean {
  if (file.startsWith('apps/web/')) return !FULL_IN_WEB.some((full) => full.test(file))
  if (file.startsWith('docs/')) return !file.startsWith('docs/guides/')
  return file.startsWith('knowledge/') || /^(DESIGN|PRODUCT|README)\.md$/.test(file)
}

type Verdict = { login: string; reviewed: string | undefined; approves: boolean }

function verdictIn(login: string, body: string): Verdict | undefined {
  const lines = ownLines(body)
    .map((line) => line.trim())
    .filter(Boolean)
  const plain = lines.map((line) => line.replace(/[*_`]/g, ''))
  const reviewed = plain.join('\n').match(/\bReviewed:\s*([0-9a-f]{40})\b/)?.[1]
  const said = plain.flatMap((line, at) => {
    if (/^#+\s*Verdict$/i.test(line)) return [plain[at + 1] ?? '']
    const inline = line.match(/^Verdict:\s*(.*)$/i)?.[1]
    return inline === undefined ? [] : [inline]
  })
  // Only a verdict line makes a verdict: a comment that just names a commit cancels nothing.
  if (said.length === 0) return undefined
  const approves = said.every((words) => /^approve\b/i.test(words))
  return { login, reviewed, approves }
}

function refuse(detail: string): never {
  console.error(`check-verdict: ${detail}`)
  process.exit(1)
}

function main(): void {
  const base = option('--base')
  const number =
    option('--pr') ?? process.env.QUEUE_REF?.match(/\/pr-(\d+)-/)?.[1] ?? process.env.PR
  if (base === undefined || number === undefined || number === '') {
    console.error('check-verdict: --base <ref> and a pull request number are required')
    process.exit(2)
  }
  const root = resolve(option('--root') ?? '.')
  const changed = runCommand('git', ['diff', '--name-only', '--no-renames', `${base}...HEAD`], {
    cwd: root,
  })
    .split('\n')
    .filter(Boolean)
  if (changed.every(isLow)) {
    console.log('check-verdict: low risk, no verdict required')
    return
  }
  if (changed.join() === 'releases/note.md') {
    console.log('check-verdict: a release note alone, no verdict required')
    return
  }

  const head =
    process.env.HEAD_SHA ||
    gh('api', `repos/${repository()}/pulls/${number}`, '--jq', '.head.sha').trim()
  const newest = commentsOf(number)
    .flatMap(({ login, body }) => verdictIn(login, body) ?? [])
    .toReversed()
    .find((verdict) => mayWrite(verdict.login))
  const wanted = `post a verdict with \`Reviewed: ${head}\` and \`approve\` under \`## Verdict\`, then rerun this job (conexus-review)`
  if (newest === undefined) refuse(`full risk and no verdict: ${wanted}`)
  if (!newest.approves) refuse(`the newest verdict does not approve: ${wanted}`)
  if (newest.reviewed !== head) {
    refuse(`the newest verdict approves ${newest.reviewed ?? 'no commit'}, not the head: ${wanted}`)
  }
  console.log(`check-verdict: ${newest.login} approved the head ${head}`)
}

if (import.meta.main) main()
