import type { CompanyId } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, Loading } from '../../../components/states.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import { keyOf, NO_CONNECTION, NO_LAKE, useAccessData } from '../hooks/use-access-data.ts'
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
  const data = useAccessData(companyId)
  const { targets, systems, grantOf } = data
  const [chosen, setChosen] = useState('')
  const target = targets.find((each) => each.key === chosen)
  const grant = target === undefined ? undefined : grantOf.get(target.key)
  const lakeStart = grant?.lake ?? NO_LAKE
  return (
    <div className="flex max-w-column flex-col gap-lg">
      <ChoiceSelect
        label={i18n.t('access:groupOrPerson')}
        placeholder={i18n.t('access:chooseGroupOrPerson')}
        value={chosen}
        items={targets.map((each) => ({ value: each.key, label: each.label }))}
        onValueChange={(value) => setChosen(value ?? '')}
        className="w-full md:w-80"
      />
      {target === undefined ? (
        <Empty>{i18n.t('access:start')}</Empty>
      ) : (
        <>
          <section aria-label={i18n.t('access:systems')} className="flex flex-col">
            <SectionTitle>{i18n.t('access:systems')}</SectionTitle>
            {systems.length === 0 ? (
              <p className="text-text-2">{i18n.t('access:noSystem')}</p>
            ) : (
              systems.map((system) => {
                const start =
                  grant?.connections.find((each) => each.connectionId === system.id)?.access ??
                  NO_CONNECTION
                return (
                  <SystemChoice
                    // Another target, or what the Hub stored after a save, starts the choice again.
                    key={`${target.key}:${system.id}:${JSON.stringify(start)}`}
                    companyId={companyId}
                    target={target}
                    system={system}
                    start={start}
                  />
                )
              })
            )}
          </section>
          <LakeChoice
            key={`${target.key}:${JSON.stringify(lakeStart)}`}
            companyId={companyId}
            data={data}
            target={target}
            start={lakeStart}
          />
        </>
      )}
    </div>
  )
}

/** The place the address names; one that does not exist falls back to its layer, and none to Bronze. */
function placeOf(data: AccessData, search: AccessSearch): Place {
  const layer = search.layer ?? 'bronze'
  const table = search.table === undefined ? undefined : data.tableNamed(layer, search.table)
  if (table !== undefined) return table
  const folder = data.folders[layer].find((one) => one.path === search.folder)
  return folder === undefined
    ? { kind: 'LAYER', layer }
    : { kind: 'FOLDER', layer, folder: folder.path }
}

/** The rows of a table: the systems, or the tables of a place, each with who its own grants reach and the apps that read it. */
function Reached(props: {
  rows: readonly { key: string; name: ReactNode; who: string; apps: readonly string[] }[]
}) {
  return (
    <FramedTable
      columns={[
        { name: i18n.t('access:columns.resource') },
        { name: i18n.t('access:columns.who') },
      ]}
      showHeader
    >
      <TableBody>
        {props.rows.map((row) => (
          <TableRow key={row.key}>
            <TableCell className="wrap-anywhere whitespace-normal">{row.name}</TableCell>
            <TableCell className="whitespace-normal">
              {row.who}
              {row.apps.length > 0 && (
                <span className="block text-text-2">
                  {i18n.t('access:appsThatRead', { apps: row.apps.join(', ') })}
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
  const data = useAccessData(companyId)
  const { systems, granted, apps } = data
  const place = placeOf(data, search)
  const labelOf = new Map(data.targets.map((target) => [target.key, target.label]))
  function who(reaches: (grant: (typeof granted)[number]) => boolean) {
    return [
      i18n.t('access:managers'),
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
  const { layer } = place
  const here =
    place.kind === 'TABLE'
      ? [place]
      : data.placesIn(layer, place.kind === 'FOLDER' ? place.folder : null)
  const tableRows = here.flatMap((table) =>
    table.kind === 'TABLE'
      ? [
          {
            key: table.id,
            name: (
              <Link
                to="/companies/$companyId/settings/access"
                params={{ companyId }}
                search={searchOf(table)}
                className="underline-offset-2 hover:underline"
              >
                {[layerName(layer), data.tableLabel(table)].join(' · ')}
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
      {systemRows.length === 0 ? (
        <Empty>{i18n.t('access:noSystem')}</Empty>
      ) : (
        <Reached rows={systemRows} />
      )}
      <div className="flex flex-col gap-lg md:flex-row md:items-start">
        <PlaceTree companyId={companyId} data={data} place={place} />
        <div className="flex min-w-0 flex-1 flex-col gap-md">
          <div className="flex flex-wrap items-end justify-between gap-md">
            <div className="flex min-w-0 flex-col gap-xs">
              <SectionTitle>
                {i18n.t('access:whoReads', { place: data.placeName(place) })}
              </SectionTitle>
              <p className="text-text-2">
                {i18n.t(place.kind === 'TABLE' ? 'access:thisTable' : 'access:insideToo')}
              </p>
            </div>
            <GiveAccess companyId={companyId} place={place} />
          </div>
          <WhoReads companyId={companyId} data={data} place={place} />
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
        <TabsTrigger value="target">{i18n.t('access:tabs.target')}</TabsTrigger>
        <TabsTrigger value="resource">{i18n.t('access:tabs.resource')}</TabsTrigger>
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
