# The source type, and the example that works

Before any code, classify the source here, then find the example our connectors already run for
each piece it needs. A row marked "not built" means stop and ask (part 3): no connector code is
written for it outside the card that owns it. The paths follow the study's three ways (CF4 §4 of
the Connector Foundation study,
[conexus-notes PR 52](https://github.com/AI-Conexus/conexus-notes/pull/52) at `b72ac2b6`) and
[0071](../../../../docs/decisions/connectors/0071-connectors-kit-live-copies-singer.md), which
reopens "when a client asks for a database source".

## 1. The source type

| Way | In `main` | Example and its test | Owner of what is missing |
| --- | --- | --- | --- |
| HTTP, live: an operation the agent or an app calls | Built | `mercado-livre/operations/vendas.ts#pedidos` (a list paged by `OFFSET`), `sankhya/door.ts#sankhyaDoor` (a read door), `sankhya/operations/vendas.ts#lancarPedido` (a write); `mercado-livre/mercado-livre.test.ts` | None |
| HTTP, to the lake by query (`TABLE`) | Built | `sankhya/copy-tables.ts#sankhyaTables`, `sankhya/copy-reads.ts#lerTabela`; `sankhya/copy-tables.test.ts` | None |
| HTTP, to the lake by paged read (`OPERATION`) | Built | `hubspot/definition.ts#hubspot` (a `FULL` table of a paged read), `google-agenda/copy-tables.ts#tables` (a `CHANGED` registry table); `packages/connectors/src/tables.test.ts`, `google-agenda/google-agenda.test.ts` | Discovered columns: [#1700](https://github.com/AI-Conexus/conexus/issues/1700) (K4 in [gaps](gaps.md)) |
| Spreadsheets by an HTTP API (Google Sheets, Excel lists) | Built: a table a tab of the account (`tables.account`); header and cells by the kit's `grid.ts` | `google-drive/definition.ts#googleDrive`; `google-drive/google-drive.test.ts` | Not proved on a real account, and the Hub does not list an account's tables yet ([#1876](https://github.com/AI-Conexus/conexus/issues/1876)); Excel in SharePoint is [#2247](https://github.com/AI-Conexus/conexus/issues/2247) |
| Files as bytes by an HTTP API (CSV or Excel kept in a drive, SharePoint) | Not built | None | [#2247](https://github.com/AI-Conexus/conexus/issues/2247), [#2244](https://github.com/AI-Conexus/conexus/issues/2244), [#2180](https://github.com/AI-Conexus/conexus/issues/2180); a text answer is K8. Stop and ask |
| A database reached directly | Not built | None | The database family, [#2277](https://github.com/AI-Conexus/conexus/issues/2277), as 0071's "Reopens when" asks. Stop and ask |
| Documents (the original kept, the Conhecimento) | Not built | None | [#1683](https://github.com/AI-Conexus/conexus/issues/1683), [0082](../../../../docs/decisions/lakehouse/0082-the-lake-holds-tables-and-files.md). Stop and ask |

`TABLE` is the provider's own query door, never a database driver: the Sankhya's tables are read
through its gateway's SQL service over HTTP (`sankhya/copy-reads.ts`), with the login and limits of
any other operation. A source with both doors, as TOTVS
([#1875](https://github.com/AI-Conexus/conexus/issues/1875)), follows its REST API through the kit;
through its database, it belongs to the database family.

## 2. From a need to our example

Open the file and copy its shape, not its provider's facts.

| Need | Our example | Its test |
| --- | --- | --- |
| A login by pasted fields | `sankhya/definition.ts#sankhya` (`clientCredentials`) | `sankhya/sankhya.test.ts` |
| An OAuth login | `mercado-livre/definition.ts#mercadoLivre`, `google-agenda/definition.ts#googleAgenda` | `mercado-livre/mercado-livre.test.ts`, `google-agenda/google-agenda.test.ts` |
| An OAuth login with no refresh token: the short key traded for a long one that renews itself (`longLived`, Meta) | `connector-sdk/src/test-connector-key.ts` | `connector-sdk/src/oauth.test.ts`, `apps/server/src/modules/connectors/connections-long-key.test.ts` |
| A list paged by `OFFSET` | `mercado-livre/operations/vendas.ts#pedidos` | `mercado-livre/operations-list.test.ts` |
| A list paged by `CURSOR` | `mercado-livre/operations/anuncios.ts#anuncios` | `mercado-livre/operations-list.test.ts` |
| A list paged by the next page's URL (`LINK`) | `connector-sdk/src/test-connector-link.ts` | `connector-sdk/src/link.test.ts` |
| A write | `sankhya/operations/vendas.ts#lancarPedido` | `sankhya/operations.test.ts` |
| A read door, for a company's own tables | `sankhya/door.ts#sankhyaDoor` | `sankhya/operations.test.ts` |
| Exact numbers | `mercado-livre/definition.ts#mercadoLivre` (`numbers: 'EXACT'`) | `connector-sdk/src/exact-json.test.ts` (the parse) |
| A recording and its double | `mercado-livre/recordings.ts`, `mercado-livre/fake.ts` | `mercado-livre/fake.test.ts` |
| A table of a source table, discovered | `sankhya/copy-tables.ts#sankhyaTables` | `sankhya/copy-tables.test.ts` |
| A table by month | `sankhya/copy-tables-accounting.ts#ACCOUNTING_TABLES` | `sankhya/copy-months.test.ts` |
| A child read | `sankhya/copy-children.ts#ORDER_OF_A_LINKED_NOTE` | `sankhya/copy-children.test.ts` |
| A removal list | `sankhya/copy-tables-removals.ts#REMOVAL_TABLES` | `sankhya/copy-tables-removals.test.ts` |
| A treated table | `notas` in `sankhya/copy-tables.ts#sankhyaTables` | `sankhya/copy-tables-treated.test.ts` |
| Sources the copy cannot read | `sankhya/definition.ts#sankhya` (`served`) | `sankhya/copy-engine.test.ts` |
| A `FULL` table of a paged read | `hubspot/definition.ts#hubspot` | `packages/connectors/src/tables.test.ts` |
| A `CHANGED` table of a paged read | `google-agenda/copy-tables.ts#tables` | `google-agenda/google-agenda.test.ts` |

Each field of a table is in [tables](tables.md). No example yet, so stop and ask:

| Need | Owner |
| --- | --- |
| A list that answers only keys, read by a detail per key | [#2224](https://github.com/AI-Conexus/conexus/issues/2224) |
| Windows by interval for a first read | [#2225](https://github.com/AI-Conexus/conexus/issues/2225) |
| A call budget, the provider's own wait | [#2226](https://github.com/AI-Conexus/conexus/issues/2226) |
| An origin the company types | K5 in [gaps](gaps.md) |
| A digital certificate | K6 in [gaps](gaps.md) |
| SOAP and XML | K7 in [gaps](gaps.md) |
| Paging by page number | "Other gaps" in [gaps](gaps.md) |

## 3. When to stop, and how to ask

Stop, with no more code, when:

- the source is a way marked "not built" above, or needs a piece with no example;
- the system needs a kit piece no card names, such as a second origin or a certificate;
- the class of the credential is unmeasured and something would treat it as shareable;
- a read or write would need the Hub to know a provider fact;
- a recording cannot be made without the founder's access;
- the code does not show what a field or a change does ([tables](tables.md), [changes](changes.md)).

Then open one issue in `AI-Conexus/conexus` with the `next-card` label (the founder's choice,
2026-12-16) and the title "Kit: falta <piece> para <system>". Its body gives:

1. the source type, a row of part 1;
2. the missing piece, named for no provider;
3. the link to the system's documentation page that needs it;
4. what you already tried, with the evidence.

Example: "Kit: falta login por certificado digital para Sicoob". The board keeps it, firstmate finds
it, and the next card that touches the kit takes every `next-card` issue. Report the issue's link to
whoever runs your stage.
