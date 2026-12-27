import type {
  TestResult as Answer,
  CompanyId,
  Connection,
  ConnectionId,
  ConnectorEntry,
  LakeRun,
} from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { ObjectColumn, ObjectPath } from '../../../components/object-page.tsx'
import { RouteReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { connectionsQuery } from '../api/queries.ts'
import { connectorName, reauthText, testedText } from '../utils/connection-sentences.ts'
import type { CopyFacts } from '../utils/connection-standing.ts'
import { standingOf } from '../utils/connection-standing.ts'
import { ConnectionActions, ConnectionHeader } from './connection-header.tsx'
import { DatabaseExtras, isGone, useChecks } from './database-connection.tsx'
import { DiscoveryState } from './database-panel.tsx'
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
      {entry && (
        <ReconnectButton
          companyId={props.companyId}
          entry={entry}
          connection={connection}
          allowed={props.mayManage}
        />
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
  memberOnly: string
  /** The strip of a fallen copy, which says why and holds the remedy; a system the lake copies has one. */
  renderFailure: (of: {
    connection: Connection
    entry: ConnectorEntry
    lastRun: LakeRun | null | undefined
  }) => ReactNode
}) {
  const { t } = useTranslation('connectors')
  const { companyId, entry, connection, may } = props
  const copyFailed = standingOf(connection, props.lastRun).kind === 'COPY_FAILED'
  const failure =
    entry !== undefined && entry.lakeUnavailable === null
      ? props.renderFailure({ connection, entry, lastRun: props.lastRun })
      : null
  return (
    <>
      {!may.manage && (
        <p id={props.memberOnly} className="text-text-2">
          {t('integrations.memberOnly')}
        </p>
      )}
      {connection.state === 'REMOVING' && <p role="status">{t('connection.removingNotice')}</p>}
      {failure}
      {failure === null && connection.state === 'NEEDS_REAUTH' && (
        <Reauth
          companyId={companyId}
          entry={entry}
          connection={connection}
          name={props.name}
          mayManage={may.act}
        />
      )}
      {failure === null && entry && copyFailed && (
        <RemedyButton
          companyId={companyId}
          entry={entry}
          connection={connection}
          remedy="COPY_AGAIN"
          allowed={may.copy}
        />
      )}
    </>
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
export function ConnectionPage(
  props: CopyFacts & {
    /** What a system the lake copies shows, which the copies' subject draws around its access. */
    renderCopies: (of: {
      connection: Connection
      entry: ConnectorEntry
      access: ReactNode
      /** The provider just sent the person back: what to copy is what comes next. */
      arrived: boolean
      /** That arrival's test worked, so the choice of tables may open. */
      choose: boolean
    }) => ReactNode
    /** The strip at the top of a system the lake copies, when its copy or its login fell. */
    renderFailure: (of: {
      connection: Connection
      entry: ConnectorEntry
      lastRun: LakeRun | null | undefined
    }) => ReactNode
  },
) {
  const { companyId, connectionId } = route.useRouteContext()
  const { testar, copiar } = route.useSearch()
  // Kept here: the address is cleared as soon as the test starts.
  const [arrived] = useState(copiar === true)
  const memberOnly = useId()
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
          !gone && (
            <ConnectionActions
              {...checks.actions}
              refusedBy={mayManage ? undefined : memberOnly}
              onUnlink={() => setUnlinking(true)}
            />
          )
        }
      />
      <Notices
        companyId={companyId}
        entry={entry}
        connection={connection}
        name={name}
        lastRun={lastRun}
        may={{ manage: mayManage, act: mayManage && !gone, copy: props.mayCopy }}
        memberOnly={memberOnly}
        renderFailure={props.renderFailure}
      />
      <Checking
        companyId={companyId}
        name={name}
        entry={entry}
        mayManage={mayManage}
        checks={checks}
      />
      {entry !== undefined && entry.lakeUnavailable === null
        ? props.renderCopies({
            connection,
            entry,
            access,
            arrived,
            choose: arrived && test.data?.result === 'WORKING',
          })
        : access}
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
