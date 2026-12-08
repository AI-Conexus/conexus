// The double's copy pages answering no row while its counts still answer, for the empty page of #1644.
import { z } from 'zod'
import { json } from './fake-data.ts'
import type { openSales } from './fake-sales.ts'

export type PageSwitches = {
  /** The next copy pages answer no row, this many times; each is counted down. */
  emptyPages: number
  /** The copy pages that answer their rows before `emptyPages` starts. */
  pagesBeforeEmpty: number
}

export const WHOLE_PAGES: Readonly<PageSwitches> = { emptyPages: 0, pagesBeforeEmpty: 0 }

type Query = ReturnType<typeof openSales>['query']

/** A copy's page, as the double receives its SQL. */
const PAGED = /FETCH NEXT \d+ ROWS ONLY$/

export function paged(query: Query, switches: PageSwitches): Query {
  return (sql) => {
    const answered = query(sql)
    if (answered === undefined || switches.emptyPages === 0 || !PAGED.test(sql)) return answered
    if (switches.pagesBeforeEmpty > 0) {
      switches.pagesBeforeEmpty -= 1
      return answered
    }
    switches.emptyPages -= 1
    return { ...answered, rows: [] }
  }
}

const EmptyPages = z.object({ vazias: z.int().min(0), depois: z.int().min(0).default(0) })

export async function pagesRoute(request: Request, switches: PageSwitches): Promise<Response> {
  const { vazias, depois } = EmptyPages.parse(await request.json())
  switches.emptyPages = vazias
  switches.pagesBeforeEmpty = depois
  return json({ vazias, depois })
}
