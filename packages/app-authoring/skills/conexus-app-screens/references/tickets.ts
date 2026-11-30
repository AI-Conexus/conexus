// In the app: src/data/tickets.ts
import { z } from 'zod'

// Sample data, invented. Nothing is saved: a reload brings these back. Screens read and write only
// through the functions below, so a server later changes only them.

export const TICKET_STATUSES = ['open', 'waiting', 'done'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const NewTicket = z.object({
  subject: z.string().trim().min(1, 'Diga o que precisa de reparo').max(200),
  description: z.string().max(2000),
  priority: z.enum(['low', 'normal', 'high']),
})
export type NewTicket = z.infer<typeof NewTicket>

export const StatusChange = z.object({
  status: z.enum(TICKET_STATUSES),
  note: z.string().max(500),
})
export type StatusChange = z.infer<typeof StatusChange>

export type Change = StatusChange & { id: number; at: string }

export type Ticket = NewTicket & {
  id: number
  status: TicketStatus
  requesterName: string
  openedAt: string
  /** Newest first. */
  history: readonly Change[]
}

function sample(id: number, status: TicketStatus, subject: string, openedAt: string): Ticket {
  const opened = { id: 1, status: 'open' as const, note: '', at: openedAt }
  return {
    id,
    status,
    subject,
    openedAt,
    description: 'Relatado na portaria.',
    priority: 'normal',
    requesterName: 'Pessoa de exemplo',
    history: [opened],
  }
}

/** Newest first. */
let tickets: readonly Ticket[] = [
  sample(3, 'open', 'Lâmpada queimada no corredor', '2026-10-21T09:00:00-03:00'),
  sample(2, 'waiting', 'Portão da garagem travando', '2026-10-14T15:30:00-03:00'),
  sample(1, 'done', 'Vazamento na copa', '2026-10-02T08:10:00-03:00'),
]

export async function listTickets(filter: { status?: TicketStatus; q?: string }) {
  const words = filter.q?.toLowerCase() ?? ''
  return tickets.filter(
    (ticket) =>
      (!filter.status || ticket.status === filter.status) &&
      `${ticket.subject} ${ticket.requesterName}`.toLowerCase().includes(words),
  )
}

/** A ticket that does not exist is data, not a failure. */
export async function getTicket(id: number) {
  return tickets.find((ticket) => ticket.id === id) ?? null
}

export async function createTicket(input: NewTicket) {
  const id = Math.max(0, ...tickets.map((ticket) => ticket.id)) + 1
  const at = new Date().toISOString()
  const added = { ...sample(id, 'open', input.subject, at), ...input, requesterName: 'Você' }
  tickets = [added, ...tickets]
  return { id }
}

export async function changeStatus(id: number, change: StatusChange) {
  // A new object for the changed ticket, so the queries see the change.
  tickets = tickets.map((ticket) => {
    if (ticket.id !== id) return ticket
    const entry = { ...change, id: ticket.history.length + 1, at: new Date().toISOString() }
    return { ...ticket, status: change.status, history: [entry, ...ticket.history] }
  })
}

/** Tickets opened in each week, oldest week first, with the week named by its Monday. */
export async function ticketsByWeek() {
  const totals = new Map<string, number>()
  for (const ticket of tickets) {
    const day = new Date(`${ticket.openedAt.slice(0, 10)}T00:00:00Z`)
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
    const week = day.toISOString().slice(0, 10)
    totals.set(week, (totals.get(week) ?? 0) + 1)
  }
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, total]) => ({ week, total }))
}
