// What a pass does with a page that cannot go on as asked.
import type { TablePageRead, TablePosition, TableReadFailed } from '@conexus/connectors'
import type { Bookmark, Pass } from './messages.ts'

/**
 * A cursor or link read whose next place is the one just asked would ask for that page without end,
 * so it stops the table (Nekt's "Loop detected in pagination"). An empty page with a new one goes on.
 */
export const MARKER_REPEATED: TableReadFailed = {
  kind: 'FAILED',
  code: 'COPY_SOURCE_UNREADABLE',
  system: {
    status: 200,
    code: 'PAGE_MARKER_REPEATED',
    message: 'O sistema devolveu de novo a mesma marca de página.',
  },
  waitMs: null,
  smaller: false,
  rows: null,
  bodyBytes: null,
}

export function repeatsMarker(
  page: Extract<TablePageRead, { kind: 'PAGE' }>,
  asked: TablePosition | null,
): boolean {
  const { next } = page
  if (next?.kind === 'CURSOR') return asked?.kind === 'CURSOR' && next.cursor === asked.cursor
  return next?.kind === 'LINK' && asked?.kind === 'LINK' && next.link === asked.link
}

/** A link read that comes back to a page this pass already read is a cycle: the pass stops, whatever the page between. */
export function revisitsLink(
  page: Extract<TablePageRead, { kind: 'PAGE' }>,
  walked: Set<string>,
): boolean {
  if (page.next?.kind !== 'LINK') return false
  if (walked.has(page.next.link)) return true
  walked.add(page.next.link)
  return false
}

/**
 * HTTP 410 on the first page of a read of what changed: the source no longer keeps changes as old
 * as the saved point, so only the whole table answers.
 */
export function pointExpired(failed: TableReadFailed, pass: Pass): boolean {
  const first = !pass.whole && pass.after === null && pass.filters[pass.at]?.kind === 'SINCE'
  return first && failed.system?.status === 410
}

/** The source sorts as it does not compare: an earlier page or pass may have skipped rows too, so neither the pass nor the point stands, and the next round reads the table whole. */
export function orderLost(failed: TableReadFailed): boolean {
  return failed.system?.code === 'PAGE_OUT_OF_ORDER'
}

/**
 * A cursor or link the source refuses or repeats serves no later round, and neither does an offset past the
 * end of a list that shrank. Without its pass the next one plans again from the saved point, which
 * only a pass that ends moves, so no row is lost.
 */
export function cursorLost(failed: TableReadFailed, after: TablePosition | null): boolean {
  if (after?.kind === 'OFFSET') return failed.system?.code === 'PAGE_MISSING'
  if (after?.kind === 'DETAIL') return failed.system?.code === 'PLACE_UNKNOWN'
  const lost = failed.code === 'COPY_SOURCE_UNREADABLE' || failed.code === 'COPY_SOURCE_REFUSED'
  return (after?.kind === 'CURSOR' || after?.kind === 'LINK') && lost
}

/**
 * The bookmark a lost cursor or order leaves. A lost order keeps nothing. A window starts again
 * from its own start, since the windows before it were read whole; any other pass is dropped.
 */
export function keptAfter(
  before: Bookmark | undefined,
  pass: Pass,
  failed: TableReadFailed,
): Bookmark {
  if (orderLost(failed)) return {}
  if (pass.filters[pass.at]?.kind === 'BETWEEN')
    return { ...before, pass: { ...pass, after: null } }
  const { pass: _, ...kept } = before ?? {}
  return kept
}
