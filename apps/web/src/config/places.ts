import type { CompanyMay } from '@conexus/hub-api'
import { CompanyNickname, isReservedNickname } from '@conexus/hub-api'
import type { LinkProps } from '@tanstack/react-router'
import type { ParseKeys } from 'i18next'
import type { LucideIcon } from 'lucide-react'
import {
  ActivityIcon,
  DatabaseIcon,
  HouseIcon,
  LayoutGridIcon,
  PlugIcon,
  SettingsIcon,
  UsersIcon,
} from 'lucide-react'

// The Hub's places in one list (web W36), as Bulletproof React's `config/` and Mastra's nav items:
// the rail, the drawer and the palette read them through `placesFor`, the one permission filter
// (web W34). Configurações' sections stay in their routes (web W32). Types come from the router's
// `LinkProps`, never from `routeTree.gen.ts`, which imports the routes that import this file.

export type SectionId = 'home' | 'data' | 'apps' | 'settings'

type DataBlock = 'explore' | 'transform' | 'bring'

export type Place = {
  readonly id: string
  readonly section: SectionId
  readonly block?: DataBlock
  readonly to: LinkProps['to']
  readonly label: ParseKeys<'common'>
  readonly icon: LucideIcon
  readonly holds?: readonly string[]
  readonly needs?: keyof CompanyMay
}

export type Section = {
  readonly id: SectionId
  readonly slot: 'top' | 'foot'
  readonly label: ParseKeys<'common'>
  /** The rail's own text when the name has to break in the tile (a soft hyphen where it may), the name itself staying `label`. */
  readonly rail?: ParseKeys<'common'>
  readonly icon: LucideIcon
}

/** The rail's sections, in their order; the foot's sit under the places, above the account. */
export const SECTIONS: readonly Section[] = [
  { id: 'home', slot: 'top', label: 'nav.sectionHome', icon: HouseIcon },
  { id: 'data', slot: 'top', label: 'nav.sectionData', icon: DatabaseIcon },
  { id: 'apps', slot: 'top', label: 'nav.sectionApps', icon: LayoutGridIcon },
  {
    id: 'settings',
    slot: 'foot',
    label: 'nav.settings',
    rail: 'nav.settingsRail',
    icon: SettingsIcon,
  },
]

/** Each place a person reaches in the company; a section's first place is where its rail link goes. */
export const PLACES: readonly Place[] = [
  {
    id: 'home',
    section: 'home',
    to: '/$company',
    label: 'nav.sectionHome',
    icon: HouseIcon,
  },
  {
    id: 'data',
    section: 'data',
    to: '/$company/data',
    label: 'nav.dataOverview',
    icon: DatabaseIcon,
  },
  {
    id: 'catalog',
    section: 'data',
    to: '/$company/data/catalog',
    label: 'nav.catalog',
    icon: DatabaseIcon,
    block: 'explore',
    holds: ['bronze', 'silver', 'gold', 'apps'],
  },
  {
    id: 'explorer',
    section: 'data',
    to: '/$company/data/explorer',
    label: 'nav.explorer',
    icon: DatabaseIcon,
    block: 'explore',
  },
  {
    id: 'treatments',
    section: 'data',
    to: '/$company/data/treatments',
    label: 'nav.treatments',
    icon: DatabaseIcon,
    block: 'transform',
    needs: 'proposeTreatment',
  },
  {
    id: 'apps',
    section: 'apps',
    to: '/$company/projects',
    label: 'nav.sectionApps',
    icon: LayoutGridIcon,
    needs: 'build',
  },
  {
    id: 'settings',
    section: 'settings',
    to: '/$company/settings',
    label: 'nav.settings',
    icon: SettingsIcon,
  },
  {
    id: 'integrations',
    section: 'settings',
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

/** The places this person may reach: the one permission filter (web W34, W36). */
export function placesFor(may: CompanyMay): readonly Place[] {
  return PLACES.filter((place) => place.needs === undefined || may[place.needs])
}

/** The sections that keep at least one place for this person. */
export function sectionsFor(may: CompanyMay): readonly Section[] {
  const reached = placesFor(may)
  return SECTIONS.filter((section) => reached.some((place) => place.section === section.id))
}

/** A place's address after `/$company`, as path segments. */
function tailOf(place: Place): readonly string[] {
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
export function placeOf(pathname: string): Place | undefined {
  const [company, ...rest] = pathname.split('/').filter(Boolean)
  if (!isCompanyWord(company)) return undefined
  if (rest.length === 0) return PLACES.find((place) => tailOf(place).length === 0)
  const found = PLACES.flatMap((place) => {
    const tail = tailOf(place)
    const matches = tail.length > 0 && tail.every((segment, at) => rest[at] === segment)
    const held = place.holds?.includes(rest[1] ?? '') === true && rest[0] === tail[0]
    return matches || held ? [{ place, depth: matches ? tail.length : 2 }] : []
  }).toSorted((a, b) => b.depth - a.depth)
  return found[0]?.place
}

/** The section a company address belongs to: its place's (`placeOf`). */
export function sectionOf(pathname: string): SectionId | undefined {
  return placeOf(pathname)?.section
}
