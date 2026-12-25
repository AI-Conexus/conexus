import type {
  TestResult as Answer,
  CompanyId,
  Connection,
  ConnectionId,
  ConnectorEntry,
  LakeRun,
} from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { ObjectColumn, ObjectPath } from '../../../components/object-page.tsx'
import { RouteReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { useLakeTables } from '../api/lake-queries.ts'
import { connectionsQuery } from '../api/queries.ts'
import { connectorName, reauthText, testedText } from '../utils/connection-sentences.ts'
import type { CopyFacts } from '../utils/connection-standing.ts'
import { standingOf } from '../utils/connection-standing.ts'
import { ConnectionActions, ConnectionHeader } from './connection-header.tsx'
import { DatabaseExtras, isGone, useChecks } from './database-connection.tsx'
import { DiscoveryState } from './database-panel.tsx'
import { LakeCopyRuns } from './lake-copy-runs.tsx'
import { LakeTables } from './lake-tables.tsx'
import { ReconnectButton } from './link-dialog.tsx'
import { Notebook } from './notes.tsx'
import { RemedyButton } from './remedy-button.tsx'
import { TestRefusal } from './said.tsx'
import { UnlinkDialog } from './unlink-dialog.tsx'

const route = getRouteApi('/_app/$company/data/sources/$connection')

function Path({ here }: { here?: string }) {
  const { t } = useTranslation('copies')
  return (
    <ObjectPath
      links={[
        <Link key="sources" from="/$company" to="/$company/data/sources">
          {t('sources.title')}
        </Link>,
      ]}
      here={here}
    />
  )
}

/** The page's `errorComponent`: a connection that is gone says so and leads back to the list. */
export function ConnectionReadFailure(props: { error: unknown; reset: () => void }) {
  if (isGone(props.error)) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Alert tone="danger">{sentenceOf(props.error)}</Alert>
        <Path />
      </div>
    )
  }
  return <RouteReadFailure error={props.error} reset={props.reset} />
}

/** Who tested last and when, and what a Testar run on this page answered; nothing of it is kept. */
function Test(props: {
  name: string
  connection: Connection
  pending: boolean
  error: unknown
  answer: Answer | undefined
}) {
  const { t } = useTranslation('connectors')
  const { name, connection, answer } = props
  return (
    <div className="flex flex-col gap-md">
      {props.pending && (
        <p role="status" className="text-text-2">
          {t('testing')}
        </p>
      )}
      {props.error !== null && <Alert tone="danger">{sentenceOf(props.error)}</Alert>}
      {answer && answer.result !== 'WORKING' && <TestRefusal answer={answer} name={name} />}
      {(answer?.result === 'WORKING' || connection.testedAt !== null) && (
        <p className="flex flex-wrap items-baseline gap-x-md gap-y-xs">
          {answer?.result === 'WORKING' && (
            <span role="status" className="font-medium">
              {t('working')}
            </span>
          )}
          {connection.testedAt !== null && (
            <span className="text-text-2">
              {testedText(connection.testedAt)}
              {connection.testedBy !== null && t('testedBy', { name: connection.testedBy.name })}
            </span>
          )}
        </p>
      )}
    </div>
  )
}

const SPACE = ' '

function Facts(props: { name: string; connection: Connection }) {
  const { t } = useTranslation('connectors')
  return (
    <section aria-label={t('connection.facts')} className="flex flex-col gap-md">
      <SectionTitle>{t('connection.facts')}</SectionTitle>
      <dl className="flex flex-col">
        <Fact label={t('connection.connector')}>
          {props.name}
          {SPACE}
          <span className="font-mono text-fact">{props.connection.connectorVersion}</span>
        </Fact>
      </dl>
    </section>
  )
}

/** "Ligar e testar", "Conectar de novo" and the return from an authorization land here with `testar`: each arrival starts a test once, then leaves the address clean. */
function useFirstTest(
  mutate: (variables: { params: { companyId: CompanyId; connectionId: ConnectionId } }) => void,
  at: {
    companyId: CompanyId
    connectionId: ConnectionId
    testar: boolean | undefined
    mayManage: boolean
  },
) {
  const { companyId, connectionId, testar, mayManage } = at
  const navigate = useNavigate()
  const started = useRef(false)
  useEffect(() => {
    if (!testar) {
      started.current = false
      return
    }
    if (started.current) return
    started.current = true
    if (mayManage) mutate({ params: { companyId, connectionId } })
    void navigate({ to: '.', search: {}, replace: true })
  }, [testar, mayManage, companyId, connectionId, navigate, mutate])
}

/** A refused connection says so, once, and the way back: "Conectar de novo" for who manages, who to ask for who does not. */
function Reauth(props: {
  companyId: CompanyId
  entry: ConnectorEntry | undefined
  connection: Connection
  name: string
  mayManage: boolean
}) {
  const { entry, connection } = props
  return (
    <div className="flex flex-col items-start gap-md">
      <Alert tone="danger">
        {reauthText(props.name, entry?.auth ?? 'client_credentials', props.mayManage)}
      </Alert>
      {props.mayManage && entry && (
        <ReconnectButton companyId={props.companyId} entry={entry} connection={connection} />
      )}
    </div>
  )
}

