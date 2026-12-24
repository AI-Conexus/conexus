// What an OpenAPI file says about one operation, each statement with the node it was read from. The
// file is read through a schema of the parts used: a `$ref` that points at nothing, or a part of the
// wrong shape, is refused, never read as absent.
import { z } from 'zod'
import type { Says } from './facts.ts'
import { Refused, RouteName } from './facts.ts'

const Node = z.record(z.string(), z.unknown())

// Swagger 2.0 writes a parameter's default and an answer's schema in other places: it is not read.
export const Api = z.looseObject({
  openapi: z.string().regex(/^3\./),
  paths: Node,
  servers: z.array(z.looseObject({ url: z.string() })).optional(),
})
export type Api = z.infer<typeof Api>

const Reference = z.looseObject({ $ref: z.string() })

const Schema = z.looseObject({
  $ref: z.string().optional(),
  type: z.union([z.string(), z.array(z.string())]).optional(),
  format: z.string().optional(),
  default: z.json().optional(),
  enum: z.array(z.json()).optional(),
  maximum: z.number().optional(),
  maxItems: z.number().optional(),
  items: z.unknown().optional(),
  properties: Node.optional(),
  required: z.union([z.array(z.string()), z.boolean()]).optional(),
  allOf: z.array(z.unknown()).optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
})

const Parameter = z.looseObject({
  name: z.string(),
  in: z.enum(['query', 'path', 'header', 'cookie']),
  required: z.boolean().optional(),
  schema: z.unknown().optional(),
  content: z.record(z.string(), z.looseObject({ schema: z.unknown().optional() })).optional(),
})

/** A request body or a response: what it carries, by media type. */
const Body = z.looseObject({
  content: z.record(z.string(), z.looseObject({ schema: z.unknown().optional() })).optional(),
})

const Operation = z.looseObject({
  operationId: z.string().optional(),
  parameters: z.array(z.unknown()).optional(),
  requestBody: z.unknown().optional(),
  responses: Node.optional(),
})

const PathItem = z.looseObject({ parameters: z.array(z.unknown()).optional() })

/** The parameters that page a list, by the names providers give them. */
const PAGING_NAMES =
  /^(\$?(top|skip)|page|pagina|offset|start|startat|cursor|page_?token|next_?page_?token|after|limit|limite|size|per_page|page_?size|maxresults|tamanho_pagina|registros_por_pagina)$/i

export type Stated = { says: Says; excerpt: string }

/** The references followed on the way to a node: a schema may hold itself. */
type Seen = ReadonlySet<string>
type Found = { node: unknown; seen: Seen }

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

/** The node a chain of `$ref` ends at; null when the chain comes back to one already followed. */
function follow(api: Api, start: unknown, seen: Seen = new Set()): Found | null {
  let node = start
  const followed = new Set(seen)
  for (let ref = Reference.safeParse(node); ref.success; ref = Reference.safeParse(node)) {
    if (followed.has(ref.data.$ref)) return null
    followed.add(ref.data.$ref)
    node = pointed(api, ref.data.$ref)
  }
  return { node, seen: followed }
}

