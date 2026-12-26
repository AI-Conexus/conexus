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
import { ArrowLeftIcon, MoreHorizontalIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { RouteReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import { cn } from '../../../platform/cn.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { useLakeTables } from '../api/lake-queries.ts'
import { connectionsQuery } from '../api/queries.ts'
import {
  accountText,
  connectorName,
  linkedText,
  reauthText,
  stateBadge,
  testedText,
} from '../utils/connection-sentences.ts'
import type { CopyFacts } from '../utils/connection-standing.ts'
import { standingOf, standingText } from '../utils/connection-standing.ts'
import { DatabaseExtras, isGone, useChecks } from './database-connection.tsx'
import { DiscoveryState } from './database-panel.tsx'
import { LakeTables } from './lake-tables.tsx'
import { ChooseFilesButton, ReconnectButton } from './link-dialog.tsx'
import { ConnectorLogo } from './logo.tsx'
import { Notebook } from './notes.tsx'
import { RemedyButton } from './remedy-button.tsx'
import { TestRefusal } from './said.tsx'
import { UnlinkDialog } from './unlink-dialog.tsx'

const route = getRouteApi('/_app/$company/integrations/$connection')

function BackLink() {
  const { t } = useTranslation('connectors')
  return (
    <Link
      from="/$company"
      to="/$company/integrations"
      className="inline-flex w-fit items-center gap-xs text-text-2 underline underline-offset-2"
    >
      <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
      {t('page.title')}
    </Link>
  )
}

/** The page's `errorComponent`: a connection that is gone says so and leads back to the list. */
export function ConnectionReadFailure(props: { error: unknown; reset: () => void }) {
  if (isGone(props.error)) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Alert tone="danger">{sentenceOf(props.error)}</Alert>
        <BackLink />
      </div>
    )
  }
  return <RouteReadFailure error={props.error} reset={props.reset} />
}

function Actions(props: {
  busy: boolean
  companyId: CompanyId
  connection: Connection
  label?: string
  onTest: () => void
  onUnlink: () => void
  onReconnect?: (() => void) | undefined
}) {
  const { t } = useTranslation('connectors')
  const { companyId, connection } = props
  const { connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const entry = connectors.find((one) => one.id === connection.connector)
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      {/* A refused login already offers "Conectar de novo", which goes to the picker too. */}
      {entry && connection.state !== 'NEEDS_REAUTH' && (
        <ChooseFilesButton companyId={companyId} entry={entry} connection={connection} />
      )}
      <Button disabled={props.busy} onClick={props.onTest}>
        {props.busy ? t('connection.testing') : (props.label ?? t('connection.test'))}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label={t('connection.more')} />}
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {props.onReconnect && (
            <DropdownMenuItem onClick={props.onReconnect}>
              {t('database.reconnect')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="text-danger-text" onClick={props.onUnlink}>
            {t('connection.unlink')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function Header(props: {
  entry: ConnectorEntry | undefined
  name: string
  connection: Connection
  /** Its copy's last round; a copy that failed is the state the header says. */
  lastRun: LakeRun | null | undefined
  actions: React.ReactNode
}) {
  const { entry, connection } = props
  const auth = entry?.auth ?? 'client_credentials'
  const standing = standingOf(connection, props.lastRun)
  const asked = standing.kind === 'REMOVING' ? null : standingText(standing, auth)
  const badge =
    asked === null ? stateBadge(connection, auth) : { text: asked, tone: 'danger' as const }
  const account = accountText(connection)
  return (
    <div className="flex items-start gap-lg">
      {entry && <ConnectorLogo entry={entry} large />}
      <PageHeader
        className="min-w-0 flex-1"
        path={
          <span className="text-text-2">
            {props.name}
            {entry && ` · ${textOf(entry.category.label)}`}
          </span>
        }
        title={connection.name}
        description={
          <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
            {/* The state with its date does not fit one line at 320 px. */}
            {badge && (
              <Badge tone={badge.tone} className="h-auto min-w-0 shrink whitespace-normal">
                {badge.text}
              </Badge>
            )}
            <span className="text-text-2">
              {linkedText(connection)}
              {account !== null && ` · ${account}`}
            </span>
          </span>
        }
        actions={props.actions}
      />
    </div>
  )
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

/** What the connection copies, where it is chosen, and the way to its source in Dados. */
function Copy(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  copies: CopyFacts
}) {
  const { t } = useTranslation('copies')
  const { company } = route.useParams()
  const { connection, entry } = props
  const lake = useLakeTables(props.companyId, connection.id)
  if (lake.data?.lake.kind === 'UNAVAILABLE') return null
  const copies = lake.data?.tables.some((one) => one.copy.kind === 'MARKED') ?? false
  const standing = standingOf(connection, props.copies.lastCopies.get(connection.id))
  return (
    <div className="flex flex-col items-start gap-md">
      {props.copies.mayCopy && standing.kind === 'COPY_FAILED' && (
        <RemedyButton
          companyId={props.companyId}
          entry={entry}
          connection={connection}
          remedy="COPY_AGAIN"
        />
      )}
      {copies && (
        <Link
          from="/$company"
          to="/$company/data/sources/$connection"
          params={{ company, connection: connection.slug ?? connection.id }}
          className={cn(buttonVariants(), 'w-fit')}
        >
          {t('sources.seeInData')}
        </Link>
      )}
      <LakeTables companyId={props.companyId} connection={connection} entry={entry} read={lake} />
    </div>
  )
}

/**
 * One connection: who linked it, its state, who tested it last and, for an owner or an
 * administrator, Testar and Desligar. What a Testar answered stays on this page only; another
 * connection of the same connector has its own.
 */
export function ConnectionPage(props: CopyFacts) {
  const { t } = useTranslation('connectors')
  const { companyId, connectionId } = route.useRouteContext()
  const { testar } = route.useSearch()
  const { connectors, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [unlinking, setUnlinking] = useState(false)
  const checks = useChecks({ companyId, connectionId })
  const { detail, connection, test, discover, gone, left, database } = checks
  const entry = connectors.find((one) => one.id === detail.connection.connector)
  const name = connectorName(connectors, detail.connection.connector)
  useFirstTest(test.mutate, { companyId, connectionId, testar, mayManage })
  // While its window is open, the window says how the disconnection ended.
  if (left !== null && !unlinking)
    return <ConnectionReadFailure error={left} reset={() => undefined} />

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <BackLink />
      <Header
        entry={entry}
        name={name}
        connection={connection}
        lastRun={props.lastCopies.get(connection.id)}
        actions={
          mayManage && !gone && <Actions {...checks.actions} onUnlink={() => setUnlinking(true)} />
        }
      />
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      {connection.state === 'REMOVING' && <p role="status">{t('connection.removingNotice')}</p>}
      {connection.state === 'NEEDS_REAUTH' && (
        <Reauth
          companyId={companyId}
          entry={entry}
          connection={connection}
          name={name}
          mayManage={mayManage && !gone}
        />
      )}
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
      {entry && <Copy {...{ companyId, connection, entry }} copies={props} />}
      <Facts name={name} connection={connection} />
      <Notebook
        companyId={companyId}
        connectionId={connection.id}
        notes={detail.notes}
        mayManage={mayManage}
      />
      {mayManage && (
        <UnlinkDialog
          companyId={companyId}
          connection={connection}
          open={unlinking}
          onOpenChange={setUnlinking}
        />
      )}
    </div>
  )
}
