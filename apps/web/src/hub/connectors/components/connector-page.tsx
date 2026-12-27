import type { CompanyId, Connection, ConnectorEntry } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LinkStage } from '../../../components/link-stage.tsx'
import { ObjectHero } from '../../../components/object-hero.tsx'
import { ObjectColumn, ObjectPath } from '../../../components/object-page.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { SubjectShelf } from '../../../components/ui/subject-shelf.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import { connectionsOf } from '../utils/catalog.ts'
import type { CopyFacts } from '../utils/connection-standing.ts'
import { standingOf } from '../utils/connection-standing.ts'
import { ConnectorState } from './connector-state.tsx'
import { ReconnectButton } from './link-dialog.tsx'
import { Linking } from './linking.tsx'
import { ConnectorLogo } from './logo.tsx'

function Path({ name }: { name: string }) {
  const { t } = useTranslation('copies')
  return (
    <ObjectPath
      links={[
        <Link key="sources" from="/$company" to="/$company/data/sources">
          {t('sources.title')}
        </Link>,
        <Link
          key="connectors"
          from="/$company"
          to="/$company/data/sources"
          search={{ view: 'connectors' }}
        >
          {t('sources.views.connectors')}
        </Link>,
      ]}
      here={name}
    />
  )
}

/** What the system brings to Dados, by subject, read before linking. */
function Brings({ entry }: { entry: ConnectorEntry }) {
  const { t } = useTranslation('connectors')
  const subjects = entry.subjects.flatMap((subject) => {
    const tables = entry.tables.filter((table) => table.subject === subject.id)
    return tables.length === 0 ? [] : [{ subject, tables }]
  })
  const [chosen, setChosen] = useState<string>()
  const [first] = subjects
  if (first === undefined) return null
  return (
    <section
      aria-label={t('connector.brings', { name: entry.name })}
      className="flex flex-col gap-md"
    >
      <h2 className="font-display text-title">{t('connector.brings', { name: entry.name })}</h2>
      <SubjectShelf
        label={t('connector.subjects')}
        value={chosen ?? first.subject.id}
        onValueChange={setChosen}
        subjects={subjects.map(({ subject, tables }) => ({
          id: subject.id,
          name: textOf(subject.label),
          count: tables.length,
          content: (
            <ul className="grid gap-lg md:grid-cols-2">
              {tables.map((table) => (
                <li key={textOf(table.label)}>
                  <h3 className="font-medium">{textOf(table.label)}</h3>
                  <p className="text-text-2">{textOf(table.description)}</p>
                </li>
              ))}
            </ul>
          ),
        }))}
      />
    </section>
  )
}

function Actions(props: {
  companyId: CompanyId
  entry: ConnectorEntry
  connection: Connection | undefined
  mayManage: boolean
  onLink: () => void
}) {
  const { t } = useTranslation('connectors')
  const { connection } = props
  const refused = connection !== undefined && standingOf(connection, null).kind === 'REFUSED'
  return (
    <>
      {refused && (
        <ReconnectButton
          companyId={props.companyId}
          entry={props.entry}
          connection={connection}
          allowed={props.mayManage}
        />
      )}
      {connection !== undefined && (
        <Link
          from="/$company"
          to="/$company/data/sources/$connection"
          params={{ connection: connection.slug }}
          className={buttonVariants({ variant: refused ? 'ghost' : 'default' })}
        >
          {t('connector.openConnection')}
        </Link>
      )}
      {props.entry.available && (
        <Button
          variant={connection === undefined ? 'primary' : 'ghost'}
          disabled={!props.mayManage}
          onClick={props.onLink}
        >
          {connection === undefined
            ? t('link.system', { name: props.entry.name })
            : t('connector.linkAnother')}
        </Button>
      )}
    </>
  )
}

/** One connector of the catalog, linked or not: what it is, what it brings and the way to link it. */
export function ConnectorPage(props: {
  companyId: CompanyId
  connectorId: string
  lastCopies: CopyFacts['lastCopies']
}) {
  const { t } = useTranslation('connectors')
  const { companyId } = props
  const { connectors, connections, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [linking, setLinking] = useState(false)
  const entry = connectors.find((one) => one.id === props.connectorId)
  if (entry === undefined) throw notFound()
  const own = connectionsOf(entry, connections, props.lastCopies)
  const [connection] = own
  const refused = connection !== undefined && standingOf(connection, null).kind === 'REFUSED'
  const offered = entry.available ? 'idle' : 'off'
  const state = refused ? 'broken' : connection ? 'linked' : offered
  return (
    <ObjectColumn path={<Path name={entry.name} />}>
      <ObjectHero
        title={entry.name}
        lead={<Badge>{textOf(entry.category.label)}</Badge>}
        picture={
          <div className="flex flex-col items-center gap-sm text-center">
            <LinkStage system={<ConnectorLogo entry={entry} />} state={state} label={entry.name} />
            <ConnectorState
              entry={entry}
              connection={connection}
              lastRun={connection && props.lastCopies.get(connection.id)}
            />
            {own.length > 0 && (
              <p className="text-text-2">{t('connector.linkedHere', { count: own.length })}</p>
            )}
          </div>
        }
        actions={
          entry.available || connection !== undefined ? (
            <Actions
              companyId={companyId}
              entry={entry}
              connection={connection}
              mayManage={mayManage}
              onLink={() => setLinking(true)}
            />
          ) : undefined
        }
      >
        {textOf(entry.summary)}
      </ObjectHero>
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      <Brings entry={entry} />
      {linking && (
        <Linking
          companyId={companyId}
          entry={entry}
          connections={connections}
          onClose={() => setLinking(false)}
        />
      )}
    </ObjectColumn>
  )
}
