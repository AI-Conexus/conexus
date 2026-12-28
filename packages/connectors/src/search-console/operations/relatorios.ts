import { createHash } from 'node:crypto'
import type { LocalizedText, Rows } from '@conexus/connector-sdk'
import { post } from '@conexus/connector-sdk'
import { z } from 'zod'
import { REPORT_INPUT, REPORT_PAGE_ROWS, reportRead } from '../../google-reports.ts'
import { Site, sites, UNVERIFIED } from './sites.ts'

/** The row of the API: `keys` in the order of the dimensions asked. */
const Row = z.object({
  keys: z.array(z.string()),
  clicks: z.number(),
  impressions: z.number(),
  ctr: z.number(),
  position: z.number(),
})

/** A period with no data answers no `rows`. */
const Answer = z.object({ rows: z.array(Row).default([]) })

type Keys = (keys: readonly string[]) => Record<string, string>

/** Six decimals: the lake's number column takes no `5e-7`. */
function short(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/**
 * The address without its query string and fragment, which may carry a person's data, and a digest of
 * the whole address, so two that differ only there stay two rows.
 */
export function pageOf(address: string): { pagina: string; variante: string } {
  return {
    pagina: address.replace(/[?#].*$/s, ''),
    variante: createHash('sha256').update(address).digest('hex').slice(0, 16),
  }
}

function outputOf(keysOf: Keys) {
  return Answer.transform(
    ({ rows }): Rows => ({
      linhas: rows.slice(0, REPORT_PAGE_ROWS).map((row) => ({
        ...keysOf(row.keys),
        cliques: row.clicks,
        impressoes: row.impressions,
        ctr: short(row.ctr),
        posicao: short(row.position),
      })),
      temMais: rows.length > REPORT_PAGE_ROWS,
    }),
  )
}

const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })

/** The last `days` days up to the call, in Pacific time, which the API counts its days in. */
function period(at: Date, days: number, asked: { inicio?: string; fim?: string }) {
  const fim = asked.fim ?? PACIFIC.format(at)
  const first = new Date(`${fim}T00:00:00Z`)
  first.setUTCDate(first.getUTCDate() - (days - 1))
  return { startDate: asked.inicio ?? first.toISOString().slice(0, 10), endDate: fim }
}

const Input = z.object({ site: Site, ...REPORT_INPUT })

const Verified = z.object({ site: Site, permissao: z.string() })

function report(a: {
  id: string
  dimensions: readonly string[]
  keysOf: Keys
  days: number
  summary: LocalizedText
  label: LocalizedText
}) {
  return reportRead({
    id: a.id,
    subject: 'busca',
    summary: a.summary,
    label: a.label,
    input: Input,
    output: outputOf(a.keysOf),
    from: [sites.id],
    probe: (earlier): z.infer<typeof Input> | null => {
      const rows = z.object({ linhas: z.array(z.unknown()) }).safeParse(earlier.get(sites.id)).data
      for (const row of rows?.linhas ?? []) {
        const found = Verified.safeParse(row).data
        if (found !== undefined && found.permissao !== UNVERIFIED) return { site: found.site }
      }
      return null
    },
    request: (input, _account, at) =>
      post(`/webmasters/v3/sites/${encodeURIComponent(input.site)}/searchAnalytics/query`, {
        ...period(at, a.days, input),
        dimensions: a.dimensions,
        type: 'web',
        scope: 'overall',
        aggregationType: 'auto',
        dataState: 'final',
        rowLimit: REPORT_PAGE_ROWS + 1,
        startRow: input.offset ?? 0,
      }),
  })
}

export const desempenho = report({
  id: 'desempenho',
  dimensions: ['date'],
  keysOf: ([data = '']) => ({ data }),
  days: 480,
  summary: {
    'pt-BR':
      'Cliques, impressões, taxa de clique e posição média de um site na busca do Google, um dia por linha; sem datas, os últimos 480 dias. Até 1.000 linhas por página.',
    en: "A site's clicks, impressions, click rate and average position on Google Search, one day per row; with no dates, the last 480 days. Up to 1,000 rows a page.",
  },
  label: { 'pt-BR': 'Desempenho na busca', en: 'Search performance' },
})

export const consultas = report({
  id: 'consultas',
  dimensions: ['date', 'query'],
  keysOf: ([data = '', consulta = '']) => ({ data, consulta }),
  days: 90,
  summary: {
    'pt-BR':
      'As buscas que levaram ao site, por dia, com cliques, impressões, taxa de clique e posição; sem datas, os últimos 90 dias. O Google devolve só as principais. Até 1.000 linhas por página.',
    en: 'The searches that led to the site, per day, with clicks, impressions, click rate and position; with no dates, the last 90 days. Google returns the top ones only. Up to 1,000 rows a page.',
  },
  label: { 'pt-BR': 'Buscas', en: 'Searches' },
})

export const paginas = report({
  id: 'paginas',
  dimensions: ['date', 'page'],
  keysOf: ([data = '', address = '']) => ({ data, ...pageOf(address) }),
  days: 90,
  summary: {
    'pt-BR':
      'As páginas do site que apareceram na busca, por dia, sem o que vem depois do `?`; sem datas, os últimos 90 dias. O Google devolve só as principais. Até 1.000 linhas por página.',
    en: "The site's pages that showed up in search, per day, without what follows the `?`; with no dates, the last 90 days. Google returns the top ones only. Up to 1,000 rows a page.",
  },
  label: { 'pt-BR': 'Páginas na busca', en: 'Pages in search' },
})
