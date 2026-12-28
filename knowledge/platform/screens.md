---
title: The screens
description: The Hub's screens, with one route file per address, the pieces in components/, the data layer on TanStack Query and the build.
packages:
  - "@conexus/web"
  - "@conexus/contracts"
  - "@conexus/client"
code:
  - apps/web/src/routes/
  - apps/web/src/components/
  - apps/web/src/lib/
  - apps/web/src/main.tsx
  - apps/web/vite.config.ts
  - apps/server/src/infra/http/screens.ts
---

# The screens

Where each screen lives, by address and by who sees it, is [screens](../../docs/reference/screens.md).
This page says how the screens are built.

## How it works

### Routes

TanStack Router reads one file per address under
[`apps/web/src/routes/`](../../apps/web/src/routes/), and its Vite plugin writes `routeTree.gen.ts`.
`_public/` holds the screens that need no session; `_app/` checks the session and holds a
[company](../../docs/glossary.md#people-and-access), Configurações, the first entry and the [Central](../../docs/glossary.md#the-product). A route usually loads its main read in its
`loader` ([web W17](../../docs/guides/web.md)); some screens read it themselves. A screen outside
its route file reads parameters through `getRouteApi` ([web W8](../../docs/guides/web.md)).

A company's screens sit under `_app/$company/`, whose word is the company's nickname. Its
`beforeLoad` reads the company by the nickname once and puts its id in the route's context, where
the screens read it; a Projeto's `$project` (its address name) and a connection's `$connection` (its
slug) resolve the same way, in `features/projects/utils/params.ts` and `features/connectors/utils/params.ts`.
A link inside the company leaves the company out and the router keeps the page's own. Every address
by id, `/companies/<id>/...`, opens through `_app/companies/$companyId.tsx`, which goes on to the
nickname's; a Projeto's or a connection's id goes on to its name. The first entry, before the
company has a nickname, is `_app/welcome/$companyId/`. Which first word is a company's, for the
rail's place, is `placeOf` in `config/places.ts`.

`config/places.ts` also declares the rail's sections and each section's places, each with a
status: `live` (reached at its address), `link` (a shortcut to a page of another section, as
Dados' Registro de leituras and Permissões to Configurações) or `planned` with the card that builds
it. `placesFor`, `placeOf` and the palette read only live places; `sectionsFor` gives the rail the
planned sections too, and `panelPlacesFor` gives a panel all three. A section in `PANELS` (Dados
today) has its panel drawn by `components/section-panel.tsx`, which the route lends the counts, the
palette and the body of a place that draws its own: the Catálogo's tree (`data-tree.tsx`) and Consultas' panel, which the route
draws with that same tree as its Tabelas, so that `copies` and `queries` import nothing of each other. A page that fills the sheet
(`staticData.sheet: 'fill'` on the deepest route, as a table's rows, Consultas and a Projeto) gets the frame's edge-to-edge sheet, and its grid reaches the sheet's bottom.

The server keeps no list of these addresses. A `GET` or `HEAD` with no route, outside `/api/` and
`/assets/`, gets the screens' page with 200, and the router says when no screen answers the address
([security S48](../../docs/guides/security.md)).

### Folders

| Folder | What it holds |
| --- | --- |
| `routes/` | Who enters, what loads, which screen opens |
| `features/<subject>/` | One folder per subject: screens and `queries.ts`, imported file by file |
| `components/` | Pieces with no subject: shadcn primitives in `ui/`, frames in `layouts/`, composed pieces beside them |
| `lib/` | The call to the [Hub](../../docs/glossary.md#the-product), the cache, the attempt key, dates, theme |
| `brand/` | Tokens, fonts, mark |

[Web W1 and W4 to W6](../../docs/guides/web.md) say who may import whom. A route imports any subject; a subject imports only the ones [`.dependency-cruiser-web-subjects.cjs`](../../.dependency-cruiser-web-subjects.cjs) lists for it.

### Pieces

The pieces in [`components/`](../../apps/web/src/components/) are Conexus's shadcn pieces on Base UI
and the brand tokens; only [`components/ui/`](../../apps/web/src/components/ui/) imports Base UI. `main.tsx` mounts Base UI's `CSPProvider` with `disableStyleElements`, because the server's
policy allows no injected style. `components/states.tsx` holds the loading, empty, failure and not-found
states. `components/changed-notice.tsx` holds the notice of a write refused because what the person
saw changed: `ChangedNotice`, and `SeenNotice`, which also scrolls it into view as it appears. Its button
reads again what is behind first. A "not there" answer counts as what stands only for the reads the
screen names in `left`, those of a table that moved or left; any other holds the screen and says so.

A lake table's folder is the start of its name, joined by `__`. The web reads and writes that name
only in [`lib/lake-folders.ts`](../../apps/web/src/lib/lake-folders.ts), which every subject
that shows a folder imports. The folder open in Dados is a value of the address, written by
[`lib/data-search.ts`](../../apps/web/src/lib/data-search.ts). A table's page builds its path
through the folders with `components/folder-links.tsx`, shows its whole SQL name with copy with
`components/sql-name.tsx`, and links Settings › Acessos at a layer, a folder or a table with
`components/access-link.tsx`, whose address names the layer by the lake's word (`silver`). On a phone a table's header keeps its actions in one
line: the main one with its words, the others as their icon (the button's `phoneIcon`), so the rows
come first. `components/side-panel.tsx` docks the panel beside a page, or draws it as a
sheet below 1024 px; Escape closes either one, and the docked one gives focus back to where it was
outside the panel.

The entry screens (sign-in, password, invitation, connection link, no company) sit in
`components/layouts/auth-layout.tsx`, which holds one piece of art behind the form
(`components/layouts/entry/`). A screen tells it what to show with `useEntryArt`; the column's title
and the states of `components/states.tsx` then draw no `main` or wordmark of their own. The art is
loaded after the first paint and drawn with WebGL2; without a video card, or when frames fall behind,
a ready image of the same state stands in.

### Data

[`lib/hub.ts`](../../apps/web/src/lib/hub.ts) is the one way to the Hub's [operations](../../docs/glossary.md#code);
sign-in goes through the Better Auth client in
[`lib/auth-client.ts`](../../apps/web/src/lib/auth-client.ts). `hubQuery` and
`hubMutation` take an operation: the query key comes from its id and input, so no screen writes a
key. [`lib/cache.ts`](../../apps/web/src/lib/cache.ts) builds the one `QueryClient`:

- After a write, every query is stale, unless the write's `meta` says `keepCache`.
- A failed read is shown and not retried.
- A paged list whose page token in the address is refused drops it and reads the first page
  (`readOrFirstPage`).
- A `SESSION_REQUIRED` answer on any call drops the cache and goes to `/login`, keeping the address
  to return to.

A read that follows a run repeats every 5 s while a run is open; those that use `follow-run.ts`
also repeat for 30 s after the person's own request ([`follow-run.ts`](../../apps/web/src/lib/follow-run.ts)).
The open table page of a Prata or Ouro table repeats while its read says a treatment run is open
(`treating`), so a person who does not read the treatments sees it end too.

[`lib/i18n.ts`](../../apps/web/src/lib/i18n.ts) exports `textOf` for connector texts
that already arrive in both languages. It picks `en` in an English screen and `pt-BR` otherwise.
The surrounding interface copy still comes from the translation catalogs via `t`.
A Portuguese sentence that puts an article before a source's name asks for it as a format
(`{{system, de}}`), so it agrees with the name; the words and the feminine names are in
[`locales/articles.ts`](../../apps/web/src/locales/articles.ts).

### Build

`pnpm --filter @conexus/web run build` writes `apps/web/dist`, which the server serves. No asset is inlined
as a `data:` URI, and Zod is set to `jitless` before any
schema exists.

## Where it lives

| What | Code |
| --- | --- |
| The router, the cache and the providers | [`main.tsx`](../../apps/web/src/main.tsx) |
| Routes | [`apps/web/src/routes/`](../../apps/web/src/routes/) |
| Pieces | [`apps/web/src/components/`](../../apps/web/src/components/); the showcase is `apps/web/pieces.html` |
| The data layer | [`apps/web/src/lib/`](../../apps/web/src/lib/) |

## What exists today

The screens are in [screens](../../docs/reference/screens.md). Unit tests run with Vitest; layout and
sweep tests drive a real browser.

## How to change it

Start a new piece from the one in `components/` that does the same. A new screen adds its route file and its
line in [screens](../../docs/reference/screens.md).

## Decisions and rules

- Conexus's own visual pieces: [0033](../../docs/decisions/platform/0033-own-visual-pieces.md).
- React and Vite: [0002](../../docs/decisions/platform/0002-typescript-node-24-run-directly.md). Vitest for screen files: [0034](../../docs/decisions/platform/0034-vitest-for-screen-files.md).
- The screens' rules: [web guide](../../docs/guides/web.md); appearance: [design guide](../../docs/guides/design.md).
