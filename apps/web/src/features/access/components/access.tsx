import type { CompanyId } from '@conexus/contracts'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, Loading } from '../../../components/states.tsx'
import { quietLink } from '../../../components/ui/button.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { layerName } from '../../../platform/lake-layers.ts'
import { useKept } from '../../../platform/use-kept.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import {
  keyOf,
  NO_CONNECTION,
  NO_LAKE,
  PLACE_GONE,
  useAccessData,
} from '../hooks/use-access-data.ts'
import type { Place } from '../utils/reach.ts'
import { holds, marksOf } from '../utils/reach.ts'
import type { AccessSearch } from '../utils/search.ts'
import { searchOf } from '../utils/search.ts'
import { SystemChoice } from './choices.tsx'
import { LakeChoice } from './data-choice.tsx'
import { GiveAccess } from './give-access.tsx'
import { PlaceTree } from './place-tree.tsx'
import { WhoReads } from './who-reads.tsx'

const route = getRouteApi('/_app/$company/settings/access')

function ByTarget({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('access')
  const data = useAccessData(companyId)
  const { grantOf } = data
  const [chosen, setChosen] = useState('')
  // What was shown stays mounted once it leaves, so a change made on it can say so (card #2426).
  const targets = useKept(data.targets, (each) => each.key)
  const systems = useKept(data.systems, (each) => each.id)
  const picked = targets.find((each) => each.item.key === chosen)
  const standing = picked === undefined || picked.gone ? undefined : picked.item
  const grant = picked === undefined ? undefined : grantOf.get(chosen)
  return (
    <div className="flex max-w-column flex-col gap-lg">
      <ChoiceSelect
        label={t('groupOrPerson')}
        placeholder={t('chooseGroupOrPerson')}
        value={standing === undefined ? '' : chosen}
        items={data.targets.map((each) => ({ value: each.key, label: each.label }))}
        // The select lets go of a value that left its items: only a choice the person made counts.
        onValueChange={(value) => value && setChosen(value)}
        className="w-full md:w-80"
      />
      {standing === undefined && <Empty>{t('start')}</Empty>}
      {picked !== undefined && (
        <>
          <section aria-label={t('systems')} className="flex flex-col">
            {standing !== undefined && <SectionTitle>{t('systems')}</SectionTitle>}
            {standing !== undefined && data.systems.length === 0 && (
              <p className="text-text-2">{t('noSystem')}</p>
            )}
            {systems.map(({ item: system, gone }) => (
              <SystemChoice
                key={`${chosen}:${system.id}`}
                companyId={companyId}
                target={picked.item}
                system={system}
                start={
                  grant?.connections.find((each) => each.connectionId === system.id)?.access ??
                  NO_CONNECTION
                }
                there={!picked.gone && !gone}
              />
            ))}
          </section>
          <LakeChoice
            key={chosen}
            companyId={companyId}
            data={data}
            target={picked.item}
            start={grant?.lake ?? NO_LAKE}
            there={!picked.gone}
          />
        </>
      )}
    </div>
  )
}

/**
 * The place the address names, none when it is not there: a place never falls back to a larger one.
 * An address that names nothing is Bronze.
 */
function placeOf(data: AccessData, search: AccessSearch): Place | undefined {
  const layer = search.layer ?? 'bronze'
  if (search.table !== undefined) return data.tableNamed(layer, search.table)
  if (search.folder === undefined) return { kind: 'LAYER', layer }
  const folder: Place = { kind: 'FOLDER', layer, folder: search.folder }
  return data.stands(folder) ? folder : undefined
}

/** The place opened at this address, kept while the address stays: a read never swaps it for another. */
function useOpened(data: AccessData, search: AccessSearch): Place | undefined {
  const address = JSON.stringify([search.layer, search.folder, search.table])
  const read = placeOf(data, search)
  const [kept, setKept] = useState({ address, place: read })
  if (kept.address === address && kept.place !== undefined) return kept.place
  if (kept.address !== address || read !== undefined) setKept({ address, place: read })
  return read
}

/** The rows of a table: the systems, or the tables of a place, each with who its own grants reach and the apps that read it. */
function Reached(props: {
  rows: readonly { key: string; name: ReactNode; who: string; apps: readonly string[] }[]
}) {
  const { t } = useTranslation('access')
  return (
    <FramedTable columns={[{ name: t('columns.resource') }, { name: t('columns.who') }]} showHeader>
      <TableBody>
        {props.rows.map((row) => (
          <TableRow key={row.key}>
            <TableCell className="wrap-break-word whitespace-normal">{row.name}</TableCell>
            <TableCell className="whitespace-normal">
              {row.who}
              {row.apps.length > 0 && (
                <span className="block text-text-2">
                  {t('appsThatRead', { apps: row.apps.join(', ') })}
                </span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </FramedTable>
  )
}

/** The other tab: each system with who reaches it, then the lake by place, with who reads each place and where it comes from. */
function ByResource({ companyId, search }: { companyId: CompanyId; search: AccessSearch }) {
  const { t } = useTranslation('access')
  const data = useAccessData(companyId)
  const { systems, granted, apps } = data
  const navigate = route.useNavigate()
  const opened = useOpened(data, search)
  const place = opened !== undefined && data.stands(opened) ? opened : undefined
  /** "Ver como está agora": only the person leaves the place they opened. */
  function see() {
    const layer = search.layer ?? 'bronze'
    const next = opened === undefined ? { kind: 'LAYER' as const, layer } : data.standingFor(opened)
    void navigate({ search: searchOf(next) })
  }
  const labelOf = new Map(data.targets.map((target) => [target.key, target.label]))
  function who(reaches: (grant: (typeof granted)[number]) => boolean) {
    return [
      t('managers'),
      ...granted.filter(reaches).flatMap((grant) => labelOf.get(keyOf(grant.to)) ?? []),
    ].join(', ')
  }
  const systemRows = systems.map((system) => ({
    key: system.id,
    name: system.name,
    who: who((grant) =>
      grant.connections.some(
        (each) => each.connectionId === system.id && each.access.kind !== 'NONE',
      ),
    ),
    apps: apps.filter((app) => app.connectionIds.includes(system.id)).map((app) => app.name),
  }))
  function tablesAt(at: Place): readonly Place[] {
    if (at.kind === 'TABLE') return [at]
    return data.placesIn(at.layer, at.kind === 'FOLDER' ? at.folder : null)
  }
  const tableRows = (place === undefined ? [] : tablesAt(place)).flatMap((table) =>
    table.kind === 'TABLE'
      ? [
          {
            key: table.id,
            name: (
              <Link
                from="/$company"
                to="/$company/settings/access"
                search={searchOf(table)}
                className={quietLink}
              >
                {[layerName(table.layer), data.tableLabel(table)].join(' · ')}
              </Link>
            ),
            who: who((grant) => marksOf(grant.lake, data.names).some((mark) => holds(mark, table))),
            apps:
              table.layer === 'bronze'
                ? apps
                    .filter((app) => app.tableIds.some((id) => id === table.id))
                    .map((app) => app.name)
                : [],
          },
        ]
      : [],
  )
  return (
    <div className="flex flex-col gap-xl">
      {systemRows.length === 0 ? <Empty>{t('noSystem')}</Empty> : <Reached rows={systemRows} />}
      <div className="flex flex-col gap-lg md:flex-row md:items-start">
        <PlaceTree data={data} place={place} />
        <div className="flex min-w-0 flex-1 flex-col gap-md">
          <div className="flex flex-wrap items-end justify-between gap-md">
            {place === undefined ? (
              <SeenNotice error={PLACE_GONE} onSee={see} />
            ) : (
              <div className="flex min-w-0 flex-col gap-xs">
                <SectionTitle>{t('whoReads', { place: data.placeName(place) })}</SectionTitle>
                <p className="text-text-2">
                  {t(place.kind === 'TABLE' ? 'thisTable' : 'insideToo')}
                </p>
              </div>
            )}
            {/* Mounted while the place is opened: an open dialog and what was ticked outlive it. */}
            {opened !== undefined && (
              <GiveAccess companyId={companyId} place={opened} onSee={see} />
            )}
          </div>
          {place !== undefined && <WhoReads companyId={companyId} data={data} place={place} />}
          {tableRows.length > 0 && <Reached rows={tableRows} />}
        </div>
      </div>
    </div>
  )
}

/**
 * Configurações, **Acessos**: the owner and the administrators choose which systems, tools and
 * tables each group, the whole company or a person uses. What is new starts closed (B1).
 */
export function Access() {
  const { t } = useTranslation('access')
  const { companyId } = route.useRouteContext()
  const search = route.useSearch()
  const navigate = route.useNavigate()
  return (
    <Tabs
      value={search.tab ?? 'target'}
      onValueChange={(tab) =>
        void navigate({
          search: (before) => ({ ...before, tab: tab === 'resource' ? 'resource' : 'target' }),
          replace: true,
        })
      }
    >
      <TabsList>
        <TabsTrigger value="target">{t('tabs.target')}</TabsTrigger>
        <TabsTrigger value="resource">{t('tabs.resource')}</TabsTrigger>
      </TabsList>
      <TabsContent value="target">
        <ByTarget companyId={companyId} />
      </TabsContent>
      <TabsContent value="resource">
        <ByResource companyId={companyId} search={search} />
      </TabsContent>
    </Tabs>
  )
}

export function AccessPending() {
  return <Loading />
}
