import type { LakeLayer, TableReader } from '@conexus/hub-api'
import { createLakeFolder, listTableReaders, moveLakeTable, TreatedTables } from '@conexus/hub-api'
import { HttpResponse, http } from 'msw'
import { COMPANY } from '../../platform/fixtures.ts'

type Answer = () => Response | undefined | Promise<Response | undefined>

/** What the Hub of the folders and the moves holds, which a write changes. */
export type FolderView = {
  list: TreatedTables
  /** The folders a person made in a layer, beside the ones its tables' names carry. */
  made?: Partial<Record<LakeLayer, string[]>>
  readers?: TableReader[]
}

export type MoveAnswers = Partial<Record<'folder' | 'readers' | 'move', Answer>>

type Sent = { method: string; path: string; body: unknown }

const LAYERS = `*/api/companies/${COMPANY.id}/lake-layers/:layer`

export function reader(name: string, id = '33333333-3333-4333-8333-333333333333'): TableReader {
  const [parsed] = listTableReaders.success.body.parse([{ id, name }])
  if (parsed === undefined) throw new Error('a reader')
  return parsed
}

/** Nova pasta and Mover: each write lands in `view`, so the screen reads it back. */
export function moveHandlers(view: FolderView, answers: MoveAnswers, sent: Sent[]) {
  async function record(request: Request) {
    const body: unknown = await request.json()
    sent.push({ method: request.method, path: new URL(request.url).pathname, body })
    return body
  }
  return [
    http.post(`${LAYERS}/folders`, async ({ request, params }) => {
      const { path } = createLakeFolder.input.body.parse(await record(request))
      const refused = await answers.folder?.()
      if (refused !== undefined) return refused
      const layer = createLakeFolder.input.params.shape.layer.parse(params.layer)
      view.made = { ...view.made, [layer]: [...(view.made?.[layer] ?? []), path] }
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(
      `${LAYERS}/tables/:table/readers`,
      async () => (await answers.readers?.()) ?? HttpResponse.json(view.readers ?? []),
    ),
    http.post(`${LAYERS}/tables/:table/move`, async ({ request, params }) => {
      const { folder } = moveLakeTable.input.body.parse(await record(request))
      const refused = await answers.move?.()
      if (refused !== undefined) return refused
      const table = String(params.table)
      const last = table.split('__').at(-1) ?? table
      const name = folder === null ? last : `${folder}__${last}`
      view.list = TreatedTables.parse({
        ...view.list,
        tables: view.list.tables.map((one) => (one.name === table ? { ...one, name } : one)),
      })
      return HttpResponse.json(
        moveLakeTable.success.body.parse({ name, rewritten: view.readers ?? [] }),
      )
    }),
  ]
}
