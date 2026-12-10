import { createFileRoute } from '@tanstack/react-router'
import { StatusPage } from '../../../hub/status/components/status-page.tsx'

export const Route = createFileRoute('/_app/operations/status')({
  staticData: { place: 'Estado do Hub' },
  component: StatusPage,
})
