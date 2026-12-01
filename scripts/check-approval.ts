// Defect: a step is built from a card the founder did not approve, or from one that changed after
// he did. The card's approval file, `docs/approvals/` with the card's file name, must hold a line
// citing a commit that is an ancestor of the tip, and the card must be the same file at that commit
// and now (delivery L6).
// Refusals are proved by planting each one in check-approval.test.ts.
// An amended card has more than one approval line; the last one holds (founder, 2026-10-22).
// A card of three levels, e2432, is step 24.3.2 (founder, 2026-11-03: "4. Okay").
// A pull request that changes product files names its card in its body, `Cartão: docs/steps/<x>.md`
// or `Cartão: nenhum (L4 <issue url>)` or `Cartão: nenhum (AGENTS.md)`, read from PR_BODY, and only
// that card is checked; a closing pull request that deletes the card is checked against the card at
// its base (delivery L19). `nenhum` leaves the card to the review. Without a card line, or without
// product files, the track rule below holds.
// A card the pull request adds must name its track in a `Trilho:` line (delivery L1); older cards
// keep the track they have.
// Revalidate by 2027-04-13, or when the approval line changes shape.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { declaredTrack, STEP_CARD } from './cli.ts'
import { runCommand } from './command.ts'
import { cardsInConstruction, trackOfFile, tracksAffected } from './tracks.ts'

const args = process.argv.slice(2)
const baseIndex = args.indexOf('--base')
const base = baseIndex === -1 ? undefined : args[baseIndex + 1]
const positional = args.filter((arg, index) => arg !== '--base' && args[index - 1] !== '--base')
const root = resolve(positional[0] ?? '.')

function git(...gitArgs: string[]): string {
  return runCommand('git', gitArgs, { cwd: root, stderr: 'pipe' })
}

function gitSucceeds(...gitArgs: string[]): boolean {
  try {
    git(...gitArgs)
    return true
  } catch {
    // biome-ignore lint/plugin: a git command that exits non-zero answers this question with false (C53)
    return false
  }
}

function refuse(name: string, detail: string): never {
  console.error(`${name}: ${detail}`)
  process.exit(1)
}

function onlyDocuments(): boolean {
  if (base === undefined) return false
  const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean)
  return changed.every((file) => file.startsWith('docs/') || /^[^/]+\.md$/.test(file))
}

const stepsDir = join(root, 'docs/steps')
const inConstruction = cardsInConstruction(root, existsSync(stepsDir) ? readdirSync(stepsDir) : [])
function approvalFile(card: string): string {
  return `docs/approvals/${card}`
}

function approvedCommit(card: string): { label: string; approved: string | undefined } {
  const cardPath = `docs/steps/${card}`
  const ledgerPath = join(root, approvalFile(card))
  const ledger = existsSync(ledgerPath) ? readFileSync(ledgerPath, 'utf8') : ''
  const digits = (card.match(/^e(\d+)-/) ?? [])[1]
  const file = cardPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // A short card has no step number: its ledger line names its file.
  const line =
    digits === undefined
      ? new RegExp(
          `^\\s*(?:Cartão curto .+ \\(\`${file}\`\\) aprovado|Emenda do cartão curto .+ \\(\`${file}\`\\) aprovada) em \\d{4}-\\d{2}-\\d{2} \\(commit ([0-9a-f]{7,40})\\).*: ".+"`,
          'gm',
        )
      : new RegExp(
          `^\\s*Cartão da etapa ${stepOf(digits).replaceAll('.', '\\.')} aprovado em \\d{4}-\\d{2}-\\d{2} \\(commit ([0-9a-f]{7,40})\\): ".+"\\s*$`,
          'gm',
        )
  // An amended card is approved again: the newest line is the one that holds.
  const approved = [...ledger.matchAll(line)].at(-1)?.[1]
  return { label: digits === undefined ? card : `step ${stepOf(digits)}`, approved }
}

// The first two digits are the step and each one after a level: e041 is 4.1, e2432 is 24.3.2.
function stepOf(digits: string): string {
  return [String(Number(digits.slice(0, 2))), ...digits.slice(2)].join('.')
}

