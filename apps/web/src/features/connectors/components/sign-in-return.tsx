import type { SignInCompleted } from '@conexus/contracts'
import { CompanyId, ConnectionSignInId } from '@conexus/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusWordmark } from '../../../brand/mark.tsx'
import { ObjectPath } from '../../../components/object-page.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { connectionsQuery, sendSignInEnd } from '../api/queries.ts'
import { connectorName, signInEndText } from '../utils/connection-sentences.ts'
import { Said } from './said.tsx'

const route = getRouteApi('/_app/integrations/return')

const RETURN_PATH = '/integrations/return'

/** What the provider's address brought back: the company and the authorization from `state`, then the code or the refusal. */
type Arrival =
  | { kind: 'UNKNOWN' }
  | {
      kind: 'KNOWN'
      companyId: CompanyId
      signInId: ConnectionSignInId
      body: { code: string } | { refused: true } | { error: string; description?: string }
    }

/** `state` is the company and the authorization, `<companyId>.<signInId>`; anything else is not one of ours. */
function arrivalOf(search: {
  code?: string
  state?: string
  error?: string
  error_description?: string
}): Arrival {
  const [company, signIn, ...rest] = (search.state ?? '').split('.')
  const companyId = CompanyId.safeParse(company)
  const signInId = ConnectionSignInId.safeParse(signIn)
  if (!companyId.success || !signInId.success || rest.length > 0) return { kind: 'UNKNOWN' }
  const base = { kind: 'KNOWN', companyId: companyId.data, signInId: signInId.data } as const
  if (search.error === 'access_denied') return { ...base, body: { refused: true } }
  if (search.error !== undefined) {
    const { error_description: description } = search
    return {
      ...base,
      body: { error: search.error, ...(description === undefined ? {} : { description }) },
    }
  }
  if (search.code !== undefined) return { ...base, body: { code: search.code } }
  return { kind: 'UNKNOWN' }
}

function Page(props: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-lg pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex max-w-message flex-col items-center gap-lg text-center">
        <ConexusWordmark />
        {props.children}
      </div>
    </main>
  )
}

/** The way back: to the company's Integrações, or to the start when the address names none. */
function WayBack(props: { companyId: CompanyId | null }) {
  const { t } = useTranslation('connectors')
  const link =
    props.companyId === null ? (
      <Link key="back" to="/">
        {t('signIn.back')}
      </Link>
    ) : (
      <Link
        key="back"
        to="/companies/$companyId/$"
        params={{ companyId: props.companyId, _splat: 'data/sources' }}
      >
        {t('signIn.back')}
      </Link>
    )
  return <ObjectPath links={[link]} />
}

/** The catalog names the connector the Hub's answer carries by id (the Hub leaves the naming to the screen); until it is read the page keeps waiting, and a read that fails says so. */
function Ended(props: {
  companyId: CompanyId
  answer: Exclude<SignInCompleted, { result: 'LINKED' }>
}) {
  const { t } = useTranslation('connectors')
  const { answer } = props
  const catalog = useQuery(connectionsQuery(props.companyId))
  if (catalog.isPending) {
    return (
      <p role="status" className="text-text-2">
        {t('signIn.returning')}
      </p>
    )
  }
  if (catalog.data === undefined) {
    return (
      <>
        <ReadFailure text={sentenceOf(catalog.error)} onRetry={() => void catalog.refetch()} />
        <WayBack companyId={props.companyId} />
      </>
    )
  }
  const name = connectorName(catalog.data.connectors, answer.connector)
  return (
    <>
      <Alert tone="danger">{signInEndText(answer, name)}</Alert>
      {'native' in answer && answer.native !== null && <Said native={answer.native} name={name} />}
      <WayBack companyId={props.companyId} />
    </>
  )
}

/**
 * Where the provider sends the person back after an authorization (`/integrations/return`): it
 * reads `code`, `state` and `error` once, takes them out of the address in the history before the
 * Hub is called, so going back never sends the code again, and completes the authorization (web
 * W1, code C36: the page changes nothing by itself, the Hub's POST does). A linked connection opens
 * its page, which tests it.
 */
export function SignInReturn() {
  const { t } = useTranslation('connectors')
  const router = useRouter()
  const navigate = useNavigate()
  const search = route.useSearch()
  const [arrival] = useState(() => arrivalOf(search))
  const end = useMutation(sendSignInEnd)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    router.history.replace(RETURN_PATH)
    if (arrival.kind === 'UNKNOWN') return
    const { companyId, signInId, body } = arrival
    end.mutate(
      { params: { companyId, signInId }, body },
      {
        onSuccess: (answer) => {
          if (answer.result !== 'LINKED') return
          // Outside the company's frame: its address by id goes to its nickname's.
          void navigate({
            to: '/companies/$companyId/$',
            params: { companyId, _splat: `data/sources/${answer.connection.slug}` },
            search: { testar: true, copiar: true },
            replace: true,
          })
        },
      },
    )
  }, [arrival, end.mutate, navigate, router])

  const companyId = arrival.kind === 'KNOWN' ? arrival.companyId : null
  if (arrival.kind === 'UNKNOWN' || isNotOurs(end.error)) {
    return (
      <Page>
        <Alert tone="danger">{t('signIn.notASignIn')}</Alert>
        <WayBack companyId={companyId} />
      </Page>
    )
  }
  if (end.error !== null) {
    return (
      <Page>
        <Alert tone="danger">{sentenceOf(end.error)}</Alert>
        <WayBack companyId={companyId} />
      </Page>
    )
  }
  if (end.data && end.data.result !== 'LINKED' && companyId !== null) {
    return (
      <Page>
        <Ended companyId={companyId} answer={end.data} />
      </Page>
    )
  }
  return (
    <Page>
      <p role="status" className="text-text-2">
        {t('signIn.returning')}
      </p>
    </Page>
  )
}

/** The Hub's 404 for a company or an authorization that is not the person's: the address is not one of theirs. */
function isNotOurs(error: unknown) {
  return error instanceof HubFailure && error.code === 'NOT_FOUND'
}
