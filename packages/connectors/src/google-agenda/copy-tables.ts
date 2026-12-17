import type { DeclaredColumn, LocalizedText, TableColumnType } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'

function column(
  name: string,
  type: TableColumnType,
  path: string,
  description: LocalizedText,
): DeclaredColumn {
  return { name, type, path, description }
}

export const tables = defineTables({
  declared: [
    {
      name: 'eventos',
      label: { 'pt-BR': 'Eventos', en: 'Events' },
      description: {
        'pt-BR':
          'Cada evento da agenda principal, cancelados inclusive. Um evento que se repete é uma linha, e cada data dele que foi mudada ou cancelada é outra.',
        en: 'Each event of the primary calendar, cancelled ones included. A recurring event is one row, and each of its dates that was changed or cancelled is another.',
      },
      group: 'eventos',
      source: { kind: 'OPERATION', operation: 'eventos', input: {} },
      key: ['id'],
      // `registry`: the point is when the event last changed, so a start date has no meaning here.
      mode: { kind: 'CHANGED', column: 'updated', registry: true },
      // read with showDeleted: a cancelled event comes back with its status, and stays in the lake
      deletes: { kind: 'MARKED', column: 'status' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          column('id', 'text', 'id', {
            'pt-BR': 'O id do evento no Google',
            en: 'The event id on Google',
          }),
          column('status', 'text', 'status', {
            'pt-BR': 'A situação: confirmed, tentative ou cancelled',
            en: 'The status: confirmed, tentative or cancelled',
          }),
          column('summary', 'text', 'summary', { 'pt-BR': 'O título', en: 'The title' }),
          column('location', 'text', 'location', { 'pt-BR': 'O local', en: 'The location' }),
          column('event_type', 'text', 'eventType', {
            'pt-BR': 'O tipo do evento',
            en: 'The event type',
          }),
          column('recurring_event_id', 'text', 'recurringEventId', {
            'pt-BR': 'O id da série desta data',
            en: 'The id of the series this date belongs to',
          }),
          column('start_at', 'timestamp', 'start.dateTime', {
            'pt-BR': 'O início, em UTC',
            en: 'The start, in UTC',
          }),
          column('start_date', 'date', 'start.date', {
            'pt-BR': 'O primeiro dia do evento de dia inteiro',
            en: 'The first day of an all-day event',
          }),
          column('start_time_zone', 'text', 'start.timeZone', {
            'pt-BR': 'O fuso do início',
            en: 'The time zone of the start',
          }),
          column('end_at', 'timestamp', 'end.dateTime', {
            'pt-BR': 'O fim, em UTC',
            en: 'The end, in UTC',
          }),
          column('end_date', 'date', 'end.date', {
            'pt-BR': 'O dia seguinte ao último do evento de dia inteiro',
            en: 'The day after the last day of an all-day event',
          }),
          column('original_start_at', 'timestamp', 'originalStartTime.dateTime', {
            'pt-BR': 'O início que esta data da série tinha, em UTC',
            en: 'The start this date of the series had, in UTC',
          }),
          column('original_start_date', 'date', 'originalStartTime.date', {
            'pt-BR': 'O dia que esta data da série de dia inteiro tinha',
            en: 'The day this date of an all-day series had',
          }),
          column('transparency', 'text', 'transparency', {
            'pt-BR': 'Se ocupa o horário; vazio é opaque',
            en: 'Whether it takes up the time slot; empty means opaque',
          }),
          column('visibility', 'text', 'visibility', {
            'pt-BR': 'Quem vê o evento; vazio é default',
            en: 'Who sees the event; empty means default',
          }),
          column('recurrence', 'json', 'recurrence', {
            'pt-BR': 'A regra de repetição da série',
            en: 'The recurrence rule of the series',
          }),
          column('created', 'timestamp', 'created', {
            'pt-BR': 'A criação, em UTC',
            en: 'The creation, in UTC',
          }),
          column('updated', 'timestamp', 'updated', {
            'pt-BR': 'A última alteração, em UTC',
            en: 'The last change, in UTC',
          }),
        ],
      },
    },
  ],
})
