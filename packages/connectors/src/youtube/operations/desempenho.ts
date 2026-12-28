import type { Rows } from '@conexus/connector-sdk'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { pacificPeriod, REPORT_INPUT, REPORT_PAGE_ROWS, reportRead } from '../../google-reports.ts'
import { canais, YouTubeId } from './canais.ts'

/** The metrics of the API and the name each takes in a row. */
const METRICS = [
  ['views', 'visualizacoes'],
  ['estimatedMinutesWatched', 'minutos_assistidos'],
  ['averageViewDuration', 'duracao_media'],
  ['subscribersGained', 'inscritos_ganhos'],
  ['subscribersLost', 'inscritos_perdidos'],
  ['likes', 'curtidas'],
  ['comments', 'comentarios'],
  ['shares', 'compartilhamentos'],
] as const

/** A table of columns: the header names each cell of a row. A period with no data has no `rows`. */
const Answer = z.object({
  columnHeaders: z.array(z.object({ name: z.string() })),
  rows: z.array(z.array(z.union([z.string(), z.number()]))).default([]),
})

const Day = z.object({ day: z.iso.date() })

const output = Answer.transform(({ columnHeaders, rows }, ctx): Rows => {
  const at = new Map(columnHeaders.map(({ name }, place) => [name, place]))
  const linhas = rows.slice(0, REPORT_PAGE_ROWS).map((row) => {
    const day = Day.safeParse({ day: row[at.get('day') ?? -1] })
    if (!day.success) ctx.addIssue({ code: 'custom', path: ['rows'], message: 'day' })
    const fields: Record<string, string | number> = { data: day.data?.day ?? '' }
    for (const [metric, field] of METRICS) {
      const cell = row[at.get(metric) ?? -1]
      if (typeof cell !== 'number')
        ctx.addIssue({ code: 'custom', path: ['rows'], message: metric })
      else fields[field] = cell
    }
    return fields
  })
  return { linhas, temMais: rows.length > REPORT_PAGE_ROWS }
})

const Input = z.object({ canal: YouTubeId, ...REPORT_INPUT })

const Listed = z.object({ linhas: z.array(z.object({ canal: YouTubeId })) })

/** The last days a report with no dates covers. */
const DAYS = 480

export const desempenho = reportRead({
  id: 'desempenho',
  subject: 'canal',
  summary: {
    'pt-BR':
      'Como um canal foi, um dia por linha: visualizações, minutos assistidos, duração média, inscritos, curtidas, comentários e compartilhamentos; sem datas, os últimos 480 dias. Até 1.000 linhas por página.',
    en: 'How a channel did, one day per row: views, minutes watched, average duration, subscribers, likes, comments and shares; with no dates, the last 480 days. Up to 1,000 rows a page.',
  },
  label: { 'pt-BR': 'Desempenho do canal', en: 'Channel performance' },
  input: Input,
  output,
  from: [canais.id],
  probe: (earlier): z.infer<typeof Input> | null => {
    const [first] = Listed.safeParse(earlier.get(canais.id)).data?.linhas ?? []
    return first === undefined ? null : { canal: first.canal }
  },
  request: (input, _account, at) => {
    const { startDate, endDate } = pacificPeriod(at, DAYS, input)
    return {
      // developers.google.com/youtube/analytics/reference/reports/query: `startIndex` starts at 1.
      ...get('/v2/reports', {
        ids: `channel==${input.canal}`,
        startDate,
        endDate,
        dimensions: 'day',
        metrics: METRICS.map(([metric]) => metric).join(','),
        sort: 'day',
        startIndex: (input.offset ?? 0) + 1,
        maxResults: REPORT_PAGE_ROWS + 1,
      }),
      to: 'relatorios',
    }
  },
})
