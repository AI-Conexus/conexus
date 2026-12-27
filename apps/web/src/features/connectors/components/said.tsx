import type { TestResult as Answer, ConnectionLinkAnswered, Native } from '@conexus/contracts'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../components/ui/button.tsx'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { busyText, nativeText, reasonText } from '../utils/connection-sentences.ts'

/**
 * What the provider said, as text: its status and code on one line, its message when it sent one,
 * why a 2xx did not read, and its body, shut until asked for.
 */
export function Said(props: { native: Native; name: string }) {
  const { t } = useTranslation('connectors')
  const { native } = props
  const body = native.body === undefined || native.body === null ? undefined : native.body
  return (
    <div className="flex flex-col gap-xs">
      <p className="break-words text-text-2">{nativeText(native, props.name)}</p>
      {native.reason !== undefined && (
        <p className="break-words text-text-2">{reasonText(native.reason)}</p>
      )}
      {body !== undefined && (
        <Collapsible>
          <CollapsibleTrigger
            className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
          >
            {t('said.wholeAnswer')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-control border border-line bg-surface-3 p-sm font-mono text-fact">
              {typeof body === 'string' ? body : JSON.stringify(body, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

/** A test that did not work, as Testar and as a link's send tell it; the link's never carries the connection. */
export type Refusal =
  | Exclude<Answer, { result: 'WORKING' }>
  | Exclude<ConnectionLinkAnswered, { result: 'WORKING' }>

/** The sentence of a Testar that did not work; the refused keys are the connection's state, said once above. */
function refusalText(t: TFunction<'connectors'>, answer: Refusal, name: string): string | null {
  switch (answer.result) {
    case 'AUTH_REFUSED':
      return null
    case 'READ_REFUSED':
      return t('refusal.readRefused', { name, read: textOf(answer.read) })
    case 'BUSY':
      return busyText(name, answer.waitMs)
    case 'UNREACHABLE':
      return answer.native === null
        ? t('refusal.unreachable', { name })
        : t('refusal.serverError', { name })
    case 'UNREADABLE':
      return t('unreadableAnswer')
    case 'APP_REFUSED':
      return t('refusal.appRefused', { name })
    default:
      return answer satisfies never
  }
}

function RefusalBody(props: { answer: Refusal; name: string }) {
  const { t } = useTranslation('connectors')
  const { answer, name } = props
  const sentence = refusalText(t, answer, name)
  return (
    <>
      {sentence !== null && <p className="text-danger-text">{sentence}</p>}
      {answer.native !== null && <Said native={answer.native} name={name} />}
    </>
  )
}

/** What a Testar that did not work says, with what the provider answered. */
export function TestRefusal(props: { answer: Refusal; name: string }) {
  return (
    <div role="alert" className="flex flex-col gap-xs">
      <RefusalBody answer={props.answer} name={props.name} />
    </div>
  )
}

/** A refused test above the keys: the sentence about the keys when they were refused, then what the system answered. */
export function Refused(props: { answer: Refusal; name: string }) {
  const { t } = useTranslation('connectors')
  return (
    <div role="alert" className="flex flex-col gap-xs">
      {props.answer.result === 'AUTH_REFUSED' && (
        <p className="text-danger-text">{t('refusal.keys', { name: props.name })}</p>
      )}
      <RefusalBody answer={props.answer} name={props.name} />
    </div>
  )
}
