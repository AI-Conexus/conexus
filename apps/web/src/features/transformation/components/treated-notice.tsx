import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { CutText } from '../../../components/cut-text.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import type { Notice } from '../utils/quality-sentences.ts'

/**
 * What a treated table's pages say of the last run that did not simply swap it: a failure in its
 * banner, with the action that brings the table back beside it, or a hold or warnings in a line.
 */
export function TreatedNotice(props: {
  notice: Notice
  children?: ReactNode
  /** A hold or the warnings as one line of a header, cut where it must be. */
  line?: true
}) {
  const { notice, children } = props
  if (notice.kind === 'failed') {
    return (
      <AlertBox>
        <Alert tone="danger">{notice.text}</Alert>
        {children}
      </AlertBox>
    )
  }
  if (props.line) {
    return (
      <div className="flex min-w-0 items-center gap-xs text-warning-text md:shrink-0 md:max-w-1/2">
        <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
        <CutText text={notice.text} />
      </div>
    )
  }
  return (
    <p className="flex items-start gap-sm rounded-card bg-raised px-md py-sm text-warning-text shadow-1">
      <TriangleAlertIcon aria-hidden="true" className="mt-xs size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{notice.text}</span>
    </p>
  )
}
