// The shape every Conta Azul list shares: a page by its number, a size it accepts, a total that ends it.
import type {
  ListRead,
  LocalizedText,
  Operation,
  OperationId,
  ProviderRequest,
} from '@conexus/connector-sdk'
import { defineOperation, Rows } from '@conexus/connector-sdk'
import { z } from 'zod'
import { rowsAnswer } from '../answer.ts'
import { datedIn } from '../time.ts'

/**
 * The sizes a list takes. People, products and sales document them as an enum (open-api-person,
 * open-api-inventory, sales-apis-openapi `tamanho_pagina`); the financial accounts, the categories
 * and the cost centers document a maximum of 1000, and these sizes are under it.
 */
export const SIZES = [10, 20, 50, 100, 200, 500, 1000] as const

/**
 * The receivables, the payables and the services document no maximum, only the default of 10, so a
 * page asks 10 until the recording session measures more (card #2245, U3, measure 7).
 */
export const DEFAULT_SIZE = [10] as const

/** A Conta Azul id: the documented ones are UUIDs; any path segment the kit sends is plainer still. */
export const PathId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/)

/** Where a page keeps its rows and its total, and the fields it dates in São Paulo's hour. */
export type Envelope = Readonly<{ rows: string; total: string; dated?: readonly string[] }>

/** The rows of a page and the total of the list, with each São Paulo date as an instant. */
export function pageOutput(envelope: Envelope, unwrap = false): z.ZodType<Rows> {
  const Page = z.looseObject({
    [envelope.rows]: z.array(z.record(z.string(), z.unknown())),
  })
  return z
    .preprocess(
      // The services' page documents its envelope inside a list of one (open-api-service, `obterServicosPorFiltro`).
      (body) => (unwrap && Array.isArray(body) && body.length === 1 ? body[0] : body),
      Page,
    )
    .transform((page, context) => {
      const total = totalAt(page, envelope.total)
      if (total === undefined) {
        context.addIssue({ code: 'custom', path: envelope.total.split('.'), message: 'no total' })
        return z.NEVER
      }
      const rows = z.array(z.record(z.string(), z.unknown())).parse(page[envelope.rows])
      return Rows.parse({
        linhas: rows.map((row) => datedIn(row, envelope.dated ?? [])),
        temMais: null,
        total,
      })
    })
}

function totalAt(page: Readonly<Record<string, unknown>>, path: string): number | undefined {
  const value = path
    .split('.')
    .reduce<unknown>(
      (at, key) => (typeof at === 'object' && at !== null ? Reflect.get(at, key) : undefined),
      page,
    )
  return z.int().min(0).safeParse(value).data
}

/** The page's input: its number from 1, and a size it accepts. */
export function pageInput(sizes: readonly number[]) {
  return {
    pagina: z.int().min(1).optional(),
    tamanho_pagina: z.literal([...sizes]).optional(),
  }
}

export function pagingOf(sizes: readonly number[]): ListRead['paging'] {
  return { kind: 'PAGE', page: 'pagina', size: 'tamanho_pagina', sizes }
}

/** The first row's `id` of an earlier read, for a probe that reads one record by it. */
export function firstIdOf(earlier: ReadonlyMap<OperationId, unknown>, read: OperationId) {
  const [row] = Rows.safeParse(earlier.get(read)).data?.linhas ?? []
  return PathId.safeParse(row?.id).data ?? null
}

/** A list read of Conta Azul: the page, the size, and the filters its route takes. */
export function listRead<I extends Readonly<{ pagina?: number; tamanho_pagina?: number }>>(spec: {
  id: string
  subject: string
  summary: LocalizedText
  label: LocalizedText
  input: z.ZodType<I>
  output: z.ZodType<Rows>
  sizes: readonly number[]
  changed?: ListRead['changed']
  from?: readonly string[]
  probe: (earlier: ReadonlyMap<OperationId, unknown>) => NoInfer<I> | null
  request: (input: I) => ProviderRequest
}): Operation<I, Rows, 'read'> {
  const { sizes, changed = null, output, ...read } = spec
  return defineOperation({
    ...read,
    class: 'read' as const,
    idempotent: true,
    list: { paging: pagingOf(sizes), changed },
    output,
    answer: rowsAnswer(output),
  })
}
