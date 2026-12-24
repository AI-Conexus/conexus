// The requests a read can send, built from its definition alone: no provider is called.
import type { Operation, ProviderRequest } from '@conexus/connector-sdk'
import { AccountRef } from '@conexus/connector-sdk'
import { z } from 'zod'

export type Read = Operation<unknown, unknown>

const ACCOUNT = { ref: AccountRef.parse('conta-inventada'), label: 'x' }
const INSTANT = '2026-01-01T00:00:00Z'

export function inputSchema(operation: Read): z.core.JSONSchema.JSONSchema {
  return z.toJSONSchema(operation.input, { io: 'input', unrepresentable: 'any' })
}

type Json = z.core.JSONSchema.JSONSchema

function textSample({ format }: Json): string {
  if (format === 'date') return INSTANT.slice(0, 10)
  return format === undefined ? 'abc' : INSTANT
}

function numberSample({ minimum = 1 }: Json): number {
  return minimum
}

function listSample({ items }: Json): unknown[] {
  return [sampleOf((Array.isArray(items) ? items[0] : items) ?? true)]
}

function objectSample({ properties = {} }: Json): unknown {
  return Object.fromEntries(
    Object.entries(properties).map(([name, value]) => [name, sampleOf(value)]),
  )
}

const SAMPLES: Readonly<Record<string, (schema: Json) => unknown>> = {
  string: textSample,
  integer: numberSample,
  number: numberSample,
  boolean: () => true,
  array: listSample,
  object: objectSample,
}

/** A value of the kind a JSON schema asks, so a request shows the parameter that carries it. */
function sampleOf(schema: Json | boolean): unknown {
  if (typeof schema === 'boolean') return INSTANT
  const chosen = schema.const ?? schema.enum?.[0]
  if (chosen !== undefined) return chosen
  if (schema.anyOf?.[0] !== undefined) return sampleOf(schema.anyOf[0])
  const sample = SAMPLES[String(schema.type)]
  return sample === undefined ? INSTANT : sample(schema)
}

export function requestFor(operation: Read, input: unknown): ProviderRequest {
  return operation.request(input, ACCOUNT, new Date(0))
}

/** The input the read probes itself with, every earlier read having answered one row; or null. */
export function probeInput(operation: Read): unknown {
  const answered = new Map(
    operation.from.map((id) => [id, { linhas: [{ id: 'abc' }], temMais: false }]),
  )
  return operation.probe(answered)
}

type Requests = {
  /** The smallest request the read sends; null when it has nothing to probe with. */
  probe: ProviderRequest | null
  /** The probe and the request with every input field filled; the first names the read's route. */
  built: ProviderRequest[]
  /** Why the request with every field could not be built. */
  unbuilt: string | null
}

export function requestsOf(operation: Read): Requests {
  const input = probeInput(operation)
  const probe = input === null ? null : requestFor(operation, input)
  const first = probe === null ? [] : [probe]
  try {
    const full = requestFor(operation, sampleOf(inputSchema(operation)))
    return { probe, built: [...first, full], unbuilt: null }
  } catch (error) {
    const unbuilt = error instanceof Error ? error.message : String(error)
    return { probe, built: first, unbuilt }
  }
}
