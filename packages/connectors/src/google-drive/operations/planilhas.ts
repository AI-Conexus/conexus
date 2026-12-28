import type { Rows } from '@conexus/connector-sdk'
import { defineOperation, get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleRead as read } from '../../google.ts'
import { SPREADSHEET_TYPE, SpreadsheetId } from '../sheet.ts'

/** developers.google.com/workspace/drive/api/reference/rest/v3/files/list: the largest page. */
const PAGE_FILES = 1000

/** A page token ends at some age Google does not state; a copy starts over past this. */
const TOKEN_MS = 3_600_000

export const Files = z.object({
  nextPageToken: z.string().min(1).optional(),
  files: z.array(z.object({ id: SpreadsheetId, name: z.string() })),
})

/**
 * The spreadsheets the grant reaches, which with `drive.file` are the ones picked at the login.
 * `supportsAllDrives` and `includeItemsFromAllDrives`: a picked file of a shared drive stays out
 * of the list without them.
 */
export function filesRequest(pageSize: number, pageToken: string | undefined) {
  return get('/drive/v3/files', {
    q: `mimeType='${SPREADSHEET_TYPE}' and trashed=false`,
    fields: 'nextPageToken,files(id,name)',
    pageSize,
    pageToken,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  })
}

const output = Files.transform(
  ({ files, nextPageToken }): Rows => ({
    linhas: files.map(({ id, name }) => ({ id, nome: name })),
    temMais: nextPageToken !== undefined,
    ...(nextPageToken === undefined ? {} : { seguinte: nextPageToken }),
  }),
)

export const planilhas = defineOperation({
  id: 'planilhas',
  class: 'read',
  subject: 'planilhas',
  idempotent: true,
  summary: {
    'pt-BR':
      'Lista as planilhas escolhidas na ligação, com o id e o nome de cada uma; `cursor` traz a página seguinte, devolvida em `seguinte`.',
    en: 'Lists the spreadsheets picked at the link, with the id and name of each; `cursor` brings the next page, returned in `seguinte`.',
  },
  label: { 'pt-BR': 'Planilhas', en: 'Spreadsheets' },
  input: z.object({
    cursor: z.string().min(1).max(4000).optional(),
    limit: z.int().min(1).max(PAGE_FILES).optional(),
  }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'cursor',
      limit: 'limit',
      max: PAGE_FILES,
      start: {},
      ttlMs: TOKEN_MS,
    },
    changed: null,
  },
  output,
  answer: (answer) => read(answer, output),
  probe: () => ({ limit: 5 }),
  request: (input) => filesRequest(input.limit ?? 100, input.cursor),
})
