import type { LakeLayer, TableReader } from '@conexus/contracts'
import {
  createLakeFolder,
  FAILURES,
  getMovedLakeTable,
  getTableMoveReach,
  listTableReaders,
  moveLakeTable,
  PROBLEM_MEDIA_TYPE,
  TreatedTables,
} from '@conexus/contracts'
import { fireEvent, screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { COMPANY, problemOf } from '../../platform/fixtures.ts'

type Answer = () => Response | undefined | Promise<Response | undefined>

/** What the Hub of the folders and the moves holds, which a write changes. */
export type FolderView = {
  list: TreatedTables
  /** The folders a person made in a layer, beside the ones its tables' names carry. */
  made?: Partial<Record<LakeLayer, string[]>>
  readers?: TableReader[]
  /** Whose reading the move changes, as the Hub's `move-reach` answers for any destination. */
  reach?: Partial<Record<'loses' | 'gains', readonly object[]>>
  /** The names a move left behind, `<layer>.<old name>` to the name the table has now. */
  moved?: Record<string, string>
}

export type MoveAnswers = Partial<Record<'folder' | 'readers' | 'reach' | 'move' | 'moved', Answer>>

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
    http.get(`${LAYERS}/tables/:table/moved-to`, async ({ params }) => {
      const answered = await answers.moved?.()
      if (answered !== undefined) return answered
      const now = view.moved?.[`${String(params.layer)}.${String(params.table)}`]
      if (now !== undefined)
        return HttpResponse.json(getMovedLakeTable.success.body.parse({ name: now }))
      return HttpResponse.json(problemOf('NOT_FOUND'), {
        status: FAILURES.NOT_FOUND.status,
        headers: { 'content-type': PROBLEM_MEDIA_TYPE },
      })
    }),
    http.get(
      `${LAYERS}/tables/:table/readers`,
      async () => (await answers.readers?.()) ?? HttpResponse.json(view.readers ?? []),
    ),
    http.get(
      `${LAYERS}/tables/:table/move-reach`,
      async () =>
        (await answers.reach?.()) ??
        HttpResponse.json(
          getTableMoveReach.success.body.parse({ loses: [], gains: [], ...view.reach }),
        ),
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

/** Opens "Mover tabela" from the row of `silver.sankhya__notas`, as a person does. */
export async function openMove() {
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  fireEvent.click(await main.findByRole('button', { name: 'Mais ações de silver.sankhya__notas' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Mover para outra pasta' }))
  return within(await screen.findByRole('dialog', { name: 'Mover tabela' }))
}

type Dialog = Awaited<ReturnType<typeof openMove>>

export function moveButton(dialog: Dialog) {
  return dialog.getByRole<HTMLButtonElement>('button', { name: 'Mover' })
}

export async function choose(dialog: Dialog, name: string) {
  fireEvent.click(await dialog.findByRole('radio', { name }))
}
