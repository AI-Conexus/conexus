import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../../google.ts'
import { canais, LIST, PAGE_ITEMS, YouTubeId } from './canais.ts'

const Items = z.object({
  items: z
    .array(
      z.object({
        snippet: z.object({ title: z.string() }),
        // A video taken down or made private has no publishing instant.
        contentDetails: z.object({
          videoId: z.string(),
          videoPublishedAt: z.string().optional(),
        }),
      }),
    )
    .default([]),
  nextPageToken: z.string().min(1).optional(),
})

const output = Items.transform(
  ({ items, nextPageToken }): Rows => ({
    linhas: items.map(({ snippet, contentDetails }) => ({
      id: contentDetails.videoId,
      publicado_em: contentDetails.videoPublishedAt ?? null,
      titulo: snippet.title,
    })),
    temMais: nextPageToken !== undefined,
    ...(nextPageToken === undefined ? {} : { seguinte: nextPageToken }),
  }),
)

const Listed = z.object({ linhas: z.array(z.object({ lista: YouTubeId })) })

export const videos = defineOperation({
  id: 'videos',
  class: 'read',
  subject: 'canal',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os vídeos enviados por um canal, com o id, a data de publicação e o título. `cursor` traz a página seguinte, devolvida em `seguinte`.',
    en: "Lists a channel's uploaded videos, with the id, publishing date and title. `cursor` brings the next page, returned in `seguinte`.",
  },
  label: { 'pt-BR': 'Vídeos', en: 'Videos' },
  input: z.object({
    lista: YouTubeId,
    cursor: z.string().min(1).max(4000).optional(),
    limit: z.int().min(1).max(PAGE_ITEMS).optional(),
  }),
  list: LIST,
  output,
  answer: (answer) => googleRead(answer, output),
  from: [canais.id],
  probe: (earlier): { lista: string; limit: number } | null => {
    const [first] = Listed.safeParse(earlier.get(canais.id)).data?.linhas ?? []
    return first === undefined ? null : { lista: first.lista, limit: 5 }
  },
  request: (input) => ({
    ...get('/youtube/v3/playlistItems', {
      part: 'snippet,contentDetails',
      playlistId: input.lista,
      maxResults: input.limit ?? 5,
      pageToken: input.cursor,
    }),
    to: 'dados',
  }),
})
