import { CircleXIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import type { Notice } from '../utils/quality-sentences.ts'

/**
 * What a treated table's pages say of the last run that did not simply swap it: a failure in its
 * banner, with the action that brings the table back beside it, or a hold or warnings in a line.
 */
export function TreatedNotice(props: { notice: Notice; children?: ReactNode }) {
  const { notice, children } = props
  if (notice.kind === 'failed') {
    return (
      <AlertBox>
        <Alert tone="danger">{notice.text}</Alert>
        {children}
      </AlertBox>
    )
  }
  return (
    <p className="flex items-start gap-sm rounded-card bg-raised px-md py-sm text-danger-text shadow-1">
      <CircleXIcon aria-hidden="true" className="mt-xs size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{notice.text}</span>
    </p>
  )
}
