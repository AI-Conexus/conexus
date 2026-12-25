import { useTranslation } from 'react-i18next'
import { sentenceOf } from '../platform/hub.ts'
import { Alert } from './ui/alert.tsx'
import { Button } from './ui/button.tsx'

/** A write refused because someone else changed it first: the words, and the way to what stands. */
export function ChangedNotice(props: { error: unknown; onSee: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
      <Button size="sm" onClick={props.onSee}>
        {t('seeNow')}
      </Button>
    </div>
  )
}
