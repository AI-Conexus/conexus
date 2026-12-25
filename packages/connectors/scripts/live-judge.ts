// The verdict of each thing the proof observed. A read or a table is equal only when its count was
// compared with what a person sees on the system's screen, never with the API's total, which passes
// the same filter and would be wrong together. A step that is no count is done.
import { Refused } from './facts.ts'
import type { Observed, Stop } from './live-run.ts'

export type Verdict = 'EQUAL' | 'DIFFERENT' | 'NOT PROVED' | 'DONE'
export type Line = Readonly<{ verdict: Verdict; name: string; why: string }>

/** A line's judgement; `countless`: no count of this line can be compared with the screen. */
type Judged = Readonly<{ verdict: Verdict; why: string; countless?: true }>

const NO_COUNT = 'no count from the system’s screen'

// The system did not let the proof ask, or the proof gave up: nothing was shown wrong.
const UNPROVED: ReadonlySet<string> = new Set([
  'BUSY',
  'UNREACHABLE',
  'COPY_SOURCE_UNREACHABLE',
  'NEVER_ENDS',
])

function judged(verdict: Verdict, why: string): Judged {
  return { verdict, why }
}

function countless(verdict: Verdict, why: string): Judged {
  return { verdict, why, countless: true }
}

function stopped({ code, status }: Stop): Judged {
  const why = status === null ? code : `${code} (${status})`
  // A rate limit refuses any call, the login and the logout too.
  return judged(UNPROVED.has(code) || status === 429 ? 'NOT PROVED' : 'DIFFERENT', why)
}

function compared(read: number, screen: number | undefined): Judged {
  if (screen === undefined) return judged('NOT PROVED', `${read} read, ${NO_COUNT}`)
  return judged(read === screen ? 'EQUAL' : 'DIFFERENT', `${read} read, ${screen} on the screen`)
}

function ofRead(seen: Extract<Observed, { part: 'read' }>, screen: number | undefined): Judged {
  const { stop, list } = seen
  if (stop === 'NO_PROBE')
    return countless('NOT PROVED', 'no earlier read gave what its probe needs')
  if (stop !== null) return stopped(stop)
  if (list === null) return countless('NOT PROVED', 'answered, not a list: nothing to compare')
  if (list.repeated) return judged('DIFFERENT', 'a row came on both pages')
  const read = list.first + (list.second ?? 0)
  if (!list.ended)
    return countless(
      'NOT PROVED',
      `${read} rows answered and more follow: no count of the whole to compare`,
    )
  if (!list.paged || list.second !== null) return compared(read, screen)
  if (screen !== undefined && screen !== read) return compared(read, screen)
  return judged('NOT PROVED', `${read} rows and no second page`)
}

function ofTable(seen: Extract<Observed, { part: 'table' }>, screen: number | undefined): Judged {
  if (seen.stop !== null) return stopped(seen.stop)
  if (seen.clashed) return judged('DIFFERENT', 'one key came with two different rows')
  if (seen.rows === 0 && screen !== undefined && screen > 0) return compared(0, screen)
  if (seen.rows === 0) return judged('NOT PROVED', 'empty: an empty account proves nothing')
  return compared(seen.rows, screen)
}

function verdictOf(seen: Observed, screen: number | undefined): Judged {
  if (seen.part === 'read') return ofRead(seen, screen)
  if (seen.part === 'table') return ofTable(seen, screen)
  const { stop } = seen
  if (stop === 'NONE') return countless('NOT PROVED', 'the connector declares none')
  if (stop === 'NO_VALUE')
    return countless('NOT PROVED', `no value to send: --filter ${seen.name}=<value>`)
  if (stop !== null) return stopped(stop)
  return seen.part === 'filter'
    ? countless('NOT PROVED', 'answered: what it filtered is not compared')
    : countless('DONE', 'answered')
}

/** `screen` is keyed by the name each line prints (`table registros`, `read registros`), joined by a dot. */
export function judge(
  observed: readonly Observed[],
  screen: Readonly<Record<string, number>>,
): readonly Line[] {
  const lines = observed.map((seen) => {
    const key = `${seen.part}.${seen.name}`
    return { key, name: `${seen.part} ${seen.name}`, ...verdictOf(seen, screen[key]) }
  })
  const known = new Set(lines.map(({ key }) => key))
  const unknown = Object.keys(screen).filter((key) => !known.has(key))
  if (unknown.length > 0)
    throw new Refused(`--screen names nothing the proof read: ${unknown.join(', ')}`)
  const unused = lines.filter(({ key, countless }) => countless && key in screen)
  if (unused.length > 0)
    throw new Refused(
      `--screen on a line that no count is compared with: ${unused.map(({ key }) => key).join(', ')}. ` +
        'The run is saved: judge again without it, with --screen and no --at',
    )
  return lines.map(({ verdict, name, why }) => ({ verdict, name, why }))
}
