// What the two delivery gates that read GitHub share.
import { z } from 'zod'
import { runCommand } from './command.ts'

export function gh(...args: string[]): string {
  return runCommand('gh', args, { cwd: process.cwd(), stderr: 'pipe' })
}

export function repository(): string {
  const name = process.env.GITHUB_REPOSITORY
  if (name === undefined || name === '') {
    console.error('GITHUB_REPOSITORY is required')
    process.exit(2)
  }
  return name
}

const Comment = z.object({ login: z.string(), body: z.string() })
type Comment = z.infer<typeof Comment>

/** The comments of an issue or a pull request, oldest first. */
export function commentsOf(number: string): Comment[] {
  return gh(
    'api',
    '--paginate',
    `repos/${repository()}/issues/${number}/comments`,
    '--jq',
    '.[] | {login: .user.login, body: (.body // "")} | @json',
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => Comment.parse(JSON.parse(line)))
}

/** Only an account with write access counts: anyone may comment on a public repository. */
export function mayWrite(login: string): boolean {
  const permission = gh(
    'api',
    `repos/${repository()}/collaborators/${encodeURIComponent(login)}/permission`,
    '--jq',
    '.permission',
  ).trim()
  return permission === 'admin' || permission === 'write'
}

/** The lines a person reads: quoted and fenced text is someone else's words or an example. */
export function ownLines(body: string): string[] {
  return body
    .replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
}