function checkCard(card: string, deleted = false): void {
  const cardPath = `docs/steps/${card}`
  const { label, approved } = approvedCommit(card)

  if (approved === undefined) {
    if (onlyDocuments()) {
      console.log(
        `check-approval: ${label} is not approved yet, and this change holds only documents`,
      )
      return
    }
    refuse(
      'approval-missing',
      `${approvalFile(card)} has no approval line for ${label} (${cardPath})`,
    )
  }
  if (!gitSucceeds('merge-base', '--is-ancestor', approved, 'HEAD')) {
    refuse('approval-commit-not-in-tip', `${approved} is not an ancestor of HEAD (${cardPath})`)
  }
  // A deleted card has no file at HEAD: it holds when no commit after the approval modified it.
  const unchanged = deleted
    ? git('log', '--format=%H', '--diff-filter=M', `${approved}..HEAD`, '--', cardPath) === ''
    : gitSucceeds('diff', '--quiet', approved, 'HEAD', '--', cardPath)
  if (!unchanged) {
    refuse('card-changed-after-approval', `${cardPath} differs from ${approved}`)
  }
  console.log(`check-approval: ${label} approved at ${approved}, card unchanged`)
}

// The card line is enforced once the guide states it (L6), so the guide's own pull request flips it.
const CARD_LINE =
  /^Cartão: (?:docs\/steps\/([^/\s]+\.md)|nenhum \((L4 https:\/\/github\.com\/developmentconexus-ops\/conexus\/issues\/\d+|AGENTS\.md)\))\s*$/m
const LINE_RULE = 'Cartão: docs/steps/'

function namedCard(): boolean {
  const body = process.env.PR_BODY
  if (base === undefined) return false
  if (body === undefined) {
    console.log('aviso, check-approval: sem corpo de PR: o cartão do PR não foi conferido')
    return false
  }
  const changed = git('diff', '--name-only', '--no-renames', `${base}...HEAD`).split('\n')
  if (!changed.some((file) => trackOfFile(file) !== undefined)) return false
  const line = body.match(CARD_LINE)
  if (line === null) {
    if (/^Cartão:/m.test(body))
      refuse('card-line-malformed', 'the PR body line "Cartão:" has no card or reason')
    const guide = readFileSync(join(root, 'docs/guides/delivery.md'), 'utf8')
    if (guide.includes(LINE_RULE))
      refuse('card-not-named', 'the PR body has no "Cartão:" line (delivery L6)')
    console.log(
      'aviso, check-approval: o corpo do PR não tem a linha "Cartão:"; o guia ainda não a exige',
    )
    return false
  }
  if (line[2] !== undefined) {
    console.log(`SEM CARTÃO: ${line[2]}`)
    return true
  }
  const name = line[1] ?? ''
  const deleted = git('diff', '--name-only', '--diff-filter=D', `${base}...HEAD`).split('\n')
  if (inConstruction.has(name)) checkCard(name)
  else if (deleted.includes(`docs/steps/${name}`)) checkCard(name, true)
  else
    refuse(
      'card-not-in-construction',
      `docs/steps/${name} is neither in docs/steps nor deleted by this change`,
    )
  return true
}

function addedCardsNameTheirTrack(): void {
  if (base === undefined) return
  const added = git(
    'diff',
    '--name-only',
    '--diff-filter=A',
    '--no-renames',
    `${base}...HEAD`,
    '--',
    'docs/steps',
  )
    .split('\n')
    .filter((file) => STEP_CARD.test(file.slice('docs/steps/'.length)))
  for (const file of added) {
    if (declaredTrack(basename(file), readFileSync(join(root, file), 'utf8')) === undefined)
      refuse(
        'card-without-track',
        `${file}: a new card needs a "Trilho:" line, dados, agentes e apps or redesenho`,
      )
  }
}

addedCardsNameTheirTrack()
if (!namedCard()) {
  const affected =
    base === undefined ? undefined : tracksAffected(root, base, new Set(inConstruction.values()))
  const cards = [...inConstruction]
    .filter(([, track]) => affected === undefined || affected.has(track))
    .map(([name]) => name)
  if (cards.length === 0) {
    console.log('check-approval: no card of a track this change affects, nothing to check')
  }
  for (const card of cards.sort()) checkCard(card)
}
