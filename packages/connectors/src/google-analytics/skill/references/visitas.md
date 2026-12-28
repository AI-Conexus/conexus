# Site visits

Written from developers.google.com/analytics/devguides/reporting/data/v1.

- A report pages by `offset`: ask the next page with `offset` plus the rows received, while `temMais` is true. A page holds up to 1,000 rows, and `limit` does not make it smaller. `total` counts every row.
- Days are in the property's own time zone. With no `inicio` and `fim`, the overview and the channels cover 480 days and the pages cover 90, up to yesterday. The last days may still grow: Google can take days to process them.
- A day with no visit has no row.
- A page is a path, with no domain and no query string. `(not set)` means Google recorded no value.
- Users of different days or channels do not add up to the users of the period: one person counts in each.
