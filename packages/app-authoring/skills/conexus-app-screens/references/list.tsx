// In the app: src/routes/chamados.tsx
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import {
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_datetime,
  tableFeatures,
  useTable,
} from '@tanstack/react-table'
import { STATUSES, TicketStatusBadge } from '@/components/ticket-status'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { listTickets, TICKET_STATUSES, type Ticket, type TicketStatus } from '@/data/tickets'
import { formatDate } from '@/lib/format'

// v9: a table declares the features it uses, and each row model is a slot of the same object.
// Keep features and columns at module scope; Results renders only with the query's rows, so no
// fallback array is made each render.
const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { datetime: sortFn_datetime },
})

const column = createColumnHelper<typeof features, Ticket>()

const columns = column.columns([
  column.accessor('subject', {
    header: 'Chamado',
    enableSorting: false,
    cell: (info) => (
      <Link
        to="/chamados/$id"
        params={{ id: String(info.row.original.id) }}
        className="font-medium hover:underline"
      >
        {info.getValue()}
      </Link>
    ),
  }),
  column.accessor('status', {
    header: 'Situação',
    enableSorting: false,
    cell: (info) => <TicketStatusBadge status={info.getValue()} />,
  }),
  column.accessor('openedAt', {
    sortFn: 'datetime',
    header: ({ column: opened }) => (
      <Button variant="ghost" onClick={() => opened.toggleSorting(opened.getIsSorted() === 'asc')}>
        Aberto em
      </Button>
    ),
    cell: (info) => formatDate(info.getValue()),
  }),
])

const route = getRouteApi('/chamados')

export function TicketsScreen() {
  const search = route.useSearch()
  const navigate = route.useNavigate()
  // The rows come straight from the query, which keeps the same array between renders. An array
  // built during render is new each time, and the table would go back to its first page.
  const listInput = { status: search.status, q: search.q }
  const tickets = useQuery({
    queryKey: ['listTickets', listInput],
    queryFn: () => listTickets(listInput),
  })
  // The counts follow the search but not the status, so every tab says how many it would show.
  const countInput = { q: search.q }
  const searched = useQuery({
    queryKey: ['listTickets', countInput],
    queryFn: () => listTickets(countInput),
  })

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Chamados</h1>
          <p className="text-sm text-muted-foreground">Pedidos de reparo, do aberto ao resolvido.</p>
        </div>
        <Button render={<Link to="/chamados/novo" />}>Abrir chamado</Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={search.status ?? 'all'}
          onValueChange={(value: TicketStatus | 'all') =>
            navigate({
              search: (previous) => ({ ...previous, status: value === 'all' ? undefined : value }),
              replace: true,
            })
          }
        >
          <TabsList>
            <TabsTrigger value="all">Todos {searched.data?.length}</TabsTrigger>
            {TICKET_STATUSES.map((status) => (
              <TabsTrigger key={status} value={status}>
                {STATUSES[status].label}{' '}
                {searched.data?.filter((ticket) => ticket.status === status).length}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          aria-label="Buscar chamado"
          placeholder="Buscar por assunto ou pessoa"
          defaultValue={search.q ?? ''}
          onChange={(event) =>
            navigate({
              search: (previous) => ({ ...previous, q: event.target.value || undefined }),
              replace: true,
            })
          }
          className="max-w-xs"
        />
      </div>

      {tickets.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : tickets.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os chamados</AlertTitle>
          <AlertDescription>
            <Button variant="outline" onClick={() => tickets.refetch()}>
              Tentar de novo
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Results tickets={tickets.data} filtered={Boolean(search.status || search.q)} />
      )}
    </section>
  )
}

function Results({ tickets, filtered }: { tickets: readonly Ticket[]; filtered: boolean }) {
  const table = useTable({
    features,
    columns,
    data: tickets,
    initialState: { pagination: { pageIndex: 0, pageSize: 25 } },
  })

  if (tickets.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            {filtered ? 'Nenhum chamado com esse filtro' : 'Nenhum chamado ainda'}
          </EmptyTitle>
          <EmptyDescription>
            {filtered
              ? 'Mude a situação ou a busca para ver outros chamados.'
              : 'Abra o primeiro quando algo precisar de reparo.'}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {table.getPageCount() > 1 ? (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          Página {table.state.pagination.pageIndex + 1} de {table.getPageCount()}
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Anterior
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Próxima
          </Button>
        </div>
      ) : null}
    </div>
  )
}