function shaped<T>(schema: z.ZodType<T>, node: unknown, where: string): T {
  const parsed = schema.safeParse(node)
  if (!parsed.success) throw new Refused(`${where}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** A node that is not part of a recursion, through its references. */
function read<T>(schema: z.ZodType<T>, api: Api, node: unknown, where: string): T {
  const found = follow(api, node)
  if (found === null) throw new Refused(`${where}: a $ref that only points at itself`)
  return shaped(schema, found.node, where)
}

/** The keys of a schema a fact is read from: prose and examples left out, so a reword changes nothing. */
type Shape = Pick<
  z.infer<typeof Schema>,
  'type' | 'format' | 'default' | 'enum' | 'maximum' | 'maxItems'
> & { items?: Shape | undefined }

type Part = { schema: z.infer<typeof Schema>; seen: Seen }
type Placed = { node: unknown; seen: Seen }

/** Every schema that holds at once for a node: itself, what its `$ref` names and its `allOf` parts. */
function partsOf(api: Api, node: unknown, where: string, seen: Seen = new Set()): Part[] {
  const schema = shaped(Schema, node, where)
  const { $ref: ref } = schema
  const inside = ref === undefined ? seen : new Set([...seen, ref])
  const named =
    ref === undefined || seen.has(ref) ? [] : partsOf(api, pointed(api, ref), where, inside)
  const all = (schema.allOf ?? []).flatMap((part) => partsOf(api, part, where, inside))
  return [{ schema, seen: inside }, ...named, ...all]
}

/** The schemas the value may be instead of one another (`anyOf`, `oneOf`). */
function optionsOf(parts: Part[]): Placed[] {
  return parts.flatMap(({ schema, seen }) =>
    [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])].map((node) => ({ node, seen })),
  )
}

function first<K extends keyof Shape>(all: readonly Pick<Shape, K>[], key: K): Shape[K] {
  return all.find((one) => one[key] !== undefined)?.[key]
}

/** The values allowed: the node's own, or every option's when each one names its own. */
function valuesOf(parts: Part[], options: Shape[]): Shape['enum'] {
  const own = first(
    parts.map(({ schema }) => schema),
    'enum',
  )
  if (own !== undefined || options.length === 0) return own
  const lists = options.map((option) => option.enum)
  return lists.includes(undefined) ? undefined : lists.flatMap((list) => list ?? [])
}

function itemsOf(api: Api, parts: Part[], options: Shape[], where: string): Shape | undefined {
  const written = parts.filter(({ schema }) => schema.items !== undefined)
  if (written.length === 0) return first(options, 'items')
  const seen = new Set(written.flatMap((part) => [...part.seen]))
  const nodes = written.map(({ schema }) => schema.items)
  const node = nodes.length === 1 ? nodes[0] : { allOf: nodes }
  return shapeOf(api, node, where, seen)
}

/** What a value's schema says wherever it writes it: a default in any part or option is its default. */
function shapeOf(api: Api, node: unknown, where: string, seen?: Seen): Shape {
  const parts = partsOf(api, node, where, seen)
  const options = optionsOf(parts)
    .map((option) => shapeOf(api, option.node, where, option.seen))
    .filter(({ type }) => type !== 'null')
  const all = [...parts.map(({ schema }) => schema), ...options]
  const maxima = all.flatMap(({ maximum }) => (maximum === undefined ? [] : [maximum]))
  return {
    type: first(all, 'type'),
    format: first(all, 'format'),
    default: first(all, 'default'),
    enum: valuesOf(parts, options),
    maximum: maxima.length === 0 ? undefined : Math.min(...maxima),
    maxItems: first(all, 'maxItems'),
    items: itemsOf(api, parts, options, where),
  }
}

type Property = Placed & { name: string; required: boolean }

/** The properties of an object schema: every part's, and those an option may add. */
function propertiesOf(api: Api, node: unknown, where: string, seen?: Seen): Property[] {
  const parts = partsOf(api, node, where, seen)
  const required = parts.flatMap(({ schema }) =>
    Array.isArray(schema.required) ? schema.required : [],
  )
  const own = parts.flatMap(({ schema, seen }) =>
    Object.entries(schema.properties ?? {}).map(([name, node]) => ({ name, node, seen })),
  )
  const options = optionsOf(parts)
    .map((option) => propertiesOf(api, option.node, where, option.seen))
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
      seen: new Set([...mine, ...theirs].flatMap((one) => [...one.seen])),
      required: required.includes(name) || inEvery(name),
    }
  })
}

function stated(says: Says, excerpt: object): Stated {
  return { says, excerpt: JSON.stringify(excerpt) }
}

type Named = { name: string; in: 'query' | 'path' | 'header' | 'body'; required: boolean }

function parameterStated({ name, in: place, required }: Named, shape: Shape): Stated {
  const byDefault = shape.default ?? shape.items?.default
  const values = shape.enum ?? shape.items?.enum
  const pages = (place === 'query' || place === 'body') && PAGING_NAMES.test(name)
  const says: Says = {
    about: 'parameter',
    name,
    in: place,
    required,
    ...(pages ? { pages } : {}),
    // An empty text is no default: it filters nothing.
    ...(byDefault === undefined || byDefault === '' ? {} : { default: byDefault }),
    ...(shape.maximum === undefined ? {} : { max: shape.maximum }),
    ...(values === undefined ? {} : { values }),
  }
  return stated(says, { name, in: place, required, schema: shape })
}

/** The parameters of the path and of the operation; the operation's replaces the path's. */
function parameterFacts(api: Api, nodes: unknown[], where: string): Stated[] {
  const byKey = new Map(
    nodes
      .map((node) => read(Parameter, api, node, where))
      .map((parameter) => [`${parameter.in}:${parameter.name}`, parameter]),
  )
  return [...byKey.values()].flatMap(({ name, in: place, required = false, schema, content }) => {
    if (place === 'cookie') return []
    const written = schema ?? Object.values(content ?? {})[0]?.schema ?? {}
    return [parameterStated({ name, in: place, required }, shapeOf(api, written, where))]
  })
}

/** The schema of a body: its JSON media type, else the first one written. */
function jsonSchemaOf(api: Api, node: unknown, where: string): unknown {
  const content = read(Body, api, node, where).content ?? {}
  const types = Object.keys(content)
  const chosen = types.find((type) => type.includes('json')) ?? types[0]
  return chosen === undefined ? undefined : content[chosen]?.schema
}

function bodyFacts(api: Api, requestBody: unknown, where: string): Stated[] {
  if (requestBody === undefined) return []
  const schema = jsonSchemaOf(api, requestBody, where)
  if (schema === undefined) return []
  return propertiesOf(api, schema, where).map(({ name, node, seen, required }) =>
    parameterStated({ name, in: 'body', required }, shapeOf(api, node, where, seen)),
  )
}

type Field = { field: string; type: Shape['type'] }

/** The fields of a page's envelope, one level of nesting included. */
function fieldsOf(api: Api, schema: unknown, where: string): Field[] {
  const properties = propertiesOf(api, schema, where)
  const nested = properties.flatMap(({ name, node, seen }) =>
    propertiesOf(api, node, where, seen).map((inner) => ({
      ...inner,
      name: `${name}.${inner.name}`,
    })),
  )
  return [...properties, ...nested].map(({ name, node, seen }) => ({
    field: name,
    type: shapeOf(api, node, where, seen).type ?? 'object',
  }))
}

/** Where a successful answer keeps its rows and its total. */
function answerFacts(api: Api, schema: unknown, where: string): Stated[] {
  const { type } = shapeOf(api, schema, where)
  const items = partsOf(api, schema, where).find((part) => part.schema.items !== undefined)?.schema
    .items
  // A bare list is its own rows; some files write an envelope as a list of one page.
  const bare = type === 'array' ? [stated({ about: 'rows', field: '' }, { type })] : []
  const fields = fieldsOf(api, type === 'array' ? (items ?? {}) : schema, where)
  const top = fields.filter(({ field }) => !field.includes('.'))
  const envelope = Object.fromEntries(top.map(({ field, type }) => [field, type]).toSorted())
  const rows = top
    .filter(({ type }) => type === 'array')
    .map(({ field }) => stated({ about: 'rows', field }, envelope))
  const totals = fields
    .filter(({ field, type }) => /total/i.test(field) && ['integer', 'number'].includes(`${type}`))
    .map(({ field, type }) => stated({ about: 'total', field }, { [field]: type }))
  return [...bare, ...rows, ...totals]
}

function responseFacts(api: Api, status: string, response: unknown, where: string): Stated[] {
  // An error keeps its status alone: its description is prose, and a reword is no change.
  if (Number(status) >= 400) return [stated({ about: 'error', status }, { status })]
  if (!status.startsWith('2')) return []
  const schema = jsonSchemaOf(api, response, where)
  return schema === undefined ? [] : answerFacts(api, schema, where)
}

/** The operation of `METHOD /path` and the parameters its path shares, or null. */
function operationAt(api: Api, route: string): { node: unknown; shared: unknown[] } | null {
  const [verb = '', path = ''] = route.split(' ')
  if (api.paths[path] === undefined) return null
  const item = read(PathItem, api, api.paths[path], route)
  const node = item[verb.toLowerCase()]
  return node === undefined ? null : { node, shared: item.parameters ?? [] }
}

/** What the file says about `METHOD /path`, or a refusal when it does not have the operation. */
export function extract(api: Api, route: string): Stated[] {
  const found = operationAt(api, RouteName.parse(route))
  if (found === null) throw new Refused(`${route} is not in the source`)
  const operation = read(Operation, api, found.node, route)
  return [
    stated({ about: 'route' }, { route, operationId: operation.operationId ?? null }),
    ...parameterFacts(api, [...found.shared, ...(operation.parameters ?? [])], route),
    ...bodyFacts(api, operation.requestBody, route),
    ...Object.entries(operation.responses ?? {}).flatMap(([status, response]) =>
      responseFacts(api, status, response, route),
    ),
  ]
}

/** The route as the file writes it for a recorded one, which may carry a prefix before the path. */
export function documentRoute(api: Api, route: string): string | undefined {
  const [verb = '', path = ''] = route.split(' ')
  return Object.keys(api.paths)
    .filter((known) => path.endsWith(known) && operationAt(api, `${verb} ${known}`) !== null)
    .toSorted((one, other) => other.length - one.length)
    .map((known) => `${verb} ${known}`)[0]
}

/** The part of the path every server of the file puts before its routes. */
export function serverPrefix(api: Api): string {
  const url = api.servers?.[0]?.url
  return url === undefined || !URL.canParse(url) ? '' : new URL(url).pathname.replace(/\/$/, '')
}
