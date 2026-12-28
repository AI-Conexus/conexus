import type { LocalizedText, Rows } from '@conexus/connector-sdk'
import { post } from '@conexus/connector-sdk'
import { z } from 'zod'
import { REPORT_INPUT, REPORT_PAGE_ROWS, reportRead } from '../../google-reports.ts'
import { PropertyId, propriedades } from './propriedades.ts'

const Values = z.array(z.object({ value: z.string() }))

/** A period with no visit answers no `rows` and no `rowCount`. */
const Answer = z.object({
  rows: z.array(z.object({ dimensionValues: Values, metricValues: Values })).default([]),
  rowCount: z.int().default(0),
})

/** `20261201`, as the API writes a day. */
const Day = z
  .string()
  .regex(/^\d{8}$/)
  .transform((day) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`)

/** A metric arrives as text. */
const Metric = z.string().min(1).pipe(z.coerce.number())

/** Each field of an answer's row: the API's name and the name the row takes. */
type Fields = readonly (readonly [api: string, field: string])[]

function outputOf(dimensions: Fields, metrics: Fields) {
  return Answer.transform(({ rows, rowCount }, ctx): Rows => {
    const linhas = rows.slice(0, REPORT_PAGE_ROWS).map((row) => {
      const [day, ...rest] = row.dimensionValues
      const fields: Record<string, string | number> = { data: Day.parse(day?.value) }
      for (const [at, [, field]] of dimensions.entries()) fields[field] = rest[at]?.value ?? ''
      for (const [at, [, field]] of metrics.entries()) {
        const found = Metric.safeParse(row.metricValues[at]?.value)
        if (!found.success) ctx.addIssue({ code: 'custom', path: ['rows'], message: field })
        else fields[field] = found.data
      }
      return fields
    })
    return { linhas, temMais: rows.length > REPORT_PAGE_ROWS, total: rowCount }
  })
}

const Input = z.object({ propriedade: PropertyId, ...REPORT_INPUT })

const Listed = z.object({ linhas: z.array(z.object({ propriedade: PropertyId })) })

function report(a: {
  id: string
  dimensions: Fields
  metrics: Fields
  days: number
  summary: LocalizedText
  label: LocalizedText
}) {
  const output = outputOf(a.dimensions, a.metrics)
  const dimensions = ['date', ...a.dimensions.map(([name]) => name)]
  return reportRead({
    id: a.id,
    subject: 'visitas',
    summary: a.summary,
    label: a.label,
    input: Input,
    output,
    from: [propriedades.id],
    probe: (earlier): z.infer<typeof Input> | null => {
      const [first] = Listed.safeParse(earlier.get(propriedades.id)).data?.linhas ?? []
      return first === undefined ? null : { propriedade: first.propriedade }
    },
    request: (input) => ({
      ...post(`/v1beta/properties/${input.propriedade}:runReport`, {
        dimensions: dimensions.map((name) => ({ name })),
        metrics: a.metrics.map(([name]) => ({ name })),
        // Relative days are of the property's own time zone; today is not whole yet.
        dateRanges: [
          { startDate: input.inicio ?? `${a.days}daysAgo`, endDate: input.fim ?? 'yesterday' },
        ],
        // A page starts at a row number, so the rows need one order.
        orderBys: dimensions.map((dimensionName) => ({ dimension: { dimensionName } })),
        keepEmptyRows: false,
        offset: String(input.offset ?? 0),
        limit: String(REPORT_PAGE_ROWS + 1),
      }),
      to: 'data',
    }),
  })
}

export const visaoGeral = report({
  id: 'visaoGeral',
  dimensions: [],
  metrics: [
    ['sessions', 'sessoes'],
    ['totalUsers', 'usuarios'],
    ['newUsers', 'usuarios_novos'],
    ['engagedSessions', 'sessoes_engajadas'],
    ['screenPageViews', 'visualizacoes'],
    ['keyEvents', 'eventos_principais'],
  ],
  days: 480,
  summary: {
    'pt-BR':
      'Sessões, usuários, visualizações e eventos principais de uma propriedade, um dia por linha; sem datas, os últimos 480 dias até ontem. Até 1.000 linhas por página.',
    en: "A property's sessions, users, views and key events, one day per row; with no dates, the last 480 days up to yesterday. Up to 1,000 rows a page.",
  },
  label: { 'pt-BR': 'Visão geral', en: 'Overview' },
})

export const canais = report({
  id: 'canais',
  dimensions: [['sessionDefaultChannelGroup', 'canal']],
  metrics: [
    ['sessions', 'sessoes'],
    ['totalUsers', 'usuarios'],
    ['keyEvents', 'eventos_principais'],
  ],
  days: 480,
  summary: {
    'pt-BR':
      'De onde vêm as visitas, por canal e dia; sem datas, os últimos 480 dias até ontem. Até 1.000 linhas por página.',
    en: 'Where visits come from, per channel and day; with no dates, the last 480 days up to yesterday. Up to 1,000 rows a page.',
  },
  label: { 'pt-BR': 'Canais', en: 'Channels' },
})

export const paginas = report({
  id: 'paginas',
  dimensions: [['pagePath', 'pagina']],
  metrics: [
    ['screenPageViews', 'visualizacoes'],
    ['totalUsers', 'usuarios'],
  ],
  days: 90,
  summary: {
    'pt-BR':
      'As páginas vistas, pelo caminho e por dia; sem datas, os últimos 90 dias até ontem. Até 1.000 linhas por página.',
    en: 'The pages seen, by path and day; with no dates, the last 90 days up to yesterday. Up to 1,000 rows a page.',
  },
  label: { 'pt-BR': 'Páginas vistas', en: 'Pages seen' },
})
