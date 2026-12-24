// facts.json: what a provider's documentation says about each route a connector calls. It sits in the
// connector's folder; `connector-source` writes it and `connector-check` compares the connector with it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { ProviderRequest } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Said } from './finding.ts'
import { red } from './finding.ts'

/** A refusal the tool explains to the person who ran it; the command prints it and exits 1. */
export class Refused extends Error {}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export const Says = z.discriminatedUnion('about', [
  z.strictObject({ about: z.literal('route') }),
  z.strictObject({
    about: z.literal('parameter'),
    name: z.string().min(1),
    in: z.enum(['query', 'path', 'header', 'body']),
    required: z.boolean(),
    // This parameter pages the list: it asks which page, or how large.
    pages: z.boolean().optional(),
    default: z.json().optional(),
    max: z.number().optional(),
    values: z.array(z.json()).optional(),
  }),
  z.strictObject({ about: z.literal('rows'), field: z.string() }),
  z.strictObject({ about: z.literal('total'), field: z.string() }),
  z.strictObject({ about: z.literal('error'), status: z.string() }),
])
export type Says = z.infer<typeof Says>

/** Words quoted for a parameter must name it, or any words of the page would declare one. */
function namesIt({ says, excerpt }: { says: Says; excerpt: string }): boolean {
  return says.about !== 'parameter' || excerpt.includes(says.name)
}
const UNNAMED = 'the excerpt does not name the parameter'

const Fact = z
  .strictObject({
    says: Says,
    // `tool`: read out of an OpenAPI file. `agent`: stated from a text, whose excerpt the tool found.
    by: z.enum(['tool', 'agent']),
    // A web address only: a machine's file path never lands in the repository (S40).
    address: z.url({ protocol: /^https?$/ }),
    date: z.iso.date(),
    excerpt: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .refine((fact) => sha256(fact.excerpt) === fact.sha256, 'the SHA-256 is not of the excerpt')
  .refine(namesIt, UNNAMED)
export type Fact = z.infer<typeof Fact>

export const RouteName = z.string().regex(/^(GET|POST|PUT|PATCH|DELETE) \/\S*$/)

/** What an agent states from a text: the route, what it says and the words that say it. */
export const Statement = z
  .strictObject({ route: RouteName, says: Says, excerpt: z.string().min(1).max(500) })
  .refine(namesIt, UNNAMED)
export type Statement = z.infer<typeof Statement>

export const Facts = z.strictObject({
  version: z.literal(1),
  // The addresses the scope card allows, for the API and for the login.
  origins: z.array(z.url()),
  routes: z.record(RouteName, z.array(Fact).min(1)),
  // A source default that a table does not send, answered by a person or an agent.
  answers: z.array(
    z.strictObject({
      table: z.string().min(1),
      parameter: z.string().min(1),
      // The default that was answered for: another one is a new question.
      default: z.json(),
      answer: z.enum(['pinned', 'hides-no-row', 'gate-2']),
      why: z.string().min(1),
    }),
  ),
})
export type Facts = z.infer<typeof Facts>

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export const NO_FACTS: Facts = { version: 1, origins: [], routes: {}, answers: [] }

export function parseFacts(text: string, file: string): Facts {
  const parsed = Facts.safeParse(JSON.parse(text))
  if (!parsed.success) throw new Refused(`${file}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

export function readFacts(file: string): Facts | undefined {
  return existsSync(file) ? parseFacts(readFileSync(file, 'utf8'), file) : undefined
}

/** The route of the facts a request falls under; a `{part}` of the route takes one segment. */
export function routeFor(
  facts: Facts,
  { method, path }: Pick<ProviderRequest, 'method' | 'path'>,
): string | undefined {
  const sent = decodeURIComponent(path)
  return Object.keys(facts.routes)
    .filter((route) => route.startsWith(`${method} `))
    .sort((one, other) => one.split('{').length - other.split('{').length)
    .find((route) => {
      const template = route.slice(method.length + 1)
      const literal = template
        .split(/\{[^}]*\}/)
        .map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      return new RegExp(`^${literal.join('[^/]+')}$`).test(sent)
    })
}

export type Route = { route: string } | { said: Said }

/** The route of the facts a request falls under, or why it falls under none. */
export function routeOf(facts: Facts, request: ProviderRequest): Route {
  const path = decodeURIComponent(request.path)
  if (/[{}]/.test(path)) return { said: red(`a route with a part left unfilled: ${path}`) }
  const route = routeFor(facts, request)
  return route === undefined
    ? { said: red(`${request.method} ${path} is not in facts.json`) }
    : { route }
}
