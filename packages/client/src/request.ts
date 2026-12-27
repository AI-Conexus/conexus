import type { Operation } from '@conexus/contracts'
import type { z } from 'zod'

type Part = 'params' | 'query' | 'body'
type PartOf<O extends Operation, K extends Part> = O['input'] extends {
  [P in K]: infer S extends z.ZodType
}
  ? z.input<S>
  : never
type Has<O extends Operation, K extends Part> = [PartOf<O, K>] extends [never] ? false : true

/** What a call of `O` is given: the address parameters and query, the body and, for a create, its attempt key. */
export type RequestParts<O extends Operation> = (Has<O, 'params'> extends true
  ? { params: PartOf<O, 'params'> }
  : unknown) &
  (Has<O, 'query'> extends true ? { query: PartOf<O, 'query'> } : unknown) &
  (Has<O, 'body'> extends true ? { body: PartOf<O, 'body'> } : unknown) &
  (O['attemptKey'] extends true ? { attemptKey: string } : unknown)

/**
 * `undefined` for an operation that takes nothing. Code that holds an operation only as `Operation`,
 * such as a binding over every operation, passes any object.
 */
export type CallVariables<O extends Operation> = Operation extends O
  ? object | undefined
  : unknown extends RequestParts<O>
    ? undefined
    : RequestParts<O>

export type Output<O extends Operation> = O['success'] extends { body: infer S extends z.ZodType }
  ? z.output<S>
  : undefined

/**
 * What `addressOf` and the request read from a call's variables. The overload types them, and the
 * Hub alone validates them: a send never parses them again.
 */
export type Sent = {
  params?: Record<string, string | number>
  query?: Record<string, string | number | undefined>
  body?: unknown
  attemptKey?: string
}

export function addressOf(operation: Operation, sent: Sent): string {
  const path = operation.path.replaceAll(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(sent.params?.[name] ?? ''),
  )
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(sent.query ?? {})) {
    if (value !== undefined) query.set(name, String(value))
  }
  return query.size === 0 ? path : `${path}?${query}`
}
