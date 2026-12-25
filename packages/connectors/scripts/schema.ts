// What a schema of an OpenAPI file says of a value: its default, its limits, its lists, and by name
// whatever else it says. A `$ref` that points at nothing, or a part of the wrong shape, is refused,
// never read as absent.
import { z } from 'zod'
import type { Says } from './facts.ts'
import { Refused } from './facts.ts'

const Node = z.record(z.string(), z.unknown())

// Swagger 2.0 writes a parameter's default and an answer's schema in other places: it is not read.
export const Api = z.looseObject({
  openapi: z.string().regex(/^3\./),
  paths: Node,
  servers: z.array(z.looseObject({ url: z.string() })).optional(),
  security: z.array(z.record(z.string(), z.array(z.string()))).optional(),
})
export type Api = z.infer<typeof Api>

const Reference = z.looseObject({ $ref: z.string() })

const Schema = z.looseObject({
  $ref: z.string().optional(),
  type: z.union([z.string(), z.array(z.string())]).optional(),
  default: z.json().optional(),
  enum: z.array(z.json()).optional(),
  const: z.json().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  // A number from 3.1 on; in 3.0 a mark on `minimum` and `maximum`.
  exclusiveMinimum: z.union([z.number(), z.boolean()]).optional(),
  exclusiveMaximum: z.union([z.number(), z.boolean()]).optional(),
  items: z.unknown().optional(),
  properties: Node.optional(),
  required: z.union([z.array(z.string()), z.boolean()]).optional(),
  description: z.string().optional(),
  allOf: z.array(z.unknown()).optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
})
type Schema = z.infer<typeof Schema>

/** Keywords that limit nothing. One in neither list is a limit this reader does not know: it is named. */
const NOTES = new Set(
  `title example examples deprecated readOnly writeOnly nullable xml externalDocs
  discriminator format $comment $schema $id $defs`.split(/\s+/),
)
function isRead(key: string): boolean {
  return key in Schema.shape || NOTES.has(key) || key.startsWith('x-')
}

/** The references followed on the way to a node: a schema may hold itself. */
type Seen = ReadonlySet<string>
export type Placed = { node: unknown; seen: Seen }

function pointed(api: Api, ref: string): unknown {
  if (!ref.startsWith('#/')) throw new Refused(`$ref ${ref} leaves the file; give the bundled file`)
  return ref
    .slice(2)
    .split('/')
    .reduce<unknown>((node, part) => {
      const key = part.replaceAll('~1', '/').replaceAll('~0', '~')
      const next: unknown = Reflect.get(Object(node), key)
      if (next === undefined) throw new Refused(`$ref ${ref} points at nothing`)
      return next
    }, api)
}

