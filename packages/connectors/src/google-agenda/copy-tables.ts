import type { DeclaredColumn, TableColumnType } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'

function column(
  name: string,
  type: TableColumnType,
  path: string,
  description: string,
): DeclaredColumn {
  return { name, type, path, description }
}

export const tables = defineTables({
  declared: [
    {
      name: 'eventos',
      label: 'Eventos',
      description:
        'Cada evento da agenda principal, cancelados inclusive. Um evento que se repete é uma linha, e cada data dele que foi mudada ou cancelada é outra.',
      group: 'eventos',
      source: { kind: 'OPERATION', operation: 'eventos', input: {} },
      key: ['id'],
      // `registry`: the point is when the event last changed, so a start date has no meaning here.
      mode: { kind: 'CHANGED', column: 'updated', registry: true },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          column('id', 'text', 'id', 'O id do evento no Google'),
          column('status', 'text', 'status', 'A situação: confirmed, tentative ou cancelled'),
          column('summary', 'text', 'summary', 'O título'),
          column('location', 'text', 'location', 'O local'),
          column('event_type', 'text', 'eventType', 'O tipo do evento'),
          column('recurring_event_id', 'text', 'recurringEventId', 'O id da série desta data'),
          column('start_at', 'timestamp', 'start.dateTime', 'O início, em UTC'),
          column('start_date', 'date', 'start.date', 'O primeiro dia do evento de dia inteiro'),
          column('start_time_zone', 'text', 'start.timeZone', 'O fuso do início'),
          column('end_at', 'timestamp', 'end.dateTime', 'O fim, em UTC'),
          column(
            'end_date',
            'date',
            'end.date',
            'O dia seguinte ao último do evento de dia inteiro',
          ),
          column(
            'original_start_at',
            'timestamp',
            'originalStartTime.dateTime',
            'O início que esta data da série tinha, em UTC',
          ),
          column(
            'original_start_date',
            'date',
            'originalStartTime.date',
            'O dia que esta data da série de dia inteiro tinha',
          ),
          column('transparency', 'text', 'transparency', 'Se ocupa o horário; vazio é opaque'),
          column('visibility', 'text', 'visibility', 'Quem vê o evento; vazio é default'),
          column('recurrence', 'json', 'recurrence', 'A regra de repetição da série'),
          column('created', 'timestamp', 'created', 'A criação, em UTC'),
          column('updated', 'timestamp', 'updated', 'A última alteração, em UTC'),
        ],
      },
    },
  ],
})
