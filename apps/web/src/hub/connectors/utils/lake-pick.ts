import type {
  ConnectorEntry,
  LakeCopyState,
  LakeTableMissing,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { textOf } from '../../../platform/i18n.ts'

export type Table = LakeTablesOfConnection['tables'][number]
/** A table the lake already copies: its name in the lake is fixed. */
export type MarkedTable = Table & { copy: Extract<Table['copy'], { kind: 'MARKED' }> }

export function isMarked(table: Table): table is MarkedTable {
  return table.copy.kind === 'MARKED'
}

/** What the person marked in the picker, and the part of each name after the prefix that they typed. */
export type Picks = {
  marked: ReadonlySet<string>
  parts: Readonly<Record<string, string>>
}

/** The connector's prefix of every lake name: its id with `-` as `_` (`mercado-livre` gives `mercado_livre__`). */
export function prefixOf(connector: string): string {
  return `${connector.replaceAll('-', '_')}__`
}

/** The part a name has after the prefix; a name that does not start with it is edited whole. */
function partOf(prefix: string, name: string): string {
  return name.startsWith(prefix) ? name.slice(prefix.length) : name
}

/** The prefix a name shows beside its field: none when the Hub's suggestion does not start with it. */
export function shownPrefix(prefix: string, table: Table): string {
  return table.copy.kind === 'UNMARKED' && !table.copy.suggested.startsWith(prefix) ? '' : prefix
}

/** The lake name of a table as the picks leave it: the fixed one of a copied table, else prefix and part. */
export function nameOf(prefix: string, table: Table, picks: Picks): string {
  if (table.copy.kind === 'MARKED') return table.copy.name
  const shown = shownPrefix(prefix, table)
  return `${shown}${picks.parts[table.source] ?? partOf(shown, table.copy.suggested)}`
}

/** The table a removal list comes with, found by the lake name the Hub gave. */
export function parentOf(tables: readonly Table[], table: Table): Table | undefined {
  if (table.comesWith === null) return undefined
  return tables.find(
    ({ copy }) => (copy.kind === 'MARKED' ? copy.name : copy.suggested) === table.comesWith,
  )
}

/** What Tabelas says of a table the dictionary lacks now, in the shape Dados receives it. */
export function missingOf(
  tables: readonly Table[],
  table: Table,
  weekly: boolean,
): LakeTableMissing | null {
  if (table.dictionary.kind !== 'MISSING') return null
  if (table.comesWith === null) return { kind: 'TABLE' }
  const unnamed = { 'pt-BR': table.comesWith, en: table.comesWith }
  const parent = parentOf(tables, table)?.label ?? unnamed
  return { kind: 'LIST', parent, weekly }
}

/** Marks or unmarks `sources`; a removal list follows its table, and stays marked while it is. */
export function toggled(
  tables: readonly Table[],
  picks: Picks,
  sources: readonly string[],
  on: boolean,
): Picks {
  const marked = new Set(picks.marked)
  function set(source: string, value: boolean) {
    if (value) marked.add(source)
    else marked.delete(source)
  }
  for (const source of sources) set(source, on)
  for (const table of tables) {
    const parent = parentOf(tables, table)
    if (parent === undefined) continue
    if (sources.includes(parent.source)) set(table.source, on)
    else if (marked.has(parent.source)) marked.add(table.source)
  }
  return { ...picks, marked }
}

export function typed(picks: Picks, source: string, part: string): Picks {
  return { ...picks, parts: { ...picks.parts, [source]: part } }
}

/** The tables under their subject, in the kit's order; the subject is named by the connector's own list. */
export function groupsOf(
  tables: readonly Table[],
  subjects: ConnectorEntry['subjects'],
): { id: string; label: string; tables: Table[] }[] {
  const groups = new Map<string, Table[]>()
  for (const table of tables) groups.set(table.group, [...(groups.get(table.group) ?? []), table])
  return [...groups].map(([id, own]) => {
    const subject = subjects.find((one) => one.id === id)
    return { id, label: subject ? textOf(subject.label) : id, tables: own }
  })
}

/** How many marked tables the date limits; with no date, none. */
export function limitedCount(tables: readonly Table[], picks: Picks, since: string): number {
  if (since === '') return 0
  return tables.filter((one) => picks.marked.has(one.source) && one.limited).length
}

/** Today in the person's own zone, as the `YYYY-MM-DD` the date field reads. */
function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** A date after today, which the Hub refuses; the field is empty or a whole day. */
export function isFuture(since: string): boolean {
  return since !== '' && since > todayIso()
}

type Chosen = LakeCopyState['tables']

/** The copy of a connection where nobody chose anything yet. */
export const NOTHING_SAVED: LakeCopyState = {
  ...{ tables: [], interval: null, startDate: null, fullRead: null },
}

export function sourcesOf(tables: Chosen): ReadonlySet<string> {
  return new Set(tables.map((one) => one.source))
}

/** The boxes on: the chosen tables, and those someone else saved since the person began to choose. */
export function markedOf(chosen: Chosen, now: Chosen, seen: Chosen): ReadonlySet<string> {
  const before = sourcesOf(seen)
  const added = now.filter((one) => !before.has(one.source))
  return sourcesOf([...chosen, ...added])
}

/**
 * The part `tables` as the picks leave it: every marked table by source and name, and as they were
 * those `held` marks that this screen does not list, such as one the connector no longer declares.
 */
export function tablesOf(prefix: string, tables: readonly Table[], picks: Picks, held: Chosen) {
  const listed = new Set<string>(tables.map((one) => one.source))
  return [
    ...held.filter((one) => !listed.has(one.source)),
    ...tables
      .filter((one) => picks.marked.has(one.source))
      .map((one) => ({ source: one.source, name: nameOf(prefix, one, picks) })),
  ]
}

/**
 * What a control gives back as its part: picking what the screen already shows where nobody chose
 * (`fallback`) leaves the part unchosen, not changed.
 */
export function chosenOf<T>(picked: T, saved: T | null, fallback: T): T | null {
  return picked === (saved ?? fallback) ? saved : picked
}
