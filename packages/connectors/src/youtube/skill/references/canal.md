# Channel

Written from developers.google.com/youtube/v3 and developers.google.com/youtube/analytics/reference/reports/query.

- The channels and the videos page by cursor: while `temMais` is true, ask again with `cursor` set to `seguinte`. A page holds up to 50.
- The performance read pages by `offset`: ask the next page with `offset` plus the rows received. A page holds up to 1,000 rows, and `limit` does not make it smaller.
- Days are in Pacific time. With no `inicio` and `fim` it covers 480 days. The last days may not be there yet.
- `duracao_media` is in seconds and `minutos_assistidos` in minutes.
- A video made private or taken down may have no `publicado_em`.
- Views, likes and comments of each video are not read.
