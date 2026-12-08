# Eventos

`eventos` lists the events of the main calendar. It takes `maxResults` (up to 2500 a page), `pageToken` (the cursor of the next page) and `updatedMin` (an instant with its offset).

## Dates

- An event with a time carries `start.dateTime` and `end.dateTime`, each with its offset, and may carry `timeZone`.
- An all-day event carries `start.date` and `end.date` instead. `end.date` is the day after the last one: an event on one day only starts on it and ends on the next.

## Busy and private

- `transparency` is `transparent` when the event does not block time. Absent means `opaque`: it does.
- `visibility` is `public`, `private` or `confidential`. Absent means `default`.

## Repetition

- A repeating event is one row, with its rule in `recurrence`. Its dates are not listed one by one.
- A date of the series that was moved or cancelled is a row of its own, with `recurringEventId` (the series) and `originalStartTime` (the date it replaces).
- So the list does not answer "what happens next week" by itself: a series is read from its rule, then corrected by the rows of its changed dates.

## Cancelled and changed

- A deleted event still comes, with `status: "cancelled"`. Google promises only its `id`; one deleted a moment ago still carried its title and dates.
- `updatedMin` brings only what changed since that instant or exactly at it, deletions included. Google refuses an instant too far in the past (about a month) with a 410: read again without `updatedMin`.

## The order and the filters

The list takes no date range, no search and no order. To answer about a period, read the pages and filter by the dates.
