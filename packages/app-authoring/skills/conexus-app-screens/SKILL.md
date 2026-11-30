---
name: conexus-app-screens
description: How an app's screens look and are built on the Conexus starter. Covers the three forms of an app (page, panel, system), how a screen is designed and composed, the shell, list, record, dashboard and form patterns with complete example pages, sample data read through TanStack Query, Table v9, forms, pt-BR formats, charts, the platform limits and the words on screen. Use before you design or build any screen, including when a plan describes its screens.
---

# App screens

Every Conexus app looks like one family of company tools. The look comes from the starter, so you never invent a palette, a typeface or a radius. The design is yours and comes from the person's work: what they must see first, how a record moves and what needs attention.

## The three forms

The starter has one route, `/`, with "Este app ainda está vazio". Pick the smallest form that does the request. A later change can grow it.

- **Page.** One screen of content, such as a price table or a notice. Replace only the home screen, as `references/page.tsx` does, and keep the starter's router.
- **Panel.** One screen of numbers, a chart and the table that explains them. `references/panel.tsx` is the router: the starter's frame without a sidebar, opening on `references/dashboard.tsx`.
- **System.** Several screens people work in. `references/shell.tsx` is the router, with the kit's `Sidebar`, sections named in the person's words, and the patterns below.

## Designing a screen

1. Name who opens the screen, at what moment, and what they decide or do there. The work's own objects and words, such as a repair request or a visit, are where the choices come from.
2. Open with what that work turns on: the records waiting on this person, today's visits, what is late. The first screen answers why the person opened the app.
3. Before code, write the screen in a few lines: what sits at the top, what needs attention, and the work itself. Check it against the plan's part for the person, and revise any part that reads like what you would produce for any app.
4. After building, open the screen in the browser and read it as the person will.

## Composing a page

- The top says where the person is and what they can do: the `h1`, one line on what the page is for when the name does not say it, and the primary action.
- Then what needs attention, such as counts by status that filter the list. A count of zero says so.
- Then the work itself: the list, the record or the chart.

## Patterns

Each file in `references/` is a complete file that type-checks against the starter, and its first line names where it goes in the app. Read the ones your screen needs and follow their structure. The fields and words are an example: yours come from the plan.

- **Shell.** `references/shell.tsx`, the system's router, with every route and the first screen at `/`.
- **Data.** `references/tickets.ts`, the module that holds the sample data.
- **Statuses.** `references/ticket-status.tsx`, the one place for the words of each status.
- **List.** `references/list.tsx`: status tabs with counts, search, a table with sort and pagination, a link to each record, and empty text that tells "none yet" from "none match".
- **Record.** `references/record.tsx`: one record, its status change as a form, and its history.
- **Form.** `references/form.tsx`: one column, labels above inputs, errors under them and a button that names the action. Group a long form with `FieldSet`. A very short one can sit in a `Dialog`.
- **Dashboard.** `references/dashboard.tsx`, a lazy route: KPI cards, one chart, then the table that explains the numbers. Lead with what the person decides on.

## Data

An app saves nothing: it has no server, so never build one. Keep each kind of record in one typed module under `src/data/`, with async functions the screens call, as `references/tickets.ts` does. A server later changes only those functions, so a screen never reads the sample arrays itself.

- The sample data is invented. Never put a real person's or the company's data in it.
- A write changes the module's memory, which a reload clears. Say so on the screen where the person writes, and never use browser storage to look like saving.
- Read with `useQuery`. The key is the function's name and its input, and the input is the whole cache identity. Do not copy the result into `useState`.
- Write with `useMutation`. On success, invalidate every query the write changes, which covers every filter already cached.
- Every part that reads data shows four states: loading (`Skeleton`), error (`Alert` with a button that tries again), empty (`Empty` that says what to do next) and data.

## Code

