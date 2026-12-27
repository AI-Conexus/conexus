// Defect: the OpenAPI document is written by hand or drifts from the Zod operations, or an
// operation's schema cannot be converted and nobody notices (code C28, C29).
// The document is read from the route schema `serve` registers for every operation
// `@conexus/contracts` exports through `defineOperation` (apps/server/src/infra/http/operation-route.ts),
// never committed; an export that did not pass through it is not emitted:
// `pnpm run openapi [out.json]` prints it or writes it. An operation's schema that
// `z.toJSONSchema` cannot express (a `z.date()`, for one) stops the command with the operation's id
// and exit code 1; a transform under `io: 'input'` converts without error and is not refused.
// A success body is `application/json`; a failure is a Problem under `application/problem+json`,
// the type the Hub sends (apps/server/src/infra/http/http.ts). An operation's failures are its own
// and the platform's (`failuresOf`). A real Hub's success (`getHealth`) and its 401, 403, 413, 415
// and 400 refusals are checked against the document through `app.inject`, no socket, by
// apps/server/src/openapi-contract.test.ts.
// Each operation's access is its `security`: one with no `session` mark requires the cookie
// session, every other (`optional`, `none`, `edge`) carries `security: []`. The body limit
// (`bodyLimit`) is not emitted: OpenAPI 3.1 has no field for it and an `x-` extension would be
// invented. Revalidation date: the Zod row of docs/reference/boundaries.md.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { Operation } from '@conexus/contracts'
import * as api from '@conexus/contracts'
import { isDeclaredOperation, Problem, SESSION_COOKIE } from '@conexus/contracts'
import swagger from '@fastify/swagger'
import Fastify from 'fastify'
import {
  createJsonSchemaTransform,
  createJsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod'
import { z } from 'zod'
import { routeOf, SESSION_SCHEME } from '../apps/server/src/infra/http/operation-route.ts'

type Json = Record<string, unknown>
const Named = z.object({ operationId: z.string() })

z.globalRegistry.add(Problem, { id: 'Problem' })
// The plugin turns a schema with no JSON form into `{}` unless it is told to refuse it.
const zodToJsonConfig = { unrepresentable: 'throw' } as const
const jsonSchemaTransform = createJsonSchemaTransform({ zodToJsonConfig })

export function operations(exported: object = api): Operation[] {
  return Object.values(exported).flatMap((value) => (isDeclaredOperation(value) ? [value] : []))
}

export async function emitOpenApi(list: readonly Operation[] = operations()): Promise<Json> {
  const app = Fastify({ exposeHeadRoutes: false })
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'Conexus Hub', version: '0.0.0' },
      components: {
        securitySchemes: {
          [SESSION_SCHEME]: { type: 'apiKey', in: 'cookie', name: SESSION_COOKIE },
        },
      },
    },
    transform: (document) => {
      const id = Named.safeParse(document.schema).data?.operationId
      try {
        const { schema, url } = jsonSchemaTransform(document)
        const operation = list.find((one) => one.id === id)
        if (!schema || !operation) return { schema, url }
        // A reply with no body has no schema for Fastify to check; the swagger plugin leaves a `null` type without content.
        const none = [operation.success, ...(operation.alsoAnswers ?? [])].filter(
          (answer) => !('body' in answer),
        )
        const response: Record<string, unknown> = Object.fromEntries(
          none.map((answer) => [answer.status, { type: 'null', description: operation.summary }]),
        )
        Object.assign(response, schema.response)
        return { schema: { ...schema, response }, url }
      } catch (error) {
        throw new Error(`${id} has a schema with no JSON form`, { cause: error })
      }
    },
    transformObject: createJsonSchemaTransformObject({ zodToJsonConfig }),
  })
  for (const operation of list) app.route({ ...routeOf(operation), handler: () => undefined })
  await app.ready()
  return z.record(z.string(), z.unknown()).parse(app.swagger())
}

/** The `pnpm run openapi` command; a throw from the emitter is its exit code 1. */
export async function emitCommand(
  args: string[],
  list: readonly Operation[] = operations(),
): Promise<void> {
  const text = `${JSON.stringify(await emitOpenApi(list), null, 2)}\n`
  const out = args[0]
  if (out) writeFileSync(out, text)
  else process.stdout.write(text)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await emitCommand(process.argv.slice(2))
}
