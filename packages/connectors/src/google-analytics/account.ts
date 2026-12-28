// The tables each account has of its own: three reports of each property.
import type { ConnectorTables } from '@conexus/connector-sdk'
import { defineOperation } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../google.ts'
import type { Report } from '../google-reports.ts'
import { reportColumn, reportsOf, reportTables } from '../google-reports.ts'
import {
  AccountSummaries,
  accountsRequest,
  PAGE_ACCOUNTS,
  PropertyId,
  PropertyName,
  propertyRequest,
} from './operations/propriedades.ts'
import { canais, paginas, visaoGeral } from './operations/relatorios.ts'

const DAY = reportColumn('data', 'date', {
  'pt-BR': 'O dia, no fuso da propriedade',
  en: "The day, in the property's time zone",
})

const SESSIONS = reportColumn('sessoes', 'bigint', { 'pt-BR': 'As sessões', en: 'Sessions' })

const USERS = reportColumn('usuarios', 'bigint', { 'pt-BR': 'Os usuários', en: 'Users' })

const KEY_EVENTS = reportColumn('eventos_principais', 'numeric', {
  'pt-BR': 'Os eventos principais',
  en: 'Key events',
})

const VIEWS = reportColumn('visualizacoes', 'bigint', {
  'pt-BR': 'As visualizações de página ou tela',
  en: 'Page or screen views',
})

const REPORTS = {
  visao_geral: {
    operation: visaoGeral.id,
    title: 'Visão geral',
    description: {
      'pt-BR': 'As visitas de uma propriedade, um dia por linha, nos últimos 480 dias.',
      en: "A property's visits, one day per row, over the last 480 days.",
    },
    key: ['data'],
    columns: [
      DAY,
      SESSIONS,
      USERS,
      reportColumn('usuarios_novos', 'bigint', { 'pt-BR': 'Os usuários novos', en: 'New users' }),
      reportColumn('sessoes_engajadas', 'bigint', {
        'pt-BR': 'As sessões engajadas',
        en: 'Engaged sessions',
      }),
      VIEWS,
      KEY_EVENTS,
    ],
  },
  canais: {
    operation: canais.id,
    title: 'Canais',
    description: {
      'pt-BR': 'De onde vêm as visitas, por canal e dia, nos últimos 480 dias.',
      en: 'Where visits come from, per channel and day, over the last 480 days.',
    },
    key: ['data', 'canal'],
    columns: [
      DAY,
      reportColumn('canal', 'text', {
        'pt-BR': 'O canal de origem da sessão',
        en: 'The channel the session came from',
      }),
      SESSIONS,
      USERS,
      KEY_EVENTS,
    ],
  },
  paginas: {
    operation: paginas.id,
    title: 'Páginas',
    description: {
      'pt-BR': 'As páginas vistas, por dia, nos últimos 90 dias.',
      en: 'The pages seen, per day, over the last 90 days.',
    },
    key: ['data', 'pagina'],
    columns: [
      DAY,
      reportColumn('pagina', 'text', {
        'pt-BR': 'O caminho da página, sem o domínio e sem o que vem depois do ?',
        en: "The page's path, without the domain or what follows the ?",
      }),
      VIEWS,
      USERS,
    ],
  },
} as const satisfies Record<string, Report>

const Places = AccountSummaries.transform(({ accountSummaries, nextPageToken }) => ({
  places: accountSummaries.flatMap(({ propertySummaries }) =>
    propertySummaries.map(({ property }) => property),
  ),
  next: nextPageToken ?? null,
}))

const lugares = defineOperation({
  id: 'lugares',
  class: 'read',
  subject: 'visitas',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista as propriedades da ligação para as tabelas.',
    en: "Lists the link's properties for its tables.",
  },
  label: { 'pt-BR': 'Propriedades das tabelas', en: 'Properties of the tables' },
  input: z.object({ after: z.string().optional() }),
  output: Places,
  answer: (answer) => googleRead(answer, Places),
  probe: (): { after?: string } => ({}),
  request: (input) => accountsRequest(PAGE_ACCOUNTS, input.after),
})

const Found = z
  .object({ name: PropertyName, displayName: z.string().default('') })
  .transform(({ name, displayName }) => ({
    tables: reportsOf(REPORTS, {
      key: name,
      name: displayName || name,
      input: { propriedade: name },
    }),
  }))

const relatorios = defineOperation({
  id: 'relatorios',
  class: 'read',
  subject: 'visitas',
  idempotent: true,
  summary: {
    'pt-BR': 'Confere uma propriedade e lista as tabelas dela.',
    en: 'Checks a property and lists its tables.',
  },
  label: { 'pt-BR': 'Tabelas da propriedade', en: "Property's tables" },
  input: z.object({ place: PropertyId }),
  output: Found,
  answer: (answer) => googleRead(answer, Found),
  probe: () => null,
  request: (input) => propertyRequest(input.place),
})

export const tables: ConnectorTables = reportTables({
  subject: 'visitas',
  reports: REPORTS,
  places: lugares,
  tables: relatorios,
  columnsRequest: (input) => propertyRequest(PropertyId.parse(input.propriedade)),
  // 200 accounts a page: 4,000 accounts.
  pages: 20,
})