function shaped<T>(schema: z.ZodType<T>, node: unknown, where: string): T {
  const parsed = schema.safeParse(node)
  if (!parsed.success) throw new Refused(`${where}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** The node a chain of `$ref` ends at, with what is written beside each `$ref` over it. */
function followed(api: Api, node: unknown, where: string, seen: Seen = new Set()): unknown {
  const ref = Reference.safeParse(node)
  if (!ref.success) return node
  const { $ref: at, ...beside } = ref.data
  if (seen.has(at)) throw new Refused(`${where}: a $ref that only points at itself`)
  const end = followed(api, pointed(api, at), where, new Set([...seen, at]))
  return Object.keys(beside).length === 0 ? end : { ...Object(end), ...beside }
}

export function read<T>(schema: z.ZodType<T>, api: Api, node: unknown, where: string): T {
  return shaped(schema, followed(api, node, where), where)
}

type Part = { schema: Schema; seen: Seen }

/** Every schema that holds at once for a node: itself, what its `$ref` names and its `allOf` parts. */
function partsOf(api: Api, { node, seen }: Placed, where: string): Part[] {
  const schema = shaped(Schema, node, where)
  const { $ref: ref } = schema
  const inside = ref === undefined ? seen : new Set([...seen, ref])
  const named =
    ref === undefined || seen.has(ref)
      ? []
      : partsOf(api, { node: pointed(api, ref), seen: inside }, where)
  const all = (schema.allOf ?? []).flatMap((part) =>
    partsOf(api, { node: part, seen: inside }, where),
  )
  return [{ schema, seen: inside }, ...named, ...all]
}

/** What the value may be instead of one another (`anyOf`, `oneOf`); a null is no choice of a value. */
function optionsOf(parts: Part[]): Placed[] {
  return parts.flatMap(({ schema, seen }) =>
    [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]
      .filter((node) => Reflect.get(Object(node), 'type') !== 'null')
      .map((node) => ({ node, seen })),
  )
}

/** A schema as it holds: its own parts, one option left being one more, and the options it chooses from. */
function readingOf(api: Api, placed: Placed, where: string): { parts: Part[]; options: Placed[] } {
  const parts = partsOf(api, placed, where)
  const options = optionsOf(parts)
  const [only] = options
  if (only === undefined || options.length > 1) return { parts, options }
  const inner = readingOf(api, only, where)
  return { parts: [...parts, ...inner.parts], options: inner.options }
}

type Limits = Pick<
  Extract<Says, { about: 'parameter' }>,
  'min' | 'max' | 'above' | 'below' | 'values'
>

export type Shape = Limits & {
  type?: string
  default?: z.core.util.JSONType
  /** The fields of an object, each with the default it states. */
  inside: string[]
  /** The other limits it states, by keyword. */
  unread: string[]
  /** What a list holds. */
  items?: Shape
  /** A description of it speaks of a default. */
  prose?: true
}

/** Prose about a default is not read: the check can only say it is there. */
export function speaksOfDefault(text: string | undefined): boolean {
  return /\bdefault/i.test(text ?? '')
}

function defined<T>(values: readonly (T | undefined)[]): T[] {
  return values.filter((value) => value !== undefined)
}

function tightest(pick: (...all: number[]) => number, values: readonly (number | undefined)[]) {
  const stated = defined(values)
  return stated.length === 0 ? undefined : pick(...stated)
}

/** The limits one part writes, an exclusive one in either version's way of writing it. */
function limitsOf(schema: Schema): Limits {
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = schema
  const values = schema.enum ?? (schema.const === undefined ? undefined : [schema.const])
  return {
    ...(exclusiveMinimum === true ? { above: minimum } : { min: minimum }),
    ...(exclusiveMaximum === true ? { below: maximum } : { max: maximum }),
    ...(typeof exclusiveMinimum === 'number' ? { above: exclusiveMinimum } : {}),
    ...(typeof exclusiveMaximum === 'number' ? { below: exclusiveMaximum } : {}),
    ...(schema.type === 'boolean' && values === undefined ? { values: [true, false] } : { values }),
  }
}

/** Every part holds at once: the tightest limit, and the values all of them allow. */
function joined(all: Limits[]): Limits {
  const [first, ...rest] = defined(all.map(({ values }) => values))
  const others = rest.map((values) => values.map((value) => JSON.stringify(value)))
  return {
    min: tightest(
      Math.max,
      all.map(({ min }) => min),
    ),
    above: tightest(
      Math.max,
      all.map(({ above }) => above),
    ),
    max: tightest(
      Math.min,
      all.map(({ max }) => max),
    ),
    below: tightest(
      Math.min,
      all.map(({ below }) => below),
    ),
    values: first?.filter((value) =>
      others.every((values) => values.includes(JSON.stringify(value))),
    ),
  }
}

function typeOf(parts: Part[]): string | undefined {
  const [type] = defined(parts.map(({ schema }) => schema.type))
  return Array.isArray(type) ? type.find((one) => one !== 'null') : type
}

/** What a value's schema says wherever it writes it: a default in any part or option is its default. */
export function shapeOf(api: Api, placed: Placed, where: string): Shape {
  const { parts, options } = readingOf(api, placed, where)
  const choices = options.map((option) => shapeOf(api, option, where))
  const lists = defined(choices.map(({ values }) => values))
  // Every option lists its values: the value is one of any. Else a choice is not compared.
  const chosen = lists.length === choices.length && choices.length > 0 ? lists.flat() : undefined
  const own = joined([...parts.map(({ schema }) => limitsOf(schema)), { values: chosen }])
  const inside = propertiesOf(api, placed, where).map(({ name, node, seen }) => {
    const { default: byDefault } = shapeOf(api, { node, seen }, where)
    return byDefault === undefined ? name : `${name} (default ${JSON.stringify(byDefault)})`
  })
  const others = parts.flatMap(({ schema }) => Object.keys(schema)).filter((key) => !isRead(key))
  const item = itemOf(api, placed, where)
  const items =
    item === null ? choices.find((choice) => choice.items)?.items : shapeOf(api, item, where)
  const [byDefault] = defined([
    ...parts.map(({ schema }) => schema.default),
    ...choices.map((choice) => choice.default),
  ])
  const type = typeOf(parts) ?? choices.find((choice) => choice.type)?.type
  const alternatives = options.length > 1 && chosen === undefined ? ['its alternatives'] : []
  const prose =
    parts.some(({ schema }) => speaksOfDefault(schema.description)) ||
    choices.some((choice) => choice.prose)
  return {
    ...own,
    ...(type === undefined ? {} : { type }),
    ...(byDefault === undefined ? {} : { default: byDefault }),
    inside,
    unread: [...new Set([...others, ...alternatives])],
    ...(items === undefined ? {} : { items }),
    ...(prose ? { prose: true as const } : {}),
  }
}

/** The schema of what a list holds; null when no part writes one. */
export function itemOf(api: Api, placed: Placed, where: string): Placed | null {
  const written = readingOf(api, placed, where).parts.filter(
    ({ schema }) => schema.items !== undefined,
  )
  if (written.length === 0) return null
  const nodes = written.map(({ schema }) => schema.items)
  return { node: nodes.length === 1 ? nodes[0] : { allOf: nodes }, seen: seenIn(written) }
}

function seenIn(all: readonly { seen: Seen }[]): Seen {
  return new Set(all.flatMap(({ seen }) => [...seen]))
}

export type Property = Placed & { name: string; required: boolean }

/** The properties of an object schema: every part's, and those an option may add. */
export function propertiesOf(api: Api, placed: Placed, where: string): Property[] {
  const { parts, options: choices } = readingOf(api, placed, where)
  const required = parts.flatMap(({ schema }) =>
    Array.isArray(schema.required) ? schema.required : [],
  )
  const own = parts.flatMap(({ schema, seen }) =>
    Object.entries(schema.properties ?? {}).map(([name, node]) => ({ name, node, seen })),
  )
  const options = choices
    .map((option) => propertiesOf(api, option, where))
    .filter((properties) => properties.length > 0)
  function inEvery(name: string): boolean {
    const asks = options.map((all) => all.some((one) => one.name === name && one.required))
    return asks.length > 0 && !asks.includes(false)
  }
  const names = new Set([...own, ...options.flat()].map(({ name }) => name))
  return [...names].map((name) => {
    const mine = own.filter((one) => one.name === name)
    const theirs = options.flat().filter((one) => one.name === name)
    const either = theirs.length === 0 ? [] : [{ anyOf: theirs.map((one) => one.node) }]
    const nodes = [...mine.map((one) => one.node), ...either]
    return {
      name,
      node: nodes.length === 1 ? nodes[0] : { allOf: nodes },
      seen: seenIn([...mine, ...theirs]),
      required: required.includes(name) || inEvery(name),
    }
  })
}

/** What an answer's node is: a list, an object of named fields, one plain type, or not said. */
export function kindOf(api: Api, placed: Placed, where: string): string {
  const { parts, options } = readingOf(api, placed, where)
  const type = typeOf(parts)
  if (type === 'array' || parts.some(({ schema }) => schema.items !== undefined)) return 'array'
  const kinds = options.map((option) => kindOf(api, option, where))
  if (kinds.includes('array') || kinds.includes('open')) return 'open'
  if (propertiesOf(api, placed, where).length > 0) return 'object'
  return type === undefined || type === 'object' ? (kinds[0] ?? 'open') : type
}
