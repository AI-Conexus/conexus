import type {
  CompanyId,
  ConnectionAccess,
  DataGrantTarget,
  GrantTo,
  LakeAccess,
} from '@conexus/hub-api'
import { OperationId as OperationIdSchema } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, Loading } from '../../../components/states.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { everyMemberQuery } from '../../identity/api/queries.ts'
import { teamsQuery } from '../../identity/api/team-queries.ts'
import { copiedTablesQuery, dataGrantsQuery, treatedTablesQuery } from '../api/queries.ts'
import type { Lake, System, Target } from './choices.tsx'
import { LakeChoice, SystemChoice } from './choices.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/access')

const NO_LAKE: LakeAccess = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
}
const NO_CONNECTION: ConnectionAccess = { kind: 'NONE' }

function keyOf(to: GrantTo): string {
  switch (to.kind) {
    case 'COMPANY':
      return 'COMPANY'
    case 'TEAM':
      return `TEAM:${to.teamId}`
    case 'PERSON':
      return `PERSON:${to.personId}`
    default:
      return to satisfies never
  }
}

/** What the Hub lists, named for a person: the targets to choose, the systems and their tools, and the lake by layer. */
function useAccessData(companyId: CompanyId) {
  const { teams } = useSuspenseQuery(teamsQuery(companyId)).data
  const members = useSuspenseQuery(everyMemberQuery(companyId)).data
  const { connections, connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const copied = useSuspenseQuery(copiedTablesQuery(companyId)).data
  const treated = useSuspenseQuery(treatedTablesQuery(companyId)).data
  const { targets: granted, apps } = useSuspenseQuery(dataGrantsQuery(companyId)).data
  const targets: Target[] = [
    ...teams.map((team) => ({
      key: `TEAM:${team.id}`,
      to: { kind: 'TEAM' as const, teamId: team.id },
      label: team.name,
    })),
    { key: 'COMPANY', to: { kind: 'COMPANY' as const }, label: i18n.t('access:wholeCompany') },
    ...members.map((member) => ({
      key: `PERSON:${member.personId}`,
      to: { kind: 'PERSON' as const, personId: member.personId },
      label: member.name,
    })),
  ]
  const systems: System[] = connections.map((connection) => {
    const subjects = connectors.find((each) => each.id === connection.connector)?.subjects ?? []
    return {
      id: connection.id,
      name: connection.name,
      subjects: subjects.flatMap((subject) => {
        const tools = subject.operations.flatMap((operation) => {
          const id = OperationIdSchema.safeParse(operation.id)
          return id.success ? [{ id: id.data, label: textOf(operation.label) }] : []
        })
        return tools.length === 0 ? [] : [{ id: subject.id, label: textOf(subject.label), tools }]
      }),
    }
  })
  // A treated table is granted by the copied table it treats.
  const copiedByName = new Map(copied.map((table) => [table.name, table.id]))
  const lake: Lake = {
    bronze: copied.map((table) => ({ id: table.id, label: textOf(table.label) })),
    silver: treated.tables.flatMap((table) => {
      if (table.layer !== 'silver') return []
      const id = copiedByName.get(table.name)
      return id === undefined ? [] : [{ id, label: textOf(table.label) }]
    }),
    gold: treated.tables.flatMap((table) =>
      table.layer === 'gold' ? [{ id: table.id, label: table.name }] : [],
    ),
  }
  const grantOf = new Map(granted.map((target) => [keyOf(target.to), target]))
  return { targets, systems, lake, granted, grantOf, apps }
}

function ByTarget({ companyId }: { companyId: CompanyId }) {
  const { targets, systems, lake, grantOf } = useAccessData(companyId)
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
            target={target}
            lake={lake}
            start={lakeStart}
          />
        </>
      )}
    </div>
  )
}

function reachesTable(lake: LakeAccess, layer: keyof LakeAccess, id: string): boolean {
  const access = lake[layer]
  switch (access.kind) {
    case 'NONE':
      return false
    case 'LAYER':
      return true
    case 'TABLES':
      return access.tables.some((each) => each === id)
    case 'MODELS':
      return access.models.some((each) => each === id)
    // A folder covers by name, which this screen does not show yet (#2046): it counts the tables chosen.
    case 'FOLDERS':
      return ('tables' in access ? access.tables : access.models).some((each) => each === id)
    default:
      return access satisfies never
  }
}

/** The other tab, read only: each system and each table with who reaches it. */
function ByResource({ companyId }: { companyId: CompanyId }) {
  const { targets, systems, lake, granted, apps } = useAccessData(companyId)
  const labelOf = new Map(targets.map((target) => [target.key, target.label]))
  function who(reaches: (grant: DataGrantTarget) => boolean) {
    return [
      i18n.t('access:managers'),
      ...granted.filter(reaches).flatMap((grant) => labelOf.get(keyOf(grant.to)) ?? []),
    ].join(', ')
  }
  const rows = [
    ...systems.map((system) => ({
      key: system.id,
      name: system.name,
      who: who((grant) =>
        grant.connections.some(
          (each) => each.connectionId === system.id && each.access.kind !== 'NONE',
        ),
      ),
      apps: apps.filter((app) => app.connectionIds.includes(system.id)).map((app) => app.name),
    })),
    ...(['bronze', 'silver', 'gold'] as const).flatMap((layer) =>
      lake[layer].map((table) => ({
        key: `${layer}:${table.id}`,
        name: `${layerName(layer)} · ${table.label}`,
        who: who((grant) => reachesTable(grant.lake, layer, table.id)),
        apps:
          layer === 'bronze'
            ? apps
                .filter((app) => app.tableIds.some((id) => id === table.id))
                .map((app) => app.name)
            : [],
      })),
    ),
  ]
  if (rows.length === 0) return <Empty>{i18n.t('access:noSystem')}</Empty>
  return (
    <FramedTable
      columns={[
        { name: i18n.t('access:columns.resource') },
        { name: i18n.t('access:columns.who') },
      ]}
      showHeader
    >
      <TableBody>
        {rows.map((row) => (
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

/**
 * Configurações, **Acessos**: the owner and the administrators choose which systems, tools and
 * tables each group, the whole company or a person uses. What is new starts closed (B1).
 */
export function Access() {
  const { companyId } = route.useParams()
  return (
    <Tabs defaultValue="target">
      <TabsList>
        <TabsTrigger value="target">{i18n.t('access:tabs.target')}</TabsTrigger>
        <TabsTrigger value="resource">{i18n.t('access:tabs.resource')}</TabsTrigger>
      </TabsList>
      <TabsContent value="target">
        <ByTarget companyId={companyId} />
      </TabsContent>
      <TabsContent value="resource">
        <ByResource companyId={companyId} />
      </TabsContent>
    </Tabs>
  )
}

export function AccessPending() {
  return <Loading />
}
