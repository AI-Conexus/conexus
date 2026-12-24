// What an OpenAPI file says about one operation, each statement with the node it was read from. The
// file is read through a schema of the parts used: a `$ref` that points at nothing, or a part of the
// wrong shape, is refused, never read as absent.
import { z } from 'zod'
import type { Says } from './facts.ts'
import { Refused, RouteName } from './facts.ts'

const Node = z.record(z.string(), z.unknown())

export const Api = z.looseObject({
  paths: Node,
  servers: z.array(z.looseObject({ url: z.string() })).optional(),
})
export type Api = z.infer<typeof Api>

const Reference = z.looseObject({ $ref: z.string() })

const Schema = z.looseObject({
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
})

const Parameter = z.looseObject({
  name: z.string(),
  in: z.enum(['query', 'path', 'header', 'cookie']),
  required: z.boolean().optional(),
  schema: z.unknown().optional(),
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
  /^(page|pagina|offset|start|startat|cursor|pagetoken|nextpagetoken|after|limit|size|per_page|page_?size|maxresults|tamanho_pagina)$/i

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

function shapeOf(api: Api, node: unknown, where: string, seen?: Seen): Shape {
  const found = follow(api, node, seen)
  if (found === null) return {}
  const schema = shaped(Schema, found.node, where)
  const { type, format, enum: values, maximum, maxItems } = schema
  const items =
    schema.items === undefined ? undefined : shapeOf(api, schema.items, where, found.seen)
  return { type, format, default: schema.default, enum: values, maximum, maxItems, items }
}

type Property = { name: string; node: unknown; seen: Seen; required: boolean }

/** The properties of an object schema, those of its `allOf` parts included. */
function propertiesOf(api: Api, node: unknown, where: string, seen?: Seen): Property[] {
  const found = follow(api, node, seen)
  if (found === null) return []
  const schema = shaped(Schema, found.node, where)
  const required = Array.isArray(schema.required) ? schema.required : []
  return [
    ...(schema.allOf ?? []).flatMap((part) => propertiesOf(api, part, where, found.seen)),
    ...Object.entries(schema.properties ?? {}).map(([name, property]) => ({
      name,
      node: property,
      seen: found.seen,
      required: required.includes(name),
    })),
  ]
}

function stated(says: Says, excerpt: object): Stated {
  return { says, excerpt: JSON.stringify(excerpt) }
}

type Placed = { name: string; in: 'query' | 'path' | 'header' | 'body'; required: boolean }

function parameterStated({ name, in: place, required }: Placed, shape: Shape): Stated {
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
  return [...byKey.values()].flatMap(({ name, in: place, required = false, schema = {} }) =>
    place === 'cookie'
      ? []
      : [parameterStated({ name, in: place, required }, shapeOf(api, schema, where))],
  )
}

function jsonSchemaOf(api: Api, node: unknown, where: string): unknown {
  return read(Body, api, node, where).content?.['application/json']?.schema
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
  const { type, items } = read(Schema, api, schema, where)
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
