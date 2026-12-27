/** One line of a proposal's difference from the version in use. */
export type DiffLine = { kind: 'same' | 'gone' | 'new'; text: string }

/** Above this many line pairs the difference is shown whole: gone, then new. */
const MOST_PAIRS = 250_000

/** common[i][j]: the longest run of lines shared by before[i:] and next[j:]. */
function runLengths(
  before: readonly string[],
  next: readonly string[],
): (i: number, j: number) => number {
  const common: number[][] = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(next.length + 1).fill(0),
  )
  function at(i: number, j: number): number {
    return common[i]?.[j] ?? 0
  }
  for (let i = before.length - 1; i >= 0; i--) {
    const row = common[i]
    if (row === undefined) continue
    for (let j = next.length - 1; j >= 0; j--) {
      row[j] = before[i] === next[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  return at
}

/** A SQL's lines as a person sees them: CRLF or LF ends a line, and the last line end adds none. */
function linesOf(sql: string): string[] {
  return sql.replace(/\r?\n$/, '').split(/\r?\n/)
}

/**
 * The lines of `next` against `before`, by their longest common run of lines: a line only in
 * `before` is `gone`, only in `next` is `new`, in both `same`. With no version in use every
 * line is new.
 */
export function sqlDiff(before: string | null, next: string): DiffLine[] {
  const nextLines = linesOf(next)
  if (before === null) return nextLines.map((text) => ({ kind: 'new', text }))
  const beforeLines = linesOf(before)
  if (beforeLines.length * nextLines.length > MOST_PAIRS) {
    return [
      ...beforeLines.map((text): DiffLine => ({ kind: 'gone', text })),
      ...nextLines.map((text): DiffLine => ({ kind: 'new', text })),
    ]
  }
  const at = runLengths(beforeLines, nextLines)
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < beforeLines.length && j < nextLines.length) {
    const beforeLine = beforeLines[i] ?? ''
    const nextLine = nextLines[j] ?? ''
    if (beforeLine === nextLine) {
      lines.push({ kind: 'same', text: nextLine })
      i++
      j++
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      lines.push({ kind: 'gone', text: beforeLine })
      i++
    } else {
      lines.push({ kind: 'new', text: nextLine })
      j++
    }
  }
  for (const text of beforeLines.slice(i)) lines.push({ kind: 'gone', text })
  for (const text of nextLines.slice(j)) lines.push({ kind: 'new', text })
  return lines
}
