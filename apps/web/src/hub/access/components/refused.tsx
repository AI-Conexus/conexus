import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { isChanged } from '../hooks/use-opened.ts'

/** A refused write's words; for a changed access, with the way to what stands now. */
export function WriteRefusal(props: { error: unknown; onSee: () => void }) {
  if (isChanged(props.error)) return <ChangedNotice error={props.error} onSee={props.onSee} />
  return (
    <div className="flex flex-col items-start gap-sm">
      <Alert tone="danger">{sentenceOf(props.error)}</Alert>
    </div>
  )
}
