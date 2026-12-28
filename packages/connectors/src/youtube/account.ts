// The tables each account has of its own: the days and the videos of each of its channels.
import { createHash } from 'node:crypto'
import type { ConnectorTables } from '@conexus/connector-sdk'
import { defineOperation } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../google.ts'
import type { Report } from '../google-reports.ts'
import { reportColumn, reportsOf, reportTables } from '../google-reports.ts'
import { Channels, channelsRequest, PAGE_ITEMS, YouTubeId } from './operations/canais.ts'
import { desempenho } from './operations/desempenho.ts'
import { videos } from './operations/videos.ts'

const REPORTS = {
  canal_por_dia: {
    operation: desempenho.id,
    title: 'Desempenho por dia',
    description: {
      'pt-BR': 'Como o canal foi, um dia por linha, nos últimos 480 dias.',
      en: 'How the channel did, one day per row, over the last 480 days.',
    },
    key: ['data'],
    columns: [
      reportColumn('data', 'date', {
        'pt-BR': 'O dia, no horário do Pacífico',
        en: 'The day, in Pacific time',
      }),
      reportColumn('visualizacoes', 'bigint', { 'pt-BR': 'As visualizações', en: 'Views' }),
      reportColumn('minutos_assistidos', 'numeric', {
        'pt-BR': 'Os minutos assistidos',
        en: 'Minutes watched',
      }),
      reportColumn('duracao_media', 'numeric', {
        'pt-BR': 'O tempo médio assistido por visualização, em segundos',
        en: 'The average time watched per view, in seconds',
      }),
      reportColumn('inscritos_ganhos', 'bigint', {
        'pt-BR': 'Os inscritos ganhos',
        en: 'Subscribers gained',
      }),
      reportColumn('inscritos_perdidos', 'bigint', {
        'pt-BR': 'Os inscritos perdidos',
        en: 'Subscribers lost',
      }),
      reportColumn('curtidas', 'bigint', { 'pt-BR': 'As curtidas', en: 'Likes' }),
      reportColumn('comentarios', 'bigint', { 'pt-BR': 'Os comentários', en: 'Comments' }),
      reportColumn('compartilhamentos', 'bigint', {
        'pt-BR': 'Os compartilhamentos',
        en: 'Shares',
      }),
    ],
  },
  videos: {
    operation: videos.id,
    title: 'Vídeos',
    description: {
      'pt-BR': 'Os vídeos que o canal enviou.',
      en: 'The videos the channel uploaded.',
    },
    key: ['id'],
    columns: [
      reportColumn('id', 'text', { 'pt-BR': 'O id do vídeo', en: 'The video id' }),
      reportColumn('publicado_em', 'timestamp', {
        'pt-BR': 'Quando foi publicado, em UTC',
        en: 'When it was published, in UTC',
      }),
      reportColumn('titulo', 'text', { 'pt-BR': 'O título', en: 'The title' }),
    ],
  },
} as const satisfies Record<string, Report>

const Places = Channels.transform(({ items, nextPageToken }) => ({
  places: items.map(({ id }) => id),
  next: nextPageToken ?? null,
}))

const lugares = defineOperation({
  id: 'lugares',
  class: 'read',
  subject: 'canal',
  idempotent: true,
  summary: {
    'pt-BR': 'Lista os canais da ligação para as tabelas.',
    en: "Lists the link's channels for its tables.",
  },
  label: { 'pt-BR': 'Canais das tabelas', en: 'Channels of the tables' },
  input: z.object({ after: z.string().optional() }),
  output: Places,
  answer: (answer) => googleRead(answer, Places),
  probe: (): { after?: string } => ({}),
  request: (input) =>
    channelsRequest({ mine: true, maxResults: PAGE_ITEMS, pageToken: input.after }),
})

const Found = Channels.transform(({ items }) => ({
  tables: items.flatMap(({ id, snippet, contentDetails }) =>
    reportsOf(REPORTS, {
      // A channel id may hold `-`, which a table id does not take.
      key: createHash('sha256').update(id).digest('hex').slice(0, 12),
      name: snippet.title || id,
      input: { canal: id, lista: contentDetails.relatedPlaylists.uploads },
    }),
  ),
}))

const relatorios = defineOperation({
  id: 'relatorios',
  class: 'read',
  subject: 'canal',
  idempotent: true,
  summary: {
    'pt-BR': 'Confere um canal e lista as tabelas dele.',
    en: 'Checks a channel and lists its tables.',
  },
  label: { 'pt-BR': 'Tabelas do canal', en: "Channel's tables" },
  input: z.object({ place: YouTubeId }),
  output: Found,
  answer: (answer) => googleRead(answer, Found),
  probe: () => null,
  request: (input) => channelsRequest({ id: input.place }),
})

export const tables: ConnectorTables = reportTables({
  subject: 'canal',
  reports: REPORTS,
  places: lugares,
  tables: relatorios,
  columnsRequest: (input) => channelsRequest({ id: YouTubeId.parse(input.canal) }),
  // 50 channels a page: 1,000 channels.
  pages: 20,
})
