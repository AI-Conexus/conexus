# @conexus/web

The Hub's screens: React, Vite, TanStack Router and Query. `src/` holds `main.tsx`, the generated `routeTree.gen.ts` and the folders `routes/`, `hub/<subject>/` (with `api/`, `components/`, `hooks/`, `utils/` as needed), `components/ui/` (shadcn primitives), `components/` (pieces), `locales/` (the `pt-BR` and `en` catalogs), `platform/` and `brand/` (web W1). Card #2044 moves today's `harness/`, `ui/` and `public.ts` there. Screens follow [DESIGN.md](../../DESIGN.md) and [the design guide](../../docs/guides/design.md); a new piece starts from the one in `components/` that already does the same.

Entry: `src/main.tsx`; the showcase of pieces is `pieces.html`. `routeTree.gen.ts` is generated: never edit it.

Test: `pnpm run check:local apps/web/<file>`. Unit tests are Vitest (`pnpm --filter @conexus/web run test:unit`); `*.layout.test.ts` and `sweep*.ts` drive a real browser through the states of a screen.

Never: import a subject or a route from `components/`, `platform/` or `brand/` (W5, W13); import another subject unless the pair is on its allowed list (W4); write a visible text outside the i18n catalogs (W37); add a folder to `src/` that W1 does not list (the `web-tree-shape` rule fails).
