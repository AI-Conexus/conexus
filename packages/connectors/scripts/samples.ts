// Invented inputs for a read, made from its own input schema, so a request shows every parameter that
// carries one of its fields.
import { z } from 'zod'

type Json = z.core.JSONSchema.JSONSchema

const TEXT = 'conexus-amostra'
const INSTANT = '2026-01-01T00:00:00Z'

export function inputSchema(operation: { input: z.ZodType }): Json {
  return z.toJSONSchema(operation.input, { io: 'input', unrepresentable: 'any' })
}

function textSamples({ format }: Json): unknown[] {
  if (format === 'date') return [INSTANT.slice(0, 10)]
  return [format === undefined ? TEXT : INSTANT]
}

/**
 * Two low ones, because a read may leave out the value that is its source's own default, and the
 * input's largest, which a caller can send and the source may refuse.
 */
function numberSamples({ minimum = 1, maximum = minimum + 1 }: Json): unknown[] {
  return [...new Set([minimum, Math.min(minimum + 1, maximum), maximum])]
}

function listSamples({ items }: Json): unknown[] {
  return samplesOf((Array.isArray(items) ? items[0] : items) ?? true).map((one) => [one])
}

/** An object with the first sample of each field, then one more for each other sample of a field. */
function objectSamples({ properties = {} }: Json): object[] {
  const fields = Object.entries(properties).map(([name, value]) => ({
    name,
    samples: samplesOf(value),
  }))
  const base = Object.fromEntries(fields.map(({ name, samples }) => [name, samples[0]]))
  const varied = fields.flatMap(({ name, samples }) =>
    samples.slice(1).map((one) => ({ ...base, [name]: one })),
  )
  return [base, ...varied]
}

const SAMPLES: Readonly<Record<string, (schema: Json) => unknown[]>> = {
  string: textSamples,
  integer: numberSamples,
  number: numberSamples,
  boolean: () => [true, false],
  null: () => [null],
  array: listSamples,
  object: objectSamples,
}

/** Values of the kind a JSON schema asks: one for each value or shape it chooses between. */
function samplesOf(schema: Json | boolean): unknown[] {
  if (typeof schema === 'boolean') return [INSTANT]
  if (schema.const !== undefined) return [schema.const]
  if (schema.enum !== undefined) return [...schema.enum]
  const options = [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]
  if (options.length > 0) return options.flatMap(samplesOf)
  if (schema.allOf !== undefined) {
    const parts = schema.allOf.map(samplesOf)
    const base = Object.assign({}, ...parts.map(([first]) => first))
    return parts.flatMap((part) => part.map((one) => ({ ...base, ...Object(one) })))
  }
  return SAMPLES[String(schema.type)]?.(schema) ?? [INSTANT]
}

export function inputSamples(operation: { input: z.ZodType }): unknown[] {
  return samplesOf(inputSchema(operation))
}

/** The plain values a schema itself lists: a request that sends one sends what the read accepts. */
export function listedValues(schema: Json | boolean): string[] {
  if (typeof schema === 'boolean') return []
  const own = [schema.const, ...(schema.enum ?? [])].filter((value) => value !== undefined)
  const { properties = {}, items = [], anyOf = [], oneOf = [], allOf = [] } = schema
  const inside = [...Object.values(properties), ...[items].flat(), ...anyOf, ...oneOf, ...allOf]
  return [...own.map(String), ...inside.flatMap(listedValues)]
}
