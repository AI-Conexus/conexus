import type { CompanyMay } from '@conexus/hub-api'
import { CompanyNickname, isReservedNickname } from '@conexus/hub-api'
import type { LinkProps } from '@tanstack/react-router'
import type { ParseKeys } from 'i18next'
import type { LucideIcon } from 'lucide-react'
import {
  ActivityIcon,
  BookOpenIcon,
  BotIcon,
  CableIcon,
  DatabaseIcon,
  HistoryIcon,
  HouseIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LibraryBigIcon,
  MessagesSquareIcon,
  PlugIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SquareFunctionIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  UsersIcon,
  WorkflowIcon,
} from 'lucide-react'

// The Hub's places in one list (web W36), as Bulletproof React's `config/` and Mastra's nav items:
// the rail, the drawer and the palette read them through `placesFor`, the one permission filter
// (web W34), and each section's panel through `panelPlacesFor`, as Supabase Studio's product menu
// is one declaration drawn by one piece. Configurações' sections stay in their routes (web W32).
// Types come from the router's `LinkProps`, never from `routeTree.gen.ts`, which imports the routes
// that import this file.

export type SectionId = 'home' | 'chats' | 'data' | 'agents' | 'apps' | 'settings'

/** A panel's groups, in the panel's order. */
export const PLACE_GROUPS = [
  { id: 'bring', label: 'nav.bringGroup' },
  { id: 'explore', label: 'nav.exploreGroup' },
  { id: 'transform', label: 'nav.transformGroup' },
  { id: 'govern', label: 'nav.governGroup' },
] as const satisfies readonly { id: string; label: ParseKeys<'common'> }[]

export type PlaceGroup = (typeof PLACE_GROUPS)[number]['id']

/** A place still to be built, held by its card: drawn in its position, muted and inert (web W36). */
export type Planned = { readonly kind: 'planned'; readonly card: `#${number}` }

type PlaceBase = {
  readonly id: string
  readonly section: SectionId
  readonly label: ParseKeys<'common'>
  /** Its own: no two places of a section share one. */
  readonly icon: LucideIcon
  readonly group?: PlaceGroup
  readonly needs?: keyof CompanyMay
  /** The data layers whose pages are this place's, by the address's second word. */
  readonly holds?: readonly string[]
  /** The number its panel line shows, which the route reads. */
  readonly count?: 'treatmentsWaiting' | 'runsFailed' | 'sourcesDown'
  /** What the panel draws while this place is open, instead of the places. */
  readonly panel?: 'catalogTree' | 'queriesPanel'
}

/**
 * A place: `live` is reached at its address; `link` is a shortcut to a page of another section,
 * which stays that section's; `planned` has no address yet. Only a live place is the place of an
 * address (`placeOf`) or an entry of the palette.
 */
export type Place =
  | (PlaceBase & { readonly status: { readonly kind: 'live' }; readonly to: LinkProps['to'] })
  | (PlaceBase & { readonly status: { readonly kind: 'link' }; readonly to: LinkProps['to'] })
  | (PlaceBase & { readonly status: Planned })

export type LivePlace = Extract<Place, { status: { kind: 'live' } }>

/** What a section's panel draws above its places. */
export type SectionPanelSpec = {
  readonly head: { readonly newConversation: boolean; readonly search: boolean }
}

/** The panels drawn from this declaration; the others are their routes' own (web W31, W32). */
export const PANELS: Readonly<Partial<Record<SectionId, SectionPanelSpec>>> = {
  data: { head: { newConversation: true, search: true } },
}

/** The head's "Nova conversa", which waits for Conversas (#1679). */
export const NEW_CONVERSATION = {
  label: 'nav.newConversation',
  icon: SquarePenIcon,
  status: { kind: 'planned', card: '#1679' },
} as const satisfies { label: ParseKeys<'common'>; icon: LucideIcon; status: Planned }

const LIVE = { kind: 'live' } as const
const LINK = { kind: 'link' } as const

