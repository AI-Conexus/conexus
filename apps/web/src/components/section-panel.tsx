import type { CompanyNickname } from '@conexus/contracts'
import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import type { LucideIcon } from 'lucide-react'
import { SearchIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Place, PlaceGroup, SectionPanelSpec } from '../config/places.ts'
import { NEW_CONVERSATION, PLACE_GROUPS } from '../config/places.ts'
import { Badge } from './ui/badge.tsx'
import { touchArea } from './ui/button.tsx'
import { CURRENT } from './ui/rail-tile.tsx'
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from './ui/sidebar.tsx'

/**
 * A number a place's line shows, with the words that say it; `text` draws words beside the dot in
 * place of the number, as "1 falhou".
 */
type PanelCount = {
  readonly value: number
  readonly label: string
  readonly text?: string
  readonly tone?: 'warning' | 'danger'
}

type Counts = Partial<Record<NonNullable<Place['count']>, PanelCount>>
type Bodies = Partial<Record<NonNullable<Place['panel']>, ReactNode>>

function Face(props: { icon: LucideIcon; label: string; count?: PanelCount | undefined }) {
  const { icon: Icon, label, count } = props
  return (
    <>
      <Icon aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count.value > 0 && (
        <Badge tone={count.tone ?? 'warning'} aria-label={count.label}>
          {count.text ?? count.value}
        </Badge>
      )}
    </>
  )
}

/**
 * A place still to be built (web W36): in its position, muted and inert, as Supabase Studio's
 * disabled menu item; no address, so out of the Tab order, and no "em breve".
 */
function PlannedLine(props: { icon: LucideIcon; label: string; card: string }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        // An anchor with no address, kept out of the Tab order: named and announced as off (web W36).
        // biome-ignore lint/a11y/useValidAnchor: a planned place has no address yet, by design
        render={<a role="link" aria-disabled="true" tabIndex={-1} data-planned={props.card} />}
      >
        <Face icon={props.icon} label={props.label} />
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function PlaceLine(props: {
  place: Place
  company: CompanyNickname
  current: boolean
  count: PanelCount | undefined
}) {
  const { t } = useTranslation('common')
  const { place, company, current, count } = props
  if (!('to' in place)) {
    return <PlannedLine icon={place.icon} label={t(place.label)} card={place.status.card} />
  }
  const link: Pick<LinkProps, 'to' | 'params'> = { to: place.to, params: { company } }
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link
            {...link}
            activeOptions={{ exact: place.to === '/$company/data' }}
            inactiveProps={current ? CURRENT : {}}
          />
        }
      >
        <Face icon={place.icon} label={t(place.label)} count={count} />
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** The head's search: the palette of Ctrl K and of "Buscar", drawn as a field (web W36, "4: A"). */
function PanelSearch({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation('common')
  const { setOpenMobile } = useSidebar()
  return (
    <button
      type="button"
      data-slot="panel-search"
      aria-keyshortcuts="Control+K Meta+K"
      onClick={() => {
        setOpenMobile(false)
        onSearch()
      }}
      className={`${touchArea} flex h-control w-full items-center gap-sm rounded-control bg-raised px-sm text-left text-label text-text-2 shadow-1 hover:text-text [&_svg]:size-4 [&_svg]:shrink-0`}
    >
      <SearchIcon aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t('palette.searchOrGoTo')}</span>
      <kbd className="rounded-control px-xs font-mono text-eyebrow text-text-2">
        {t('nav.searchShortcut')}
      </kbd>
    </button>
  )
}

/**
 * A section's panel drawn from its declaration in `config/places.ts` (web W36): the head, the
 * places of no group, then each group under its label, lit while one of its places is open. The
 * route lends what only it may read: the numbers, the search, and the body of a place that draws
 * its own (the Catálogo's tree) while it is open (web W5).
 */
export function SectionPanel(props: {
  label: string
  spec: SectionPanelSpec
  places: readonly Place[]
  /** The open place, as `placeOf` says it. */
  current: string | undefined
  company: CompanyNickname
  counts: Counts
  bodies: Bodies
  onSearch: () => void
}) {
  const { t } = useTranslation('common')
  const { spec, places, current, company, counts } = props
  const open = places.find((place) => place.id === current)
  const own = open?.panel === undefined ? undefined : props.bodies[open.panel]
  if (own !== undefined) return own
  function line(place: Place) {
    return (
      <PlaceLine
        key={place.id}
        place={place}
        company={company}
        current={place.id === current}
        count={place.count === undefined ? undefined : counts[place.count]}
      />
    )
  }
  function inGroup(group: PlaceGroup) {
    return places.filter((place) => place.group === group)
  }
  return (
    <nav aria-label={props.label} className="flex flex-col">
      <div className="flex flex-col gap-sm p-sm pt-0">
        {spec.head.newConversation && (
          <SidebarMenu>
            <PlannedLine
              icon={NEW_CONVERSATION.icon}
              label={t(NEW_CONVERSATION.label)}
              card={NEW_CONVERSATION.status.card}
            />
          </SidebarMenu>
        )}
        {spec.head.search && <PanelSearch onSearch={props.onSearch} />}
        <SidebarMenu>{places.filter((place) => place.group === undefined).map(line)}</SidebarMenu>
      </div>
      {PLACE_GROUPS.filter((group) => inGroup(group.id).length > 0).map((group) => {
        const lit = inGroup(group.id).some((place) => place.id === current)
        return (
          <SidebarGroup key={group.id} role="group" aria-labelledby={`panel-${group.id}-group`}>
            <SidebarGroupLabel id={`panel-${group.id}-group`} data-current={lit || undefined}>
              {t(group.label)}
            </SidebarGroupLabel>
            <SidebarMenu>{inGroup(group.id).map(line)}</SidebarMenu>
          </SidebarGroup>
        )
      })}
    </nav>
  )
}
