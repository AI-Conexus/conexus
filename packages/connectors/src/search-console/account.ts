// The tables each account has of its own: three reports of each verified site.
import { createHash } from 'node:crypto'
import type { ConnectorTables } from '@conexus/connector-sdk'
import { defineOperation } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../google.ts'
import type { Report } from '../google-reports.ts'
import { reportColumn, reportsOf, reportTables } from '../google-reports.ts'
import { consultas, desempenho, paginas } from './operations/relatorios.ts'
import { Site, SiteList, siteRequest, sitesRequest, UNVERIFIED } from './operations/sites.ts'

const DAY = reportColumn('data', 'date', {
  'pt-BR': 'O dia, no horário do Pacífico',
  en: 'The day, in Pacific time',
})

const MEASURES = [
  reportColumn('cliques', 'bigint', { 'pt-BR': 'Os cliques no site', en: 'Clicks to the site' }),
  reportColumn('impressoes', 'bigint', {
    'pt-BR': 'Quantas vezes o site apareceu',
    en: 'Times the site showed up',
  }),
  reportColumn('ctr', 'numeric', {
    'pt-BR': 'A taxa de clique, de 0 a 1',
    en: 'The click rate, from 0 to 1',
  }),
  reportColumn('posicao', 'numeric', {
    'pt-BR': 'A posição média na busca',
    en: 'The average position in search',
  }),
]

const REPORTS = {
  desempenho: {
    operation: desempenho.id,
    title: 'Desempenho',
    description: {
      'pt-BR': 'Um site na busca do Google, um dia por linha, nos últimos 480 dias.',
      en: 'A site on Google Search, one day per row, over the last 480 days.',
    },
    key: ['data'],
    columns: [DAY, ...MEASURES],
  },
  consultas: {
    operation: consultas.id,
    title: 'Buscas',
    description: {
      'pt-BR': 'As principais buscas que levaram ao site, por dia, nos últimos 90 dias.',
      en: 'The top searches that led to the site, per day, over the last 90 days.',
    },
    key: ['data', 'consulta'],
    columns: [
      DAY,
      reportColumn('consulta', 'text', {
        'pt-BR': 'O texto que a pessoa digitou',
        en: 'What the person typed',
      }),
      ...MEASURES,
    ],
  },
  paginas: {
    operation: paginas.id,
    title: 'Páginas',
    description: {
      'pt-BR': 'As principais páginas do site na busca, por dia, nos últimos 90 dias.',
      en: "The site's top pages in search, per day, over the last 90 days.",
    },
    key: ['data', 'pagina', 'variante'],
    columns: [
      DAY,
      reportColumn('pagina', 'text', {
        'pt-BR': 'O endereço da página, sem o que vem depois do ?',
        en: 'The page address, without what follows the ?',
      }),
      reportColumn('variante', 'text', {
        'pt-BR':
          'Um código curto tirado do endereço completo. Separa endereços que só mudam depois do ?, que não é copiado.',
        en: 'A short code taken from the whole address. It keeps apart addresses that differ only after the ?, which is not copied.',
      }),
      ...MEASURES,
    ],
  },
} as const satisfies Record<string, Report>

const Places = SiteList.transform(({ siteEntry }) => ({
  places: siteEntry
    // A site whose address a request cannot carry (`@`, `..`) offers no table; the others do.
    .filter(
      ({ permissionLevel, siteUrl }) =>
        permissionLevel !== UNVERIFIED && Site.safeParse(siteUrl).success,
    )
    .map(({ siteUrl }) => siteUrl),
  next: null,
}))

const lugares = defineOperation({
  id: 'lugares',
  class: 'read',
  subject: 'busca',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista os sites verificados da ligação para as tabelas.',
    en: "Lists the link's verified sites for its tables.",
  },
  label: { 'pt-BR': 'Sites das tabelas', en: 'Sites of the tables' },
  input: z.object({ after: z.string().optional() }),
  output: Places,
  answer: (answer) => googleRead(answer, Places),
  probe: (): { after?: string } => ({}),
  request: () => sitesRequest(),
})

const Found = z.object({ siteUrl: Site }).transform(({ siteUrl }) => ({
  tables: reportsOf(REPORTS, {
    // The site's address is longer than a table id takes.
    key: createHash('sha256').update(siteUrl).digest('hex').slice(0, 12),
    name: siteUrl,
    input: { site: siteUrl },
  }),
}))

const relatorios = defineOperation({
  id: 'relatorios',
  class: 'read',
  subject: 'busca',
  idempotent: true,
  summary: {
    'pt-BR': 'Confere um site e lista as tabelas dele.',
    en: 'Checks a site and lists its tables.',
  },
  label: { 'pt-BR': 'Tabelas do site', en: "Site's tables" },
  input: z.object({ place: Site }),
  output: Found,
  answer: (answer) => googleRead(answer, Found),
  probe: () => null,
  request: (input) => siteRequest(input.place),
})

export const tables: ConnectorTables = reportTables({
  subject: 'busca',
  reports: REPORTS,
  places: lugares,
  tables: relatorios,
  columnsRequest: (input) => siteRequest(Site.parse(input.site)),
  // One answer holds every site: the list has one page.
  pages: 1,
})
