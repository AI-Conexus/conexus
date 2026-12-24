import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { isChanged } from '../hooks/use-opened.ts'

/** A refused write's words; for a changed access, with the way to what stands now. */
export function WriteRefusal(props: { error: unknown; onSee: () => void }) {
  const { t } = useTranslation('access')
  return (
    <div className="flex flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
      {isChanged(props.error) && (
        <Button size="sm" onClick={props.onSee}>
          {t('seeNow')}
        </Button>
      )}
    </div>
  )
}
