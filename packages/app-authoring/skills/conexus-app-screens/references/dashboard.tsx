// In the app: src/routes/painel.lazy.tsx
import { useQuery } from '@tanstack/react-query'
import { createLazyRoute } from '@tanstack/react-router'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { TicketStatusBadge } from '@/components/ticket-status'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { listTickets, TICKET_STATUSES, ticketsByWeek } from '@/data/tickets'
import { formatDate, formatNumber } from '@/lib/format'

// Only this screen imports recharts, and the router loads it with `.lazy()`.
// Colors come from the --chart-* tokens in styles.css, never from a literal.
const config = { total: { label: 'Chamados abertos', color: 'var(--chart-1)' } } satisfies ChartConfig

function Dashboard() {
  const input = {}
  const tickets = useQuery({ queryKey: ['listTickets', input], queryFn: () => listTickets(input) })
  const weeks = useQuery({ queryKey: ['ticketsByWeek'], queryFn: ticketsByWeek })

  if (tickets.isPending || weeks.isPending) return <Skeleton className="h-96 w-full" />
  if (tickets.isError || weeks.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>Não foi possível carregar o painel</AlertTitle>
        <AlertDescription>
          <Button
            variant="outline"
            onClick={() => Promise.all([tickets.refetch(), weeks.refetch()])}
          >
            Tentar de novo
          </Button>
        </AlertDescription>
      </Alert>
    )

  // Oldest first: what has waited the longest leads.
  const waiting = tickets.data.filter((ticket) => ticket.status === 'waiting').reverse()

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Painel</h1>
        <p className="text-sm text-muted-foreground">O que está parado e quanto entra.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {TICKET_STATUSES.map((status) => (
          <Card key={status}>
            <CardHeader>
              <CardDescription>
                <TicketStatusBadge status={status} />
              </CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {formatNumber(tickets.data.filter((ticket) => ticket.status === status).length)}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Chamados abertos por semana</CardTitle>
        </CardHeader>
        <CardContent>
          {weeks.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum chamado ainda.</p>
          ) : (
            <ChartContainer config={config}>
              <BarChart data={weeks.data}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="week" tickFormatter={formatDate} tickLine={false} />
                <YAxis allowDecimals={false} tickFormatter={formatNumber} tickLine={false} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(value) => `${formatNumber(Number(value))} chamados`}
                    />
                  }
                />
                <Bar dataKey="total" fill="var(--color-total)" radius={4} />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Aguardando há mais tempo</CardTitle>
        </CardHeader>
        <CardContent>
          {waiting.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum chamado aguardando peça.</p>
          ) : (
            <Table>
              <TableBody>
                {waiting.map((ticket) => (
                  <TableRow key={ticket.id}>
                    <TableCell>{ticket.subject}</TableCell>
                    <TableCell>{formatDate(ticket.openedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  )
}

export const dashboardLazyRoute = createLazyRoute('/painel')({ component: Dashboard })
