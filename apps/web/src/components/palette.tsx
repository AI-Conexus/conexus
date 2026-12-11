import type { LucideIcon } from 'lucide-react'
import { SearchIcon } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { useId, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Autocomplete,
  AutocompleteCollection,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteItem,
  AutocompleteList,
} from './ui/autocomplete.tsx'
import { Dialog, DialogContent } from './ui/dialog.tsx'

/** One place the palette goes to: its words, and the route's link that follows it. */
type PaletteEntry = {
  id: string
  label: string
  icon?: LucideIcon
  link: ReactElement
  /** More words that find it, as a Settings section's. */
  keywords?: readonly string[]
}

export type PaletteGroup = { id: string; heading: string; entries: readonly PaletteEntry[] }

export type PaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  groups: readonly PaletteGroup[]
}

/** A group as Base UI hands it back: `items` holds only the entries the typed words find. */
type Shown = PaletteGroup & { items: readonly PaletteEntry[] }

/** Lower case without accents, so "configuracoes" finds "Configurações". */
function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** Whether the typed words are in the entry's name or in one of its keywords. */
function matches(entry: PaletteEntry, query: string): boolean {
  const wanted = folded(query.trim())
  return [entry.label, ...(entry.keywords ?? [])].some((words) => folded(words).includes(wanted))
}

/**
 * The search of places (Ctrl K): a field over the groups the layout route gives, filtered as the
 * person types; arrows move, Enter follows the first match or the highlighted one, Esc closes and
 * gives focus back to what opened it. It reads no subject (web W5).
 */
export function Palette({ open, onOpenChange, groups }: PaletteProps): ReactNode {
  const { t } = useTranslation('common')
  const hint = useId()
  const field = useRef<HTMLInputElement>(null)
  // Base UI reads a group's entries from `items`, and draws no group left without one.
  const items = useMemo(
    (): Shown[] => groups.map((group) => ({ ...group, items: group.entries })),
    [groups],
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="palette" title={t('nav.search')} initialFocus={field}>
        <Autocomplete
          open
          inline
          items={items}
          filter={matches}
          autoHighlight="always"
          keepHighlight
          itemToStringValue={(entry: PaletteEntry) => entry.label}
        >
          <AutocompleteInputGroup>
            <SearchIcon aria-hidden="true" />
            <AutocompleteInput
              ref={field}
              aria-describedby={hint}
              placeholder={t('palette.searchOrGoTo')}
            />
          </AutocompleteInputGroup>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-sm">
            <AutocompleteEmpty>{t('palette.nothingFound')}</AutocompleteEmpty>
            <AutocompleteList>
              {(group: Shown) => (
                <AutocompleteGroup key={group.id} items={group.items}>
                  <AutocompleteGroupLabel>{group.heading}</AutocompleteGroupLabel>
                  <AutocompleteCollection>
                    {(entry: PaletteEntry) => (
                      <AutocompleteItem
                        key={entry.id}
                        value={entry}
                        render={entry.link}
                        onClick={() => onOpenChange(false)}
                      >
                        {entry.icon && <entry.icon aria-hidden="true" />}
                        <span className="truncate">{entry.label}</span>
                      </AutocompleteItem>
                    )}
                  </AutocompleteCollection>
                </AutocompleteGroup>
              )}
            </AutocompleteList>
          </div>
          <p id={hint} className="sr-only">
            {t('palette.hint')}
          </p>
        </Autocomplete>
      </DialogContent>
    </Dialog>
  )
}
