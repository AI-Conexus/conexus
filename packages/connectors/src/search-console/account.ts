// The tables each account has of its own: three reports of each verified site. A place is a site;
// the report is named in the table's id, which is all a marked table is declared again from.
import { createHash } from 'node:crypto'
import type {
  AccountTable,
  ConnectorTables,
  DeclaredColumn,
  LocalizedText,
  TableColumnType,
  TableDeclaration,
} from '@conexus/connector-sdk'
import { defineOperation, defineTables, SourceTable } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../google.ts'
import { consultas, desempenho, paginas } from './operations/relatorios.ts'
import { Site, SiteList, siteRequest, sitesRequest, UNVERIFIED } from './operations/sites.ts'

function column(name: string, type: TableColumnType, description: LocalizedText): DeclaredColumn {
  return { name, type, path: name, description }
}

const DAY = column('data', 'date', {
  'pt-BR': 'O dia, no horário do Pacífico',
  en: 'The day, in Pacific time',
})

const MEASURES = [
  column('cliques', 'bigint', { 'pt-BR': 'Os cliques no site', en: 'Clicks to the site' }),
  column('impressoes', 'bigint', {
    'pt-BR': 'Quantas vezes o site apareceu',
    en: 'Times the site showed up',
  }),
  column('ctr', 'numeric', {
    'pt-BR': 'A taxa de clique, de 0 a 1',
    en: 'The click rate, from 0 to 1',
  }),
  column('posicao', 'numeric', {
    'pt-BR': 'A posição média na busca',
    en: 'The average position in search',
  }),
]

type Report = Readonly<{
  operation: typeof desempenho
  title: string
  description: LocalizedText
  key: readonly string[]
  columns: readonly DeclaredColumn[]
}>

const REPORTS = {
  desempenho: {
    operation: desempenho,
    title: 'Desempenho',
    description: {
      'pt-BR': 'Um site na busca do Google, um dia por linha, nos últimos 480 dias.',
      en: 'A site on Google Search, one day per row, over the last 480 days.',
    },
    key: ['data'],
    columns: [DAY, ...MEASURES],
  },
  consultas: {
    operation: consultas,
    title: 'Buscas',
    description: {
      'pt-BR': 'As principais buscas que levaram ao site, por dia, nos últimos 90 dias.',
      en: 'The top searches that led to the site, per day, over the last 90 days.',
    },
    key: ['data', 'consulta'],
    columns: [
      DAY,
      column('consulta', 'text', {
        'pt-BR': 'O texto que a pessoa digitou',
        en: 'What the person typed',
      }),
      ...MEASURES,
    ],
  },
  paginas: {
    operation: paginas,
    title: 'Páginas',
    description: {
      'pt-BR': 'As principais páginas do site na busca, por dia, nos últimos 90 dias.',
      en: "The site's top pages in search, per day, over the last 90 days.",
    },
    key: ['data', 'pagina', 'variante'],
    columns: [
      DAY,
      column('pagina', 'text', {
        'pt-BR': 'O endereço da página, sem o que vem depois do ?',
        en: 'The page address, without what follows the ?',
      }),
      column('variante', 'text', {
        'pt-BR':
          'Um código curto tirado do endereço completo. Separa endereços que só mudam depois do ?, que não é copiado.',
        en: 'A short code taken from the whole address. It keeps apart addresses that differ only after the ?, which is not copied.',
      }),
      ...MEASURES,
    ],
  },
} as const satisfies Record<string, Report>

const ReportName = z.enum(['desempenho', 'consultas', 'paginas'])

const Places = SiteList.transform(({ siteEntry }) => ({
  places: siteEntry
    .filter(({ permissionLevel }) => permissionLevel !== UNVERIFIED)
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

/** The id of a site's report: the site's address is longer than a table id takes. */
function idOf(report: string, site: string): string {
  return `${report}_${createHash('sha256').update(site).digest('hex').slice(0, 12)}`
}

const Found = z.object({ siteUrl: Site }).transform(({ siteUrl }) => ({
  tables: Object.entries(REPORTS).map(([report, { title }]) => ({
    id: SourceTable.parse(idOf(report, siteUrl)),
    name: `${siteUrl}: ${title}`,
    path: [siteUrl, title] as const,
    input: { site: siteUrl },
  })),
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

const NoColumns = z.unknown().transform(() => ({ columns: [] }))

// The kit requires this read of an account's tables and calls it only for discovered columns: these
// are declared, so it is never sent.
const colunas = defineOperation({
  id: 'colunas',
  class: 'read',
  subject: 'busca',
  idempotent: true,
  summary: {
    'pt-BR': 'Não é usada: as colunas destas tabelas são fixas.',
    en: "Not used: these tables' columns are fixed.",
  },
  label: { 'pt-BR': 'Colunas', en: 'Columns' },
  input: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  output: NoColumns,
  answer: (answer) => googleRead(answer, NoColumns),
  probe: () => null,
  request: (input) => siteRequest(Site.parse(input.site)),
})

function declare({
  id,
  name,
  input,
}: Pick<AccountTable, 'id' | 'name' | 'input'>): TableDeclaration {
  const report: Report = REPORTS[ReportName.parse(id.slice(0, id.lastIndexOf('_')))]
  const [table] = defineTables({
    declared: [
      {
        name: id,
        label: { 'pt-BR': name, en: name },
        description: report.description,
        group: 'busca',
        source: { kind: 'OPERATION', operation: report.operation.id, input, id },
        key: report.key,
        mode: { kind: 'FULL' },
        deletes: { kind: 'WHOLE_READ' },
        history: false,
        columns: { kind: 'DECLARED', columns: report.columns },
      },
    ],
  }).declared
  if (table === undefined) throw new Error(`${id} declares no table`)
  return table
}

export const tables: ConnectorTables = defineTables({
  declared: [],
  // One answer holds every site: the list has one page.
  account: { places: lugares, tables: relatorios, columns: colunas, pages: 1, declare },
})
