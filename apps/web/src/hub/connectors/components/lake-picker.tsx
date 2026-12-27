import type { ConnectorEntry } from '@conexus/contracts'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchField } from '../../../components/search-field.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '../../../components/ui/input-group.tsx'
import { textOf } from '../../../platform/i18n.ts'
import type { Picks, Table } from '../utils/lake-pick.ts'
import {
  groupsOf,
  nameOf,
  parentOf,
  prefixOf,
  shownPrefix,
  toggled,
  typed,
} from '../utils/lake-pick.ts'
import { modeText } from '../utils/lake-run-sentences.ts'
import { columnsText } from '../utils/lake-sentences.ts'
import { MissingBadge } from './run-badge.tsx'

function NameField(props: {
  table: Table
  prefix: string
  picks: Picks
  refusal: string | null
  onPicks: (picks: Picks) => void
}) {
  const { t } = useTranslation('connectors')
  const { table, picks } = props
  const id = useId()
  const shown = shownPrefix(props.prefix, table)
  const edited = picks.parts[table.source] !== undefined
  const refused = edited ? props.refusal : null
  return (
    <div className="flex min-w-0 flex-col gap-xs sm:max-w-column">
      <label htmlFor={id} className="text-eyebrow text-text-2">
        {t('pick.lakeName')}
      </label>
      <InputGroup aria-invalid={refused !== null}>
        {shown !== '' && (
          <InputGroupAddon className="font-mono text-base md:text-fact">{shown}</InputGroupAddon>
        )}
        <InputGroupInput
          id={id}
          className="font-mono text-base md:text-fact"
          autoComplete="off"
          aria-label={`${t('pick.lakeName')}: ${textOf(table.label)}`}
          aria-invalid={refused !== null}
          value={nameOf(props.prefix, table, picks).slice(shown.length)}
          onChange={(event) => props.onPicks(typed(picks, table.source, event.target.value))}
        />
      </InputGroup>
      <FieldError>{refused ?? ''}</FieldError>
    </div>
  )
}

function Row(props: {
  table: Table
  all: readonly Table[]
  system: string
  prefix: string
  picks: Picks
  refusal: string | null
  onPicks: (picks: Picks) => void
}) {
  const { t } = useTranslation('connectors')
  const { table, picks } = props
  const id = useId()
  const parent = parentOf(props.all, table)
  const withIt = parent !== undefined && picks.marked.has(parent.source) ? parent : undefined
  const on = withIt !== undefined || picks.marked.has(table.source)
  return (
    <li className="flex gap-md border-b border-line py-md last:border-b-0">
      <Checkbox
        id={id}
        aria-label={textOf(table.label)}
        checked={on}
        disabled={withIt !== undefined}
        onCheckedChange={(next) => props.onPicks(toggled(props.all, picks, [table.source], next))}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
          <label htmlFor={id} className="font-medium">
            {textOf(table.label)}
          </label>
          <span className="font-mono text-fact text-text-2">{factsOf(table)}</span>
          {table.dictionary.kind === 'MISSING' && <MissingBadge />}
        </div>
        {table.description !== null && (
          <p className="max-w-message text-text-2">{textOf(table.description)}</p>
        )}
        <AccountColumns dictionary={table.dictionary} names />
        <p className="text-text-2">{modeText(table.mode)}</p>
        {table.keyless === true && <p className="max-w-message text-text-2">{t('pick.keyless')}</p>}
        {withIt !== undefined && (
          <p className="max-w-message text-text-2">
            {t('lake.comesWith', {
              label: textOf(withIt.label),
              system: props.system,
            })}
          </p>
        )}
        {on && <NameField {...props} />}
      </div>
    </li>
  )
}

/**
 * What a table of an account says of its columns before it is marked: their names, and how many
 * titled ones after an empty title stay out.
 */
export function AccountColumns(props: { dictionary: Table['dictionary']; names?: boolean }) {
  const { t } = useTranslation('connectors')
  if (props.dictionary.kind !== 'FOUND') return null
  const { names, skipped } = props.dictionary
  return (
    <>
      {props.names === true && names !== undefined && (
        <p className="max-w-message break-words text-text-2">
          {t('pick.columnNames', { names: names.join(', ') })}
        </p>
      )}
      {skipped !== undefined && (
        <p className="max-w-message">{t('pick.skipped', { count: skipped })}</p>
      )}
    </>
  )
}

