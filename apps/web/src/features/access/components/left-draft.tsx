import { SeenNotice } from '../../../components/changed-notice.tsx'

/**
 * Where a choice stood for something that left: nothing, unless the person had changed it, and then
 * its name and the words of a change by someone else (card #2426).
 */
export function LeftDraft(props: {
  name: string
  edit: Readonly<{ gone: boolean; refused: unknown; reopen: () => void }>
}) {
  if (!props.edit.gone) return null
  return (
    <section aria-label={props.name} className="flex flex-col gap-sm py-md">
      <span className="wrap-anywhere">{props.name}</span>
      <SeenNotice error={props.edit.refused} onSee={props.edit.reopen} />
    </section>
  )
}
