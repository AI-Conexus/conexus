import type { Operation } from '@conexus/hub-api'
import {
  ATTEMPT_KEY_HEADER,
  AttemptKey,
  FAILURES,
  failuresOf,
  PROBLEM_MEDIA_TYPE,
  Problem,
} from '@conexus/hub-api'
import type { RouteOptions } from 'fastify'
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { Failure } from './failure.ts'

const JSON_TYPE = 'application/json'
/** The scheme of the Hub's session cookie (security S17). */
export const SESSION_SCHEME = 'cookieSession'

/** The Fastify `schema` of an operation: it validates every part and checks each reply, and the OpenAPI document is read from it (code C28, C29). */
function schemaOf(operation: Operation) {
  const { params, query, body } = operation.input ?? {}
  const answers: readonly { status: number; body?: z.ZodType }[] = [
    operation.success,
    ...(operation.alsoAnswers ?? []),
  ]
  const response: Record<number, unknown> = {}
  for (const answer of answers) {
    if ('body' in answer) {
      response[answer.status] = {
        description: operation.summary,
        content: { [JSON_TYPE]: { schema: answer.body } },
      }
    }
  }
  const byStatus = Object.groupBy(failuresOf(operation), (code) => FAILURES[code].status)
  for (const [status, codes] of Object.entries(byStatus)) {
    response[Number(status)] = {
      description: (codes ?? []).join(', '),
      content: { [PROBLEM_MEDIA_TYPE]: { schema: Problem } },
    }
  }
  return {
    operationId: operation.id,
    summary: operation.summary,
    security: operation.session === undefined && !operation.edge ? [{ [SESSION_SCHEME]: [] }] : [],
    // Fastify warns of a part declared as `undefined`, so an absent part is left out.
    ...(params && { params }),
    ...(query && { querystring: query }),
    ...(body && { body }),
    ...(operation.attemptKey && {
      headers: z.looseObject({ [ATTEMPT_KEY_HEADER.toLowerCase()]: AttemptKey }),
    }),
    response,
  }
}

/**
 * The route `serve` registers and the OpenAPI command reads. An id that cannot exist is the same
 * not-found as one that does not, and it costs no query (code C42, security S10); Fastify reads
 * the path parameters first.
 */
export function routeOf(operation: Operation) {
  return {
    method: operation.method,
    url: operation.path.replaceAll(/\{(\w+)\}/g, ':$1'),
    bodyLimit: operation.bodyLimit,
    config: {
      session: operation.session ?? 'required',
      clientAddress: operation.clientAddress,
      edge: operation.edge,
      failures: failuresOf(operation),
    },
    schema: schemaOf(operation),
    errorHandler: (error: unknown) => {
      if (!hasZodFastifySchemaValidationErrors(error)) throw error
      const refused = error.validation[0]?.instancePath
      if (error.validationContext === 'params') {
        if (
          operation.selectorParam !== undefined &&
          error.validation.length === 1 &&
          refused === `/${operation.selectorParam}`
        )
          throw error
        throw new Failure('NOT_FOUND', { details: { reason: 'MALFORMED' }, cause: error })
      }
      if (operation.namesRefusedPath && error.validationContext === 'body' && refused) {
        throw new Failure('REQUEST_MALFORMED', { named: { path: refused }, cause: error })
      }
      throw error
    },
  } satisfies Partial<RouteOptions>
}