- Routes are code routes in one router file. Paths use the person's word in Portuguese, such as `/chamados`. Link with `Link` from `@tanstack/react-router`, never a plain `<a href>`. A record route such as `/chamados/$id` reads its id with `getRouteApi('/chamados/$id').useParams()`. Filters and search text live in search params, checked with `validateSearch` where the route is declared.
- Forms use `useForm` with `zodResolver` from `@hookform/resolvers/zod` and the data module's Zod schema. Register inputs with `form.register`, with `{ valueAsNumber: true }` for a number. A `Select`, radio group or checkbox goes through `Controller`. Disable the submit button while the mutation runs, show a sentence when it fails, and confirm success with `toast.add({ title, type: 'success' })`.
- The table library is TanStack Table v9, and `npm run check` rejects the v8 API that models know. Use `useTable`. Declare each feature and row model in `tableFeatures`, because sorting, filtering and pagination do nothing until you register them. Render with `table.FlexRender` and read `table.state`. Keep `features` and `columns` at module scope, and never pass a new `?? []` as `data`. TanStack's own rules are in `node_modules/@tanstack/react-table/skills/`.
- `src/lib/format.ts` prints money, numbers, percentages and dates for pt-BR from a number or decimal text. Use it instead of `toLocaleString`, and add to it. For relative time use `date-fns` with `ptBR`.
- A chart uses Recharts through the kit's `chart` component, only in a lazy screen so the first one never carries it. Bars compare categories, lying down when labels are long. A line shows change over time. One number is a KPI card. A pie shows parts of a whole only with few parts. Two measures with different units are two charts. Color comes from `--chart-1` to `--chart-5`, as the dashboard does, and color never carries meaning alone. Format tooltip values yourself, and show a sentence instead of an empty plot.

## The look

- Look in `src/components/ui/` before you write a component, and compose from what is there.
- Colors, radius and fonts come only from the tokens in `src/styles.css`, through classes such as `bg-background`, `text-muted-foreground` and `rounded-md`. Never write a color value or a palette class in a component. A missing color is a new token, in both themes.
- Change the accent only when the person asks, in both themes, and keep text on it readable.
- The kit sits on Base UI, not Radix. There is no `asChild`: pass `render`, as in `<Button render={<Link to="/chamados/novo" />}>`. `Select` takes an `items` array of `{ label, value }`.
- Prefer the libraries the starter already has. When the work truly needs another, add it with an exact version and say why in the plan.

## Platform limits

A published app runs under a policy that allows only its own origin. The dev server does not apply it, so keep these as you write.

- No `<style>` element, no `dangerouslySetInnerHTML` with CSS and no `style` attribute in `index.html`. React's `style` prop is allowed.
- No external font, CDN script, remote image or `@import url(...)`. Import images from under `src/`. Icons come from `lucide-react`.
- `src/main.tsx` wraps the app in Base UI's `CSPProvider disableStyleElements`, and imports `src/lib/zod.ts` first, which keeps Zod from using `eval`. Keep both.
- The kit's `chart` sets colors on the container's `style`. shadcn's original `ChartStyle` writes a `<style>` element, so do not restore it.

## Words and quality

- Write for the person, in their request's words. They handle "chamados", not "registros".
- A button says what happens, and the action keeps its name: "Abrir chamado" produces "Chamado aberto".
- A failure or an empty screen says what happened and what to do next, with no code and no apology.
- Use plain verbs and sentence case. Dates read `dd/mm/aaaa` and money `R$ 1.234,56`.
- The app works at phone width: the sidebar collapses and a wide table sits in an `overflow-x-auto` wrapper.
- Keyboard focus stays visible, every input has a label, each screen has one `h1`, text has readable contrast and motion respects `motion-reduce:`.

## Sources and license

"Designing a screen" and "Words and quality" adapt passages of `skills/frontend-design/SKILL.md`, and the platform limits adapt one line of `skills/web-artifacts-builder/SKILL.md`, both from https://github.com/anthropics/skills, licensed under the Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Changed: cut down to internal business tools, with Portuguese examples, and the aim of a distinctive identity replaced by the starter's look.