/** What the connection asks of the person, said once above what it holds. */
function Notices(props: {
  companyId: CompanyId
  entry: ConnectorEntry | undefined
  connection: Connection
  name: string
  lastRun: LakeRun | null | undefined
  may: { manage: boolean; act: boolean; copy: boolean }
}) {
  const { t } = useTranslation('connectors')
  const { companyId, entry, connection, may } = props
  const copyFailed = standingOf(connection, props.lastRun).kind === 'COPY_FAILED'
  return (
    <>
      {!may.manage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      {connection.state === 'REMOVING' && <p role="status">{t('connection.removingNotice')}</p>}
      {connection.state === 'NEEDS_REAUTH' && (
        <Reauth
          companyId={companyId}
          entry={entry}
          connection={connection}
          name={props.name}
          mayManage={may.act}
        />
      )}
      {entry && may.copy && copyFailed && (
        <RemedyButton
          companyId={companyId}
          entry={entry}
          connection={connection}
          remedy="COPY_AGAIN"
        />
      )}
    </>
  )
}

/** What a system the lake copies holds: its tables, its last copies and its access. */
function Copies(props: {
  companyId: CompanyId
  connection: Connection
  name: string
  entry: ConnectorEntry
  access: React.ReactNode
}) {
  const { t } = useTranslation('copies')
  const { t: own } = useTranslation('connectors')
  const { companyId, connection, name, entry } = props
  const lake = useLakeTables(companyId, connection.id)
  return (
    <Tabs defaultValue="tables">
      <TabsList>
        <TabsTrigger value="tables">{t('sources.tabs.tables')}</TabsTrigger>
        <TabsTrigger value="runs">{t('sources.tabs.runs')}</TabsTrigger>
        <TabsTrigger value="access">{own('connection.access')}</TabsTrigger>
      </TabsList>
      <TabsContent value="tables" className="pt-lg">
        <LakeTables companyId={companyId} connection={connection} entry={entry} read={lake} />
      </TabsContent>
      <TabsContent value="runs" className="pt-lg">
        <LakeCopyRuns
          companyId={companyId}
          connectionId={connection.id}
          system={name}
          weekly={(lake.data?.nextFull ?? null) !== null}
        />
      </TabsContent>
      <TabsContent value="access" className="pt-lg">
        {props.access}
      </TabsContent>
    </Tabs>
  )
}

/** Whether the connection works: its last test, or the reading of its database and the bridge it goes through. */
function Checking(props: {
  companyId: CompanyId
  name: string
  entry: ConnectorEntry | undefined
  mayManage: boolean
  checks: ReturnType<typeof useChecks>
}) {
  const { companyId, name, entry, mayManage, checks } = props
  const { connection, test, discover, gone, database } = checks
  return (
    <>
      {database === null ? (
        <Test
          name={name}
          connection={connection}
          pending={test.isPending}
          error={test.error}
          answer={test.data}
        />
      ) : (
        <DiscoveryState connection={connection} system={name} error={discover.error} />
      )}
      <DatabaseExtras
        companyId={companyId}
        connection={connection}
        entry={entry}
        mayManage={mayManage && !gone}
        relinking={checks.relinking}
        onClose={() => checks.setRelinking(false)}
      />
    </>
  )
}

/** Who linked it and what it has learned. */
function Access(props: {
  companyId: CompanyId
  name: string
  detail: ReturnType<typeof useChecks>['detail']
  mayManage: boolean
}) {
  const { detail } = props
  return (
    <div className="flex flex-col gap-xl">
      <Facts name={props.name} connection={detail.connection} />
      <Notebook
        companyId={props.companyId}
        connectionId={detail.connection.id}
        notes={detail.notes}
        mayManage={props.mayManage}
      />
    </div>
  )
}

/**
 * One connection: who linked it, its state, who tested it last and, for an owner or an
 * administrator, Testar and Desligar. What a Testar answered stays on this page only; another
 * connection of the same connector has its own.
 */
export function ConnectionPage(props: CopyFacts) {
  const { companyId, connectionId } = route.useRouteContext()
  const { testar } = route.useSearch()
  const { connectors, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [unlinking, setUnlinking] = useState(false)
  const checks = useChecks({ companyId, connectionId })
  const { detail, connection, test, gone, left } = checks
  const entry = connectors.find((one) => one.id === detail.connection.connector)
  const name = connectorName(connectors, detail.connection.connector)
  useFirstTest(test.mutate, { companyId, connectionId, testar, mayManage })
  // While its window is open, the window says how the disconnection ended.
  if (left !== null && !unlinking)
    return <ConnectionReadFailure error={left} reset={() => undefined} />

  const lastRun = props.lastCopies.get(connection.id)
  // A system the lake cannot copy has no tables and no copies: only its access.
  const copies = entry !== undefined && entry.lakeUnavailable === null ? entry : null
  const access = <Access name={name} detail={detail} companyId={companyId} mayManage={mayManage} />
  return (
    <ObjectColumn path={<Path here={connection.name} />}>
      <ConnectionHeader
        companyId={companyId}
        entry={entry}
        name={name}
        connection={connection}
        lastRun={lastRun}
        actions={
          mayManage &&
          !gone && <ConnectionActions {...checks.actions} onUnlink={() => setUnlinking(true)} />
        }
      />
      <Notices
        companyId={companyId}
        entry={entry}
        connection={connection}
        name={name}
        lastRun={lastRun}
        may={{ manage: mayManage, act: mayManage && !gone, copy: props.mayCopy }}
      />
      <Checking
        companyId={companyId}
        name={name}
        entry={entry}
        mayManage={mayManage}
        checks={checks}
      />
      {copies === null ? (
        access
      ) : (
        <Copies
          companyId={companyId}
          connection={connection}
          name={name}
          entry={copies}
          access={access}
        />
      )}
      {mayManage && (
        <UnlinkDialog
          companyId={companyId}
          connection={connection}
          open={unlinking}
          onOpenChange={setUnlinking}
        />
      )}
    </ObjectColumn>
  )
}
