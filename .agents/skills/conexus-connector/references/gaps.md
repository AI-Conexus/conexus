# Known gaps

What the kit lacks for the next connectors the founder listed on 2026-11-23 (HubSpot, TOTVS, Gmail
with Calendar, Outlook mail and calendar, Google Drive, SharePoint, NF-e, Sicoob). Each piece enters
with the first connector that needs it, on that connector's card, in the kit, named for no provider.
The class, the session, the generated skill and the table
declaration ([lake](lake.md)) they build on are on `main`. The source is the study of the nine connectors by class
(sections 3 and 4) and the kit audit of 2026-11-24. References are at the commits [kit](../../../../docs/explanation/connectors/kit.md)
names; Airbyte paths are under airbyte-integrations/connectors/.

## The pieces K1 to K8

| # | Piece | First need | The kit today | Reference | Verdict | Where it gets built |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | Separate fixed origins for the API and the login | Google, Microsoft | Built: more fixed API origins (`origins`), each named by a request in `to` (`request.ts`). The login's addresses are apart (`authorize.url`, `token.origin`) | Nango keeps `token_url` and `authorization_url` apart from `base_url` (packages/providers/providers.yaml:16185-16200); Airbyte's Gmail manifest has its own refresh address (source-gmail/manifest.yaml:381) | embrulhado: the list stays fixed and checked (S36) | built with [#1876](https://github.com/AI-Conexus/conexus/issues/1876) |
| K2 | One login app for several connectors | Google (Gmail with Calendar, Drive), Microsoft (three) | One app per connector, from the apps file (0057) | Nango's `alias: google` and `alias: microsoft` (providers.yaml:16219, :4485) | nativo of the reference | the same card as K1 |
| K3 | A connection that belongs to one person | Gmail with Calendar, Outlook | A connection is the company's | Copilot, Databricks per-user, Gemini with the user's credential | embrulhado, if the founder chooses it | needs the founder's word (study, question 1) |
| K4 | Columns discovered in a paged read | HubSpot, a spreadsheet, a SharePoint list, TOTVS | Discovery reads columns for a `TABLE` source and for a table of the account (`tables.account`); a paged read a connector declares still declares its columns | Airbyte `DynamicSchemaLoader` (source-google-sheets/manifest.yaml:63); Nekt `extra_fields` (NK:177778) | nativo of the reference | [#1700](https://github.com/AI-Conexus/conexus/issues/1700) |
| K5 | An origin the company types, with a user and password login | TOTVS | Fixed origin; pasted fields only | Nango `${connectionConfig.subdomain}` (providers.yaml:290-291); Airbyte `config['domain']` (source-freshdesk/manifest.yaml:1280); Nekt, the company's HTTPS address and the user and password sent on every request (NK:177705, NK:177726) | remendo de segurança | needs the founder's word (study, question 4) |
| K6 | The company's digital certificate (mTLS) | NF-e, Sicoob | None | Nango `require_client_certificate` (providers.yaml:757-775); Nekt `.pfx` and password (NK:35615-35623) | embrulhado, if the founder accepts keeping the certificate | needs the founder's word (study, question 5) |
| K7 | SOAP and XML on the wire | NF-e | JSON or form; a non-JSON 2xx becomes `null` | SPED `Tools.php`; PyNFe; Airbyte `XmlDecoder` on answers only (source-workflowmax/manifest.yaml:23) | embrulhado, NF-e only | the NF-e card |
| K8 | A text answer | an exported Docs file in Drive; the NF-e XML | A non-JSON 2xx becomes `null` (`wire.ts`) | Airbyte's Drive download | embrulhado | the first Drive or NF-e card |

The connector factory is a way of working, not a kit piece: an agent writes the kit folder from the
system's documentation, and tools check it ([factory](factory.md)). Its `live` tool is not built.

## Other gaps the audit found

| Gap | What happens | Where it gets built |
| --- | --- | --- |
| Copying the data of a `longLived` login to the lake | `oauth2Code` refuses it as `SHAREABLE`: the access key renews itself, and 0077 hands the copy task the access key so that it cannot renew | the first connector that needs a copy, with a decision on 0077 |
| A refusal whose `error` is an object (Meta's `{ error: { code } }`) | The login's `refusals` match a string `error` only, so a revoked long key is read as `UNREADABLE` at renewal; it asks to connect again at its end or when an API call answers 401 | [#1682](https://github.com/AI-Conexus/conexus/issues/1682) |
| Paging by page number | dlt has `PageNumberPaginator` (:265); the kit does not | the first connector that needs it |
| A retry of a passing 5xx on a live call | The copy task retries a page up to 5 times (`apps/extraction/tap/src/pass.ts`); the executor returns `UNREACHABLE` with no new attempt | no card yet |
| Copying an exclusive credential | No exclusive credential copies to the lake until the task can ask the Hub to renew | [#1672](https://github.com/AI-Conexus/conexus/issues/1672), milestone P1 |
| The session by `credentialClass` | The lake copy and the conformance read it; the Hub picks the live session by login kind | no card yet |
| A reader for `callLimit`, a call budget and the provider's own wait | `callLimit` is declared and checked, read by nothing since the old engine left | [#2226](https://github.com/AI-Conexus/conexus/issues/2226), a unit of the Gmail card [#1670](https://github.com/AI-Conexus/conexus/issues/1670), named for no provider |
| Fiscal tables with no change column | The native log covers 89 tables and keeps 7 days (`conexus-a0-alteracao-fiscais`) | no card yet |
| The key comparison and the engine acting on a delete mark | Each table declares how its deleted rows leave; a row leaves only through a whole pass, a reread month or a removal list, and a `MARKED` row stays ([sync strategies](sync-strategies.md)) | [#1961](https://github.com/AI-Conexus/conexus/issues/1961) |
| A list that answers only keys, read again by a detail per key | An `OPERATION` table takes the list's rows as they come | [#2224](https://github.com/AI-Conexus/conexus/issues/2224), a unit of [#1670](https://github.com/AI-Conexus/conexus/issues/1670), named for no provider |
| Windows by interval for a first read | A first read pages through the whole list from its start | [#2225](https://github.com/AI-Conexus/conexus/issues/2225), a unit of [#1670](https://github.com/AI-Conexus/conexus/issues/1670), named for no provider |
| A table the kit does not declare, chosen in the dictionary | Only declared tables are copied | [#1700](https://github.com/AI-Conexus/conexus/issues/1700) |
| Reading by number | A table is read by change date, by month or whole | [#1955](https://github.com/AI-Conexus/conexus/issues/1955) |
| One reader of an exact number back to a number | `Decimal` in `mercado-livre/operations/route.ts` and `Num` in `sankhya/search.ts` do the same thing | the kit, beside `parseExact`, with the next `EXACT` connector |

## Stays out

The file download and the original in the file store, e-mail cursors (`deltaLink`, `historyId`:
the Gmail card [#1670](https://github.com/AI-Conexus/conexus/issues/1670) copies messages and labels by windows and change dates instead),
and a login by pasted token (the founder asked for "sem colar chave").
