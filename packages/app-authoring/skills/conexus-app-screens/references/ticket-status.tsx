// In the app: src/components/ticket-status.tsx
import { Badge } from '@/components/ui/badge'
import type { TicketStatus } from '@/data/tickets'

// The words the person reads for each status, how each looks, and the order they move in. The type
// comes from the data module, so a status with no words fails the check.
export const STATUSES: Record<
  TicketStatus,
  { label: string; variant: 'default' | 'outline' | 'ghost' }
> = {
  open: { label: 'Aberto', variant: 'outline' },
  waiting: { label: 'Aguardando peça', variant: 'default' },
  done: { label: 'Resolvido', variant: 'ghost' },
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return <Badge variant={STATUSES[status].variant}>{STATUSES[status].label}</Badge>
}
