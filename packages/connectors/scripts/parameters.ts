// A parameter from two sides: what every fact says of it, and what a request sends of it.
import type { ProviderRequest } from '@conexus/connector-sdk'
import type { Fact, Routed, Says } from './facts.ts'

type Parameter = Extract<Says, { about: 'parameter' }>

/** Where a parameter goes and its name: two of one name in two places are two parameters. */
export type Place = Pick<Parameter, 'name' | 'in'>
export type Sent = Place & { value: unknown }

/** Everything a request sends that a source can name. */
export function sentBy(request: ProviderRequest, parts: Routed['parts'] = []): Sent[] {
  const { query, body, headers = {} } = request
  function sent(place: Place['in'], values: object): Sent[] {
    return Object.entries(values).map(([name, value]) => ({ name, in: place, value }))
  }
  const named = body !== null && typeof body === 'object' && !Array.isArray(body)
  const whole: Sent[] = body === undefined ? [] : [{ name: '', in: 'body', value: body }]
  return [
    ...parts.map(({ name, value }): Sent => ({ name, in: 'path', value })),
    ...sent('query', query),
    ...sent('header', headers),
    // A body that is no object of named fields is one value with no name.
    ...(named ? sent('body', body) : whole),
  ].filter(({ value }) => value !== undefined)
}

function keyOf({ name, in: place }: Place): string {
  // A header reads the same in any case.
  return `${place} ${place === 'header' ? name.toLowerCase() : name}`
}

export function same(one: Place, other: Place): boolean {
  return keyOf(one) === keyOf(other)
}

/** One of each, in the order they came. */
export function distinct<T extends Place>(all: readonly T[]): T[] {
  return [...new Map(all.toReversed().map((one) => [keyOf(one), one])).values()].toReversed()
}

type Stated = Parameter & Pick<Fact, 'by' | 'excerpt'>

/** One parameter as all its facts read: the tool's word, and the agent's beside it. */
export type Known = Omit<
  Parameter,
  'about' | 'pages' | 'inside' | 'unread' | 'also' | 'proseDefault'
> & {
  inside: string[]
  unread: string[]
  also: string[]
  /** No fact states a default, and the source's prose speaks of one. */
  proseDefault: boolean
  /** It asks which page or how large. The agent's word stands over the tool's guess by name. */
  pages: boolean
  /** The tool listed it: without that it is the agent's word alone. */
  listed: boolean
  /** The agent's word on `pages` differs from the tool's. */
  corrected: boolean
  /** What the agent quoted. */
  excerpt: string | undefined
  /** The agent's quotes for a limit it adds to a parameter the tool listed. */
  limitedByAgent: string[]
}

function limits({ min, max, above, below, values }: Stated): boolean {
  return [min, max, above, below, values].some((limit) => limit !== undefined)
}

function merged(group: Stated[], { name, in: place }: Place): Known {
  const tool = group.filter(({ by }) => by === 'tool')
  const agent = group.filter(({ by }) => by === 'agent')
  // The tool's word first; what it does not say, the agent's.
  const all = [...tool, ...agent]
  function limit(key: 'min' | 'max' | 'above' | 'below'): number | undefined {
    const stated = all.map((one) => one[key]).filter((value) => value !== undefined)
    if (stated.length === 0) return undefined
    return key === 'min' || key === 'above' ? Math.max(...stated) : Math.min(...stated)
  }
  const byDefault = all.find((one) => one.default !== undefined)?.default
  const marked = tool.some(({ pages }) => pages === true)
  const word = agent.find(({ pages }) => pages !== undefined)
  return {
    name,
    in: place,
    required: all.some(({ required }) => required),
    default: byDefault,
    proseDefault: byDefault === undefined && all.some((one) => one.proseDefault),
    also: [...new Set(all.flatMap(({ also = [] }) => also))],
    min: limit('min'),
    max: limit('max'),
    above: limit('above'),
    below: limit('below'),
    values: all.find(({ values }) => values !== undefined)?.values,
    list: all.find(({ list }) => list !== undefined)?.list,
    inside: [...new Set(all.flatMap(({ inside = [] }) => inside))],
    unread: [...new Set(all.flatMap(({ unread = [] }) => unread))],
    pages: word?.pages ?? marked,
    listed: tool.length > 0,
    corrected: tool.length > 0 && word !== undefined && word.pages !== marked,
    excerpt: (word ?? agent[0])?.excerpt,
    limitedByAgent: tool.length === 0 ? [] : agent.filter(limits).map(({ excerpt }) => excerpt),
  }
}

export function parametersOf(facts: readonly Fact[]): Known[] {
  const stated = facts.flatMap(({ says, by, excerpt }): Stated[] =>
    says.about === 'parameter' ? [{ ...says, by, excerpt }] : [],
  )
  return distinct(stated).map((one) =>
    merged(
      stated.filter((other) => same(one, other)),
      one,
    ),
  )
}
