import { useTranslation } from 'react-i18next'
import { HubFailure, sentenceOf } from '../platform/hub.ts'
import { Alert } from './ui/alert.tsx'
import { Button } from './ui/button.tsx'

/**
 * A refused write's words; for one refused because someone else changed it first, also the way to
 * what stands.
 */
export function ChangedNotice(props: { error: unknown; onSee: () => void }) {
  const { t } = useTranslation()
  const changed = props.error instanceof HubFailure && props.error.code === 'WRITE_STALE'
  return (
    <div className="flex flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
      {changed && (
        <Button size="sm" onClick={props.onSee}>
          {t('seeNow')}
        </Button>
      )}
    </div>
  )
}

function bringIntoView(node: HTMLElement | null) {
  node?.scrollIntoView({ block: 'nearest' })
}

/** Comes into view as it appears: the row or button that sent the write may sit at the edge. */
export function SeenNotice(props: { error: unknown; onSee: () => void }) {
  return (
    <div ref={bringIntoView}>
      <ChangedNotice {...props} />
    </div>
  )
}
