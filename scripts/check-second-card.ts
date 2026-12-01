// Defect: a second step card of one track waits in docs/steps/ beside the one in construction
// (delivery L5). A draft pull request may hold it, and CONEXUS_DRAFT says whether this one is.
// This is waiting for the process, not broken code, so CI reports it in its own check, `processo`.
// Refusals are proved by planting each one in check-second-card.test.ts.
// With --base, a card the pull request adds must name its track in a `Trilho:` line (delivery L1);
// older cards keep the track they have.
// Revalidate by 2027-04-13, or when the track list in delivery L5 changes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { declaredTrack, option, STEP_CARD } from './cli.ts'
import { runCommand } from './command.ts'
import { cardsInConstruction } from './tracks.ts'

const base = option('--base')
const root = resolve(
  process.argv.slice(2).find((arg) => !arg.startsWith('--') && arg !== base) ?? '.',
)
const draft = process.env.CONEXUS_DRAFT === 'true'
const stepsDir = join(root, 'docs/steps')

const byTrack = new Map<string, string[]>()
for (const [name, track] of cardsInConstruction(
  root,
  existsSync(stepsDir) ? readdirSync(stepsDir) : [],
)) {
  byTrack.set(track, [...(byTrack.get(track) ?? []), `docs/steps/${name}`])
}
const added =
  base === undefined
    ? []
    : runCommand(
        'git',
        [
          'diff',
          '--name-only',
          '--diff-filter=A',
          '--no-renames',
          `${base}...HEAD`,
          '--',
          'docs/steps',
        ],
        { cwd: root },
      )
        .split('\n')
        .filter((file) => STEP_CARD.test(file.slice('docs/steps/'.length)))
const problems = [
  ...[...byTrack]
    .filter(([, list]) => list.length > 1 && !draft)
    .map(([track, list]) => `second-card: docs/steps: ${track}: ${list.join(', ')}`),
  ...added
    .filter(
      (file) => declaredTrack(basename(file), readFileSync(join(root, file), 'utf8')) === undefined,
    )
    .map(
      (file) =>
        `second-card: ${file}: a new card needs a "Trilho:" line, dados, agentes e apps or redesenho`,
    ),
]
if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check-second-card: one card per track')
