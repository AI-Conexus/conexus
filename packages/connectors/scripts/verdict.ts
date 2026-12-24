// What a rule answers. "Nothing to compare with" and "compared, and it is right" are two answers, so
// no rule can be silent: the compiler asks each one for a Verdict, and an OK says what it compared.
export type Several<T> = readonly [T, ...T[]]

type Problem = { level: 'RED' | 'ASK'; what: string }

/** What was not compared: a text, or one every place has under the same `head` with its own `detail`. */
type Missing = string | Readonly<{ head: string; detail: string }>

export type Verdict =
  | { kind: 'OK'; compared: Several<string> }
  /** What was not compared stays beside the problems: one never hides the other. */
  | { kind: 'PROBLEM'; problems: Several<Problem>; missing: readonly Missing[] }
  | { kind: 'NO_FACT'; missing: Several<Missing> }

export type Rule<S> = (subject: S) => Verdict

export function ok(compared: string): Verdict {
  return { kind: 'OK', compared: [compared] }
}

export function red(what: string): Verdict {
  return { kind: 'PROBLEM', problems: [{ level: 'RED', what }], missing: [] }
}

export function ask(what: string): Verdict {
  return { kind: 'PROBLEM', problems: [{ level: 'ASK', what }], missing: [] }
}

/** The fact the comparison needs is not there, or the check has no comparison for it. */
export function noFact(missing: Missing): Verdict {
  return { kind: 'NO_FACT', missing: [missing] }
}

function several<T>([first, ...rest]: readonly T[]): Several<T> | null {
  return first === undefined ? null : [first, ...rest]
}

/** One verdict of many: a problem in any, else a missing fact in any, else OK. */
export function all(verdicts: Several<Verdict>): Verdict {
  const missing = verdicts.flatMap((one) => (one.kind === 'OK' ? [] : one.missing))
  const problems = several(verdicts.flatMap((one) => (one.kind === 'PROBLEM' ? one.problems : [])))
  if (problems !== null) return { kind: 'PROBLEM', problems, missing }
  const unknown = several(missing)
  if (unknown !== null) return { kind: 'NO_FACT', missing: unknown }
  const compared = several(verdicts.flatMap((one) => (one.kind === 'OK' ? one.compared : [])))
  return compared === null ? verdicts[0] : { kind: 'OK', compared }
}

/** Each item judged; `none` is the verdict when there is no item, which only the rule can tell. */
export function each<T>(items: readonly T[], judge: (item: T) => Verdict, none: Verdict): Verdict {
  const verdicts = several(items.map(judge))
  return verdicts === null ? none : all(verdicts)
}

/** The same `missing` said once for every name it holds for. */
export function missingFor(names: readonly string[], what: (listed: string) => string): Verdict[] {
  const listed = [...new Set(names)].map((name) => `"${name}"`).join(', ')
  return names.length === 0 ? [] : [noFact(what(listed))]
}

export type Judged = { where: string; rule: string; verdict: Verdict }

/** Every rule of `rules` on one subject: as many answers as rules. */
export function judged<S>(
  where: string,
  rules: Readonly<Record<string, Rule<S>>>,
  subject: S,
): Judged[] {
  return Object.entries(rules).map(([rule, judge]) => ({ where, rule, verdict: judge(subject) }))
}

export type Report = {
  lines: string[]
  red: number
  ask: number
  unchecked: number
  /** Green only when every rule compared and found it right. */
  green: boolean
}

function linesOf(where: string, verdicts: readonly Verdict[]) {
  const compared = verdicts.flatMap((one) => (one.kind === 'OK' ? one.compared : []))
  const problems = verdicts.flatMap((one) => (one.kind === 'PROBLEM' ? one.problems : []))
  const missing = verdicts.flatMap((one) => (one.kind === 'OK' ? [] : one.missing))
  function said(level: 'RED' | 'ASK'): string[] {
    const mine = problems.filter((one) => one.level === level)
    return mine.map(({ what }) => `${level} ${where}: ${what}`)
  }
  return {
    red: said('RED'),
    ask: said('ASK'),
    // Two rules may miss the same fact: it is said once.
    missing: [...new Map(missing.map((what) => [JSON.stringify(what), { where, what }])).values()],
    ok: compared.length === 0 ? [] : [`OK ${where}: ${compared.join('; ')}`],
  }
}

type Unchecked = { where: string; what: Missing }

function lineOf([head, found]: [string, Unchecked[]]): string {
  const places = found.map(({ where }) => where).join(', ')
  const details = found.flatMap(({ where, what }) =>
    typeof what === 'string' ? [] : [{ where, detail: what.detail }],
  )
  const [first, ...rest] = details
  if (first === undefined) return `NOT CHECKED ${places}: ${head}`
  if (rest.length === 0) return `NOT CHECKED ${places}: ${head}: ${first.detail}`
  const each = details.map(({ where, detail }) => `${where} (${detail})`).join('; ')
  return `NOT CHECKED ${head}: ${each}`
}

/** What was not compared, one line for all the places it holds in; what one place alone misses comes first. */
function uncheckedOf(missing: readonly Unchecked[]): string[] {
  const alike = Map.groupBy(missing, ({ what }) => (typeof what === 'string' ? what : what.head))
  return [...alike]
    .toSorted(([, one], [, other]) => Math.min(one.length, 2) - Math.min(other.length, 2))
    .map(lineOf)
}

export function reportOf(all: readonly Judged[]): Report {
  const places = [...Map.groupBy(all, ({ where }) => where)].map(([where, group]) =>
    linesOf(
      where,
      group.map(({ verdict }) => verdict),
    ),
  )
  // What a person must act on leads the whole report, whatever place it is in.
  const red = places.flatMap(({ red }) => red)
  const ask = places.flatMap(({ ask }) => ask)
  const unchecked = uncheckedOf(places.flatMap(({ missing }) => missing))
  return {
    lines: [...red, ...ask, ...unchecked, ...places.flatMap(({ ok }) => ok)],
    red: red.length,
    ask: ask.length,
    unchecked: unchecked.length,
    green: all.length > 0 && all.every(({ verdict }) => verdict.kind === 'OK'),
  }
}
