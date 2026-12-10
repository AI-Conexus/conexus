// Defect: a step that moves web files by hand leaves import paths and cited paths behind. Reads a JSON list of
// { from, to }, git-moves each file, rewrites every relative import and every citation of a moved file, and appends the
// moves to scripts/codemod-web.json; a move already made is skipped. Revalidate by 2027-05-24, or when a step moves web
// files.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { posix } from 'node:path'
import { z } from 'zod'
import { isCode, otherSpecifiers, parse, refsOf, resolved } from './codemod-imports.ts'

const LIST = 'scripts/codemod-web.json'
const Move = z.object({ from: z.string(), to: z.string() })
type Move = z.infer<typeof Move>
const Record_ = z.looseObject({ moves: z.array(Move) })
// The records keep the paths they were written with; a guide and a skill change only as delivery L20 says.
const KEPT = /^(docs\/(decisions|guides)\/|\.agents\/|scripts\/codemod-)/
const BINARY = /\.(png|jpe?g|ico|woff2?|zip)$/
// Documents of the web's screens cite a file from apps/web/src, with no prefix.
const CITES_FROM_SRC = /^(DESIGN\.md$|docs\/product\/)/

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
}

function listed(...where: string[]): string[] {
  return git('ls-files', '-z', '--', ...where)
    .split('\0')
    .filter(Boolean)
}

function pending(moves: readonly Move[]): Move[] {
  const lost = moves.filter((move) => !existsSync(move.from) && !existsSync(move.to))
  if (lost.length > 0) throw new Error(`neither side exists: ${lost[0]?.from}`)
  const waiting = moves.filter((move) => existsSync(move.from))
  const taken = new Set<string>()
  for (const { to } of waiting) {
    if (taken.has(to) || existsSync(to)) throw new Error(`two files would become ${to}`)
    taken.add(to)
  }
  return waiting
}

function rewritten(file: string, text: string, newOf: (path: string) => string): string {
  const source = parse(file, text)
  const literals = [
    ...refsOf(file, source).map((ref) => ref.node.moduleSpecifier),
    ...otherSpecifiers(source),
  ]
  const edits = literals.flatMap((literal) => {
    if (literal === undefined || !('text' in literal)) return []
    const [path = '', ...query] = String(literal.text).split('?')
    const target = resolved(file, path)
    if (target === undefined || (newOf(file) === file && newOf(target) === target)) return []
    const to = posix.relative(posix.dirname(newOf(file)), newOf(target))
    const specifier = [to.startsWith('.') ? to : `./${to}`, ...query].join('?')
    return [{ start: literal.getStart(source) + 1, end: literal.end - 1, specifier }]
  })
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.specifier + out.slice(edit.end), text)
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function cited(file: string, text: string, moves: readonly Move[]): string {
  let out = text
  for (const { from, to } of moves) {
    const forms: [string, string, string][] = [['', from, to]]
    if (file.startsWith('apps/web/') || file === 'knip.jsonc')
      forms.push([
        '(?<![\\w-]/|[\\w-])',
        from.slice('apps/web/'.length),
        to.slice('apps/web/'.length),
      ])
    if (CITES_FROM_SRC.test(file))
      forms.push([
        '(?<![\\w/.-])',
        from.slice('apps/web/src/'.length),
        to.slice('apps/web/src/'.length),
      ])
    for (const [before, old, next] of forms)
      out = out.replace(new RegExp(`${before}${escaped(old)}(?![\\w-])`, 'g'), () => next)
  }
  return out
}

function removeEmpty(folder: string): void {
  if (!existsSync(folder)) return
  for (const entry of readdirSync(folder, { withFileTypes: true }))
    if (entry.isDirectory()) removeEmpty(posix.join(folder, entry.name))
  if (readdirSync(folder).length === 0) rmdirSync(folder)
}

/** Every file whose text the moves change, by the path it will have. */
function changesOf(moves: readonly Move[]): Map<string, string> {
  const destination = new Map(moves.map((move) => [move.from, move.to]))
  function newOf(path: string): string {
    return destination.get(path) ?? path
  }
  const changes = new Map<string, string>()
  for (const file of listed('.')) {
    if (BINARY.test(file) || file.startsWith('scripts/codemod-') || !lstatSync(file).isFile())
      continue
    const text = readFileSync(file, 'utf8')
    const imported =
      file.startsWith('apps/web/') && isCode(file) ? rewritten(file, text, newOf) : text
    const next = KEPT.test(file) ? imported : cited(file, imported, moves)
    if (next !== text) changes.set(newOf(file), next)
  }
  return changes
}

function recorded(moves: readonly Move[]): void {
  const record = Record_.parse(JSON.parse(readFileSync(LIST, 'utf8')))
  writeFileSync(
    LIST,
    `${JSON.stringify({ ...record, moves: [...record.moves, ...moves] }, null, 2)}\n`,
  )
}

function main(): void {
  const input = process.argv[2]
  if (input === undefined) throw new Error('usage: node scripts/codemod-web.ts <moves.json>')
  const moves = pending(z.array(Move).parse(JSON.parse(readFileSync(input, 'utf8'))))
  if (moves.length === 0) {
    console.log('nothing to move')
    return
  }
  const changes = changesOf(moves)
  for (const move of moves) {
    mkdirSync(posix.dirname(move.to), { recursive: true })
    git('mv', move.from, move.to)
  }
  for (const [file, text] of changes) writeFileSync(file, text)
  for (const move of moves) removeEmpty(posix.dirname(move.from))
  recorded(moves)
  const written = [...changes.keys(), LIST]
  spawnSync('pnpm', ['exec', 'biome', 'check', '--write', '--no-errors-on-unmatched', ...written], {
    stdio: 'inherit',
  })
  console.log(`${moves.length} files moved, ${changes.size} files rewritten`)
}

main()
