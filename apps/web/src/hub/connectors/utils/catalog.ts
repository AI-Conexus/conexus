import type { Connection, ConnectorEntry, LocalizedText } from '@conexus/contracts'
import { textOf } from '../../../platform/i18n.ts'
import type { CopyFacts } from './connection-standing.ts'
import { standingOf } from './connection-standing.ts'

/** A type the catalog filters by, with how many connectors of the current search are of it. */
export type TypeFilter = { id: string; label: string; count: number }

export type CatalogFilter = { query: string; type: string | null; copies: boolean }

function folded(text: string): string {
  return text.normalize('NFD').replaceAll(/[̀-ͯ]/g, '').toLowerCase()
}

/** What the search reads of a connector: its name, its type, what it is and what it brings. */
function saidOf(entry: ConnectorEntry): string {
  const texts: LocalizedText[] = [
    entry.category.label,
    entry.summary,
    ...entry.subjects.flatMap((subject) => [
      subject.label,
      ...subject.operations.map((operation) => operation.label),
    ]),
    ...entry.tables.map((table) => table.label),
  ]
  return folded([entry.name, ...texts.map(textOf)].join(' '))
}

/**
 * The connectors a filter leaves, those that can be linked first, and each type of the catalog
 * with its count: the type is one question and the copy another, so a type's count already takes
 * the search and the copy into account, and nothing else.
 */
export function filterCatalog(entries: readonly ConnectorEntry[], filter: CatalogFilter) {
  const query = folded(filter.query.trim())
  const found = entries.filter(
    (entry) => saidOf(entry).includes(query) && (!filter.copies || entry.lakeUnavailable === null),
  )
  const types = [...new Map(entries.map(({ category }) => [category.id, category.label]))]
    .map(([id, label]) => ({
      id,
      label: textOf(label),
      count: found.filter((entry) => entry.category.id === id).length,
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label))
  const shown = found
    .filter((entry) => filter.type === null || entry.category.id === filter.type)
    .toSorted((a, b) => Number(b.available) - Number(a.available))
  return { found: found.length, types, shown }
}

/** A connector's connections, the one that asks something first: the one its card opens. */
export function connectionsOf(
  entry: ConnectorEntry,
  all: readonly Connection[],
  lastCopies: CopyFacts['lastCopies'],
): Connection[] {
  function asks(one: Connection): boolean {
    return standingOf(one, lastCopies.get(one.id)).kind !== 'FINE'
  }
  return all
    .filter((one) => one.connector === entry.id)
    .toSorted((a, b) => Number(asks(b)) - Number(asks(a)))
}
