// A parameter from two sides: what every fact says of it, and what a request sends of it.
import type { ProviderRequest } from '@conexus/connector-sdk'
import type { Fact, Says } from './facts.ts'

export type Sent = { name: string; in: 'query' | 'body'; value: unknown }

export function sentBy(request: ProviderRequest): Sent[] {
  const { query, body } = request
  const carried = body !== null && typeof body === 'object' ? Object.entries(body) : []
  return [
    ...Object.entries(query).map(([name, value]): Sent => ({ name, in: 'query', value })),
    ...carried.map(([name, value]): Sent => ({ name, in: 'body', value })),
  ]
}

export function same(one: { name: string; in: string }, other: { name: string; in: string }) {
  return one.name === other.name && one.in === other.in
}

type Parameter = Extract<Says, { about: 'parameter' }>
type Stated = Parameter & Pick<Fact, 'by' | 'excerpt'>

/** One parameter as all its facts read: the tool's word, and the agent's beside it. */
export type Known = Pick<Parameter, 'name' | 'in' | 'required' | 'default' | 'max' | 'values'> & {
  /** It asks which page or how large. The agent's word stands over the tool's guess by name. */
  pages: boolean
  /** The tool marked it as paging: an agent's word alone never excuses an unsent default. */
  markedByTool: boolean
  /** The tool listed it: without that it is the agent's word alone. */
  listed: boolean
  /** The agent's word on `pages` differs from the tool's. */
  corrected: boolean
  /** What the agent quoted. */
  excerpt: string | undefined
}

function merged(group: Stated[], { name, in: place }: Stated): Known {
  const tool = group.filter(({ by }) => by === 'tool')
  const agent = group.filter(({ by }) => by === 'agent')
  const all = [...tool, ...agent]
  const maxima = all.flatMap(({ max }) => (max === undefined ? [] : [max]))
  const markedByTool = tool.some(({ pages }) => pages === true)
  const word = agent.find(({ pages }) => pages !== undefined)
  const listed = tool.length > 0
  return {
    name,
    in: place,
    required: all.some(({ required }) => required),
    default: all.find((one) => one.default !== undefined)?.default,
    max: maxima.length === 0 ? undefined : Math.min(...maxima),
    values: all.find(({ values }) => values !== undefined)?.values,
    pages: word?.pages ?? markedByTool,
    markedByTool,
    listed,
    corrected: listed && word !== undefined && word.pages !== markedByTool,
    excerpt: (word ?? agent[0])?.excerpt,
  }
}

export function parametersOf(facts: Fact[]): Known[] {
  const stated = facts.flatMap(({ says, by, excerpt }): Stated[] =>
    says.about === 'parameter' ? [{ ...says, by, excerpt }] : [],
  )
  const byKey = Map.groupBy(stated, (one) => `${one.in} ${one.name}`)
  return [...byKey.values()].flatMap((group) => group.slice(0, 1).map((one) => merged(group, one)))
}