/** A section is reached through its places, or is planned: drawn in the rail, muted and inert (web W36). */
type SectionStatus = { readonly kind: 'live' } | (Planned & { readonly needs?: keyof CompanyMay })

export type Section = {
  readonly id: SectionId
  readonly slot: 'top' | 'foot'
  readonly label: ParseKeys<'common'>
  readonly icon: LucideIcon
  readonly status: SectionStatus
}

/** The rail's sections, in their order; the foot's sit under the places, above the account. */
export const SECTIONS: readonly Section[] = [
  { id: 'home', slot: 'top', label: 'nav.sectionHome', icon: HouseIcon, status: LIVE },
  {
    id: 'chats',
    slot: 'top',
    label: 'nav.sectionChats',
    icon: MessagesSquareIcon,
    status: { kind: 'planned', card: '#1679' },
  },
  { id: 'data', slot: 'top', label: 'nav.sectionData', icon: DatabaseIcon, status: LIVE },
  {
    id: 'agents',
    slot: 'top',
    label: 'nav.sectionAgents',
    icon: BotIcon,
    status: { kind: 'planned', card: '#1708', needs: 'build' },
  },
  { id: 'apps', slot: 'top', label: 'nav.sectionApps', icon: LayoutGridIcon, status: LIVE },
  { id: 'settings', slot: 'foot', label: 'nav.sectionSettings', icon: SettingsIcon, status: LIVE },
]

/** Each place of the company, in its panel's order; a section's first live place is where its rail link goes. */
export const PLACES: readonly Place[] = [
  {
    id: 'home',
    section: 'home',
    status: LIVE,
    to: '/$company',
    label: 'nav.sectionHome',
    icon: HouseIcon,
  },
  {
    id: 'data',
    section: 'data',
    status: LIVE,
    to: '/$company/data',
    label: 'nav.dataOverview',
    icon: LayoutDashboardIcon,
  },
  {
    id: 'sources',
    section: 'data',
    status: LIVE,
    to: '/$company/data/sources',
    label: 'nav.sources',
    icon: CableIcon,
    group: 'bring',
    count: 'sourcesDown',
  },
  {
    id: 'runs',
    section: 'data',
    status: LIVE,
    to: '/$company/data/runs',
    label: 'nav.runs',
    icon: HistoryIcon,
    group: 'bring',
    count: 'runsFailed',
  },
  {
    id: 'catalog',
    section: 'data',
    status: LIVE,
    to: '/$company/data/catalog',
    label: 'nav.catalog',
    icon: LibraryBigIcon,
    group: 'explore',
    holds: ['bronze', 'silver', 'gold', 'apps'],
    panel: 'catalogTree',
  },
  {
    id: 'queries',
    section: 'data',
    status: LIVE,
    to: '/$company/data/queries',
    label: 'nav.queries',
    icon: SquareTerminalIcon,
    group: 'explore',
    panel: 'queriesPanel',
  },
  {
    id: 'knowledge',
    section: 'data',
    status: { kind: 'planned', card: '#1676' },
    label: 'nav.knowledge',
    icon: BookOpenIcon,
    group: 'explore',
  },
  {
    id: 'treatments',
    section: 'data',
    status: LIVE,
    to: '/$company/data/treatments',
    label: 'nav.treatments',
    icon: SquareFunctionIcon,
    group: 'transform',
    needs: 'proposeTreatment',
    count: 'treatmentsWaiting',
  },
  {
    id: 'lineage',
    section: 'data',
    status: { kind: 'planned', card: '#2189' },
    label: 'nav.lineage',
    icon: WorkflowIcon,
    group: 'transform',
  },
  {
    id: 'readRecord',
    section: 'data',
    status: LINK,
    to: '/$company/settings/data-reads',
    label: 'nav.readRecord',
    icon: ScrollTextIcon,
    group: 'govern',
    needs: 'readDataReads',
  },
  {
    id: 'permissions',
    section: 'data',
    status: LINK,
    to: '/$company/settings/access',
    label: 'nav.permissions',
    icon: ShieldCheckIcon,
    group: 'govern',
    needs: 'manageDataGrants',
  },
  {
    id: 'apps',
    section: 'apps',
    status: LIVE,
    to: '/$company/projects',
    label: 'nav.sectionApps',
    icon: LayoutGridIcon,
    needs: 'build',
  },
  {
    id: 'settings',
    section: 'settings',
    status: LIVE,
    to: '/$company/settings',
    label: 'nav.settings',
    icon: SettingsIcon,
  },
  {
    id: 'integrations',
    section: 'settings',
    status: LIVE,
    to: '/$company/integrations',
    label: 'nav.integrations',
    icon: PlugIcon,
  },
]

