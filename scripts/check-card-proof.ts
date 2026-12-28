// Defect: a full-risk card is closed before the test Hub proved it (delivery L17). A card closed as
// completed, whose body starts with `Risk: full`, is reopened with one comment unless an account
// with write access recorded the proof line, one line on its own:
//   Proof passed: version <tag or commit>, https://teste.conexus.fun
// A card closed as not planned or as a duplicate is left alone, as is an issue with no `Risk:` line.
// Refusals are proved by planting each one in check-card-proof.test.ts.
// Revalidate by 2027-06-28, or when L17 or the test Hub's address changes.
import { z } from 'zod'
import { option } from './cli.ts'
import { commentsOf, gh, mayWrite, ownLines, repository } from './github.ts'

const VERSION = String.raw`(v\d+\.\d+\.\d+(-\d+-g[0-9a-f]+)?|[0-9a-f]{7,40})`
const PROOF = new RegExp(
  String.raw`^Proof passed: version ${VERSION}, https://teste\.conexus\.fun/?\.?$`,
)

const Issue = z.object({
  state: z.string(),
  state_reason: z.string().nullable(),
  body: z.string().nullable(),
})

function main(): void {
  const number = option('--issue')
  if (number === undefined) {
    console.error('check-card-proof: --issue <number> is required')
    process.exit(2)
  }
  const issue = Issue.parse(JSON.parse(gh('api', `repos/${repository()}/issues/${number}`)))
  const full = /^\**Risk:\**\s*full\b/i.test(issue.body?.trimStart() ?? '')
  if (issue.state !== 'closed' || issue.state_reason !== 'completed' || !full) {
    console.log('check-card-proof: not a full-risk card closed as completed')
    return
  }
  const proved = commentsOf(number).some(
    ({ login, body }) =>
      ownLines(body).some((line) => PROOF.test(line.replace(/[*`]/g, '').trim())) &&
      mayWrite(login),
  )
  if (proved) {
    console.log('check-card-proof: the card carries its proof line')
    return
  }
  gh(
    'issue',
    'reopen',
    number,
    '--repo',
    repository(),
    '--comment',
    'Reopened: a full-risk card closes only with its proof (delivery L17). Comment the line `Proof passed: version <tag or commit>, https://teste.conexus.fun` with the version that was proved, then close it again.',
  )
  console.log(`check-card-proof: reopened #${number}`)
}

if (import.meta.main) main()
