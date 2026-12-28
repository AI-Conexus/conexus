import type { ListRead, ProviderRequest, Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead } from '../../google.ts'

/** developers.google.com/youtube/v3/docs/channels/list and playlistItems/list: the largest page. */
export const PAGE_ITEMS = 50

/** Both lists of the Data API page alike. A token ends at some age Google does not state; a copy starts over past an hour. */
export const LIST: ListRead = {
  paging: {
    kind: 'CURSOR',
    cursor: 'cursor',
    limit: 'limit',
    max: PAGE_ITEMS,
    start: {},
    ttlMs: 3_600_000,
  },
  changed: null,
}

/** A channel's or a playlist's id, as YouTube writes it. */
export const YouTubeId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)

/** A channel with its uploads list, which is where its videos are read. */
export const Channels = z.object({
  items: z
    .array(
      z.object({
        id: YouTubeId,
        snippet: z.object({ title: z.string().default('') }),
        contentDetails: z.object({ relatedPlaylists: z.object({ uploads: YouTubeId }) }),
      }),
    )
    .default([]),
  nextPageToken: z.string().min(1).optional(),
})

export function channelsRequest(
  asked: Readonly<
    { mine: true; maxResults: number; pageToken: string | undefined } | { id: string }
  >,
): ProviderRequest {
  return {
    ...get('/youtube/v3/channels', { part: 'snippet,contentDetails', ...asked }),
    to: 'dados',
  }
}

const output = Channels.transform(
  ({ items, nextPageToken }): Rows => ({
    linhas: items.map(({ id, snippet, contentDetails }) => ({
      canal: id,
      nome: snippet.title,
      lista: contentDetails.relatedPlaylists.uploads,
    })),
    temMais: nextPageToken !== undefined,
    ...(nextPageToken === undefined ? {} : { seguinte: nextPageToken }),
  }),
)

export const canais = defineOperation({
  id: 'canais',
  class: 'read',
  subject: 'canal',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista os canais da conta no YouTube; `canal` é o que o desempenho pede e `lista` é o que os vídeos pedem. `cursor` traz a página seguinte, devolvida em `seguinte`.',
    en: "Lists the account's YouTube channels; `canal` is what the performance read asks for and `lista` what the videos read asks for. `cursor` brings the next page, returned in `seguinte`.",
  },
  label: { 'pt-BR': 'Canais', en: 'Channels' },
  input: z.object({
    cursor: z.string().min(1).max(4000).optional(),
    limit: z.int().min(1).max(PAGE_ITEMS).optional(),
  }),
  list: LIST,
  output,
  answer: (answer) => googleRead(answer, output),
  probe: () => ({ limit: 5 }),
  request: (input) =>
    channelsRequest({ mine: true, maxResults: input.limit ?? 5, pageToken: input.cursor }),
})