/** A place of the Operations Central, which only its operator opens (S11). */
export type CentralPlace = {
  readonly id: 'clients' | 'status'
  readonly to: '/operations/clients' | '/operations/status'
  readonly label: ParseKeys<'common'>
  readonly icon: LucideIcon
}

/** The Central's places, in the rail's order; each is current on its address and below it. */
export const CENTRAL_PLACES: readonly CentralPlace[] = [
  { id: 'clients', to: '/operations/clients', label: 'nav.clients', icon: UsersIcon },
  { id: 'status', to: '/operations/status', label: 'nav.hubStatus', icon: ActivityIcon },
]

function mayReach(may: CompanyMay, place: Place): boolean {
  return place.needs === undefined || may[place.needs]
}

function isLive(place: Place): place is LivePlace {
  return place.status.kind === 'live'
}

/** The live places this person may reach: the one permission filter (web W34, W36). */
export function placesFor(may: CompanyMay): readonly LivePlace[] {
  return PLACES.filter((place) => mayReach(may, place)).filter(isLive)
}

/** What a section's panel draws, in its order: live places, shortcuts and planned ones, by the same filter. */
export function panelPlacesFor(may: CompanyMay, section: SectionId): readonly Place[] {
  return PLACES.filter((place) => place.section === section && mayReach(may, place))
}

/**
 * The rail's sections for this person: each live one that keeps a place, and each planned one
 * whose permission they hold; the palette reads `placesFor`, so a planned section is never in it.
 */
export function sectionsFor(may: CompanyMay): readonly Section[] {
  const reached = placesFor(may)
  return SECTIONS.filter((section) =>
    section.status.kind === 'planned'
      ? section.status.needs === undefined || may[section.status.needs]
      : reached.some((place) => place.section === section.id),
  )
}

/** A place's address after `/$company`, as path segments. */
function tailOf(place: LivePlace): readonly string[] {
  return (place.to ?? '').split('/').filter(Boolean).slice(1)
}

/** Whether an address's first word names a company: a nickname, and none of the Hub's own words. */
function isCompanyWord(word: string | undefined): boolean {
  const nickname = CompanyNickname.safeParse(word)
  return nickname.success && !isReservedNickname(nickname.data)
}

/**
 * The place a company address belongs to: Início only for `/<nickname>` itself, every other
 * place by its address's prefix; undefined outside the company and for an address no place holds.
 */
export function placeOf(pathname: string): LivePlace | undefined {
  const [company, ...rest] = pathname.split('/').filter(Boolean)
  if (!isCompanyWord(company)) return undefined
  const live = PLACES.filter(isLive)
  if (rest.length === 0) return live.find((place) => tailOf(place).length === 0)
  const found = live
    .flatMap((place) => {
      const tail = tailOf(place)
      const matches = tail.length > 0 && tail.every((segment, at) => rest[at] === segment)
      const held = place.holds?.includes(rest[1] ?? '') === true && rest[0] === tail[0]
      return matches || held ? [{ place, depth: matches ? tail.length : 2 }] : []
    })
    .toSorted((a, b) => b.depth - a.depth)
  return found[0]?.place
}

/** The section a company address belongs to: its place's (`placeOf`). */
export function sectionOf(pathname: string): SectionId | undefined {
  return placeOf(pathname)?.section
}
