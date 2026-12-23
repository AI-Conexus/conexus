import type {
  TestResult as Answer,
  CompanyId,
  Connection,
  ConnectionId,
  ConnectionNote,
  ConnectorEntry,
} from '@conexus/hub-api'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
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
import { Button } from '../../../components/ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { cn } from '../../../platform/cn.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { useLakeTables } from '../api/lake-queries.ts'
import { connectionQuery, connectionsQuery, sendDiscover, sendTest } from '../api/queries.ts'
import {
  accountText,
  connectorName,
  linkedText,
  reauthText,
  stateBadge,
  testedText,
} from '../utils/connection-sentences.ts'
import { BridgePanel, DiscoveryState } from './database-panel.tsx'
import { DatabaseLinkDialog } from './database-link.tsx'
import { LakeCopyRuns } from './lake-copy-runs.tsx'
import { LakeTables } from './lake-tables.tsx'
import { ReconnectButton } from './link-dialog.tsx'
import { ConnectorLogo } from './logo.tsx'
import { Notebook } from './notes.tsx'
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

function isGone(error: unknown) {
  return error instanceof HubFailure && error.code === 'CONNECTION_NOT_FOUND'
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
  label?: string
  onTest: () => void
  onUnlink: () => void
  onReconnect?: (() => void) | undefined
}) {
  const { t } = useTranslation('connectors')
  return (
    <div className="flex gap-sm">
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
  actions: React.ReactNode
}) {
  const { entry, connection } = props
  const badge = stateBadge(connection, entry?.auth ?? 'client_credentials')
  const account = accountText(connection)
  return (
    <div className="flex items-start gap-lg">
      {entry && <ConnectorLogo entry={entry} large />}
      <PageHeader
        className="flex-1"
        path={
          <span className="text-text-2">
            {props.name}
            {entry && ` · ${textOf(entry.category)}`}
          </span>
        }
        title={connection.name}
        description={
          <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
            {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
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

/**
 * What the page holds under the header: the facts and the notebook; and, for a connection whose
 * kit declares tables to copy, the same under "Visão geral" beside the tabs "Tabelas" and
 * "Rodadas", which appear when the Hub has said so. Other systems keep the page as it is, with no tabs.
 */
function Details(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry | undefined
  name: string
  notes: ConnectionNote[]
  mayManage: boolean
}) {
  const { t } = useTranslation('connectors')
  const { companyId, connection, entry } = props
  const lake = useLakeTables(companyId, connection.id)
  const overview = (
    <>
      <Facts name={props.name} connection={connection} />
      <Notebook
        companyId={companyId}
        connectionId={connection.id}
        notes={props.notes}
        mayManage={props.mayManage}
      />
    </>
  )
  const tabbed =
    entry !== undefined && (lake.isError || (lake.data && lake.data.lake.kind !== 'UNAVAILABLE'))
  return (
    <Tabs defaultValue="overview" className="gap-0">
      {tabbed && (
        <TabsList>
          <TabsTrigger value="overview">{t('tabs.overview')}</TabsTrigger>
          <TabsTrigger value="tables">{t('tabs.tables')}</TabsTrigger>
          <TabsTrigger value="runs">{t('tabs.runs')}</TabsTrigger>
        </TabsList>
      )}
      <TabsContent value="overview" className={cn('flex flex-col gap-xl', tabbed && 'pt-lg')}>
        {overview}
      </TabsContent>
      {tabbed && (
        <TabsContent value="tables" className="pt-lg">
          <LakeTables companyId={companyId} connection={connection} entry={entry} read={lake} />
        </TabsContent>
      )}
      {tabbed && (
        <TabsContent value="runs" className="pt-lg">
          <LakeCopyRuns
            companyId={companyId}
            connectionId={connection.id}
            system={entry.name}
            weekly={(lake.data?.nextFull ?? null) !== null}
          />
        </TabsContent>
      )}
    </Tabs>
  )
}

/**
 * One connection: who linked it, its state, who tested it last and, for an owner or an
 * administrator, Testar and Desligar. What a Testar answered stays on this page only; another
 * connection of the same connector has its own.
 */
export function ConnectionPage() {
  const { t } = useTranslation('connectors')
  const { companyId, connectionId } = route.useRouteContext()
  const { testar } = route.useSearch()
  const { connectors, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  // A discovery takes a minute or two and ends outside this browser: read again while it runs.
  const detail = useSuspenseQuery({
    ...connectionQuery(companyId, connectionId),
    refetchInterval: (query) =>
      query.state.data?.connection.database?.discovery.kind === 'RUNNING' ? 5_000 : false,
  }).data
  const [unlinking, setUnlinking] = useState(false)
  const test = useMutation(sendTest)
  const discover = useMutation(sendDiscover)
  const [relinking, setRelinking] = useState(false)
  // Someone else unlinked it: the sentence stays, and so does the way back, but there is nothing left to do here.
  const gone = isGone(test.error) || isGone(discover.error)
  const entry = connectors.find((one) => one.id === detail.connection.connector)
  const name = connectorName(connectors, detail.connection.connector)
  const connection = test.data?.connection ?? detail.connection

  const database = connection.database
  const discovering = database?.discovery.kind === 'RUNNING' || discover.isPending

  function run() {
    const at = { params: { companyId, connectionId } }
    if (database === null) test.mutate(at)
    else discover.mutate(at)
  }
  useFirstTest(test.mutate, { companyId, connectionId, testar, mayManage })

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <BackLink />
      <Header
        entry={entry}
        name={name}
        connection={connection}
        actions={
          mayManage &&
          !gone && (
            <Actions
              busy={database === null ? test.isPending : discovering}
              {...(database === null
                ? {}
                : {
                    label: t(connection.state === 'ACTIVE' ? 'database.reread' : 'database.test'),
                    onReconnect: () => setRelinking(true),
                  })}
              onTest={run}
              onUnlink={() => setUnlinking(true)}
            />
          )
        }
      />
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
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
      {database?.reach === 'CLOUDFLARE' && (
        <BridgePanel companyId={companyId} connection={connection} mayManage={mayManage && !gone} />
      )}
      {relinking && entry && (
        <DatabaseLinkDialog
          companyId={companyId}
          entry={entry}
          connections={[]}
          reconnecting={connection}
          onClose={() => setRelinking(false)}
        />
      )}
      <Details
        companyId={companyId}
        connection={connection}
        entry={entry}
        name={name}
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
