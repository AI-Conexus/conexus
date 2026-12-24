// The verdict of each thing the proof observed: equal, different or not proved. A count is compared
// with what a person sees on the system's screen, never with the API's total, which passes the same
// filter and would be wrong together.
import { Refused } from './facts.ts'
import type { Observed, Stop } from './live-run.ts'

export type Verdict = 'EQUAL' | 'DIFFERENT' | 'NOT PROVED'
export type Line = Readonly<{ verdict: Verdict; name: string; why: string }>

const NO_COUNT = 'no count from the system’s screen'

function stopped({ code, status }: Stop): string {
  return status === null ? code : `${code} (${status})`
}

function judged(verdict: Verdict, why: string): Omit<Line, 'name'> {
  return { verdict, why }
}

function compared(read: number, screen: number | undefined): Omit<Line, 'name'> {
  if (screen === undefined) return judged('NOT PROVED', `${read} read, ${NO_COUNT}`)
  return read === screen
    ? judged('EQUAL', `${read} read, ${screen} on the screen`)
    : judged('DIFFERENT', `${read} read, ${screen} on the screen`)
}

function ofRead(
  seen: Extract<Observed, { part: 'read' }>,
  screen: number | undefined,
): Omit<Line, 'name'> {
  const { stop, list } = seen
  if (stop === 'NO_PROBE') return judged('NOT PROVED', 'no earlier read gave what its probe needs')
  if (stop !== null) return judged('DIFFERENT', stopped(stop))
  if (list === null) return judged('EQUAL', 'answered, not a list')
  if (list.repeated) return judged('DIFFERENT', 'a row came on both pages')
  if (!list.paged)
    return list.ended
      ? compared(list.first, screen)
      : judged('NOT PROVED', `${list.first} rows, more follow and the read does not page`)
  if (list.second === null) return judged('NOT PROVED', `${list.first} rows and no second page`)
  const read = list.first + list.second
  if (list.ended) return compared(read, screen)
  return judged('EQUAL', `two pages, ${read} rows, more follow`)
}

function ofTable(
  seen: Extract<Observed, { part: 'table' }>,
  screen: number | undefined,
): Omit<Line, 'name'> {
  if (seen.stop !== null) return judged('DIFFERENT', stopped(seen.stop))
  if (seen.clashed) return judged('DIFFERENT', 'one key came with two different rows')
  if (seen.rows === 0 && screen !== undefined && screen > 0) return compared(0, screen)
  if (seen.rows === 0) return judged('NOT PROVED', 'empty: an empty account proves nothing')
  return compared(seen.rows, screen)
}

function verdictOf(seen: Observed, screen: number | undefined): Omit<Line, 'name'> {
  if (seen.part === 'read') return ofRead(seen, screen)
  if (seen.part === 'table') return ofTable(seen, screen)
  const { stop } = seen
  if (stop === 'NONE') return judged('NOT PROVED', 'the connector declares none')
  if (stop === 'NO_VALUE')
    return judged('NOT PROVED', `no value to send: --filter ${seen.name}=<value>`)
  return stop === null ? judged('EQUAL', 'done') : judged('DIFFERENT', stopped(stop))
}

/** `screen` is keyed by the name each line prints (`table registros`, `read registros`), joined by a dot. */
export function judge(
  observed: readonly Observed[],
  screen: Readonly<Record<string, number>>,
): readonly Line[] {
  const known = new Set(observed.map(({ part, name }) => `${part}.${name}`))
  const unknown = Object.keys(screen).filter((key) => !known.has(key))
  if (unknown.length > 0)
    throw new Refused(`--screen names nothing the proof read: ${unknown.join(', ')}`)
  return observed.map((seen) => ({
    name: `${seen.part} ${seen.name}`,
    ...verdictOf(seen, screen[`${seen.part}.${seen.name}`]),
  }))
}