/** A table's source id and column count; a table of an account has a computed id, never shown. */
export function factsOf({ account, source, dictionary }: Table): string {
  const columns =
    dictionary.kind === 'FOUND' && dictionary.columns > 0 ? columnsText(dictionary.columns) : null
  return [account === true ? null : source, columns].filter((fact) => fact !== null).join(' · ')
}

/** A subject of the tables: its name over its rows, and, given `marks`, a box that marks them all and how many are marked. */
export function Group(props: {
  label: string
  marks?: {
    tables: Table[]
    all: readonly Table[]
    picks: Picks
    onPicks: (picks: Picks) => void
  }
  children: React.ReactNode
}) {
  const { t } = useTranslation('connectors')
  const { marks } = props
  const on = marks?.tables.filter((one) => marks.picks.marked.has(one.source)).length ?? 0
  const total = marks?.tables.length ?? 0
  return (
    <section aria-label={props.label} className="flex flex-col">
      <div className="flex h-row items-center gap-md border-b border-line">
        {marks && (
          <Checkbox
            aria-label={t('pick.group', { group: props.label })}
            checked={on === total}
            indeterminate={on > 0 && on < total}
            onCheckedChange={(next) =>
              marks.onPicks(
                toggled(
                  marks.all,
                  marks.picks,
                  marks.tables.map((one) => one.source),
                  next,
                ),
              )
            }
          />
        )}
        <h3 className="font-display text-label">{props.label}</h3>
        {marks && (
          <span className="text-eyebrow tabular-nums text-text-2">
            {t('pick.ofTotal', { on, total })}
          </span>
        )}
      </div>
      <ul className="flex flex-col">{props.children}</ul>
    </section>
  )
}

/**
 * The tables a connector offers to copy, by subject with the description in view and a box for each
 * and for the subject; a marked one shows the name it will have, which the person edits after the
 * prefix. The window and the section of the connection both choose through it.
 */
export function LakePicker(props: {
  entry: ConnectorEntry
  tables: readonly Table[]
  /** Every table of the connection, `tables` among them: a list finds its table here. */
  all: readonly Table[]
  picks: Picks
  refusal: string | null
  search: boolean
  /** A database's tables the copy cannot take. */
  uncopyable?: readonly string[] | undefined
  onPicks: (picks: Picks) => void
}) {
  const { t } = useTranslation('connectors')
  const [query, setQuery] = useState('')
  const prefix = prefixOf(props.entry.id)
  const text = query.trim().toLowerCase()
  const found = props.tables.filter((one) =>
    `${textOf(one.label)} ${one.source}`.toLowerCase().includes(text),
  )
  return (
    <div className="flex min-w-0 flex-col gap-md">
      {props.tables.length > 0 &&
        props.tables.every((one) => one.dictionary.kind === 'UNANSWERED') && (
          <p role="status" className="text-text-2">
            {t('pick.dictionaryOut')}
          </p>
        )}
      {props.search && <SearchField label={t('pick.search')} value={query} onChange={setQuery} />}
      {found.length === 0 && <p className="text-text-2">{t('pick.noneFound')}</p>}
      {groupsOf(found, props.entry.subjects).map((group) => (
        <Group
          key={group.id}
          label={group.label}
          marks={{
            tables: group.tables,
            all: props.all,
            picks: props.picks,
            onPicks: props.onPicks,
          }}
        >
          {group.tables.map((table) => (
            <Row
              key={table.source}
              table={table}
              all={props.all}
              system={props.entry.name}
              prefix={prefix}
              picks={props.picks}
              refusal={props.refusal}
              onPicks={props.onPicks}
            />
          ))}
        </Group>
      ))}
      {props.uncopyable !== undefined && props.uncopyable.length > 0 && (
        <Group label={t('pick.uncopyable')}>
          {props.uncopyable.map((name) => (
            <li key={name} className="flex flex-col gap-xs py-md">
              <span className="break-all">{name}</span>
              <span className="max-w-message text-text-2">{t('pick.uncopyableHelp')}</span>
            </li>
          ))}
        </Group>
      )}
    </div>
  )
}
