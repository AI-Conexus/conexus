import { HubFailure } from '@conexus/client'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'

/** Whether the Hub refused the write because what it was made from changed (code C38). */
function isChanged(error: unknown): boolean {
  return error instanceof HubFailure && error.code === 'WRITE_STALE'
}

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

/**
 * What a form was opened on: what the Hub lists, held while a write is out or was refused for a
 * change, so what the person chose stays until they ask for the current state.
 */
export function useOpened<T>(
  listed: T,
  write: { isPending: boolean; error: unknown; reset: () => void },
): { opened: T; see: () => void } {
  const [opened, setOpened] = useState(listed)
  const held = write.isPending || isChanged(write.error)
  if (!held && JSON.stringify(opened) !== JSON.stringify(listed)) setOpened(listed)
  function see() {
    setOpened(listed)
    write.reset()
  }
  return { opened, see }
}
