# Google Search

Written from developers.google.com/webmaster-tools/v1/searchanalytics/query.

- A report pages by `offset`: ask the next page with `offset` plus the rows received, while `temMais` is true. A page holds up to 1,000 rows, and `limit` does not make it smaller.
- Days are in Pacific time and only final data is read, so the last two or three days are not there yet.
- With no `inicio` and `fim`, the report by day covers 480 days, and the reports of searches and pages cover 90.
- Google returns the top rows only: the clicks of the searches or pages listed add up to less than the clicks of the day.
- `ctr` goes from 0 to 1. `posicao` is the average position, and a smaller number is better.
- A page address comes without its query string; `variante` is a short code that keeps two such addresses apart. Add their rows to see one page.
