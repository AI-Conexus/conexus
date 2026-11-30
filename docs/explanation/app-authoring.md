# App authoring

`packages/app-authoring` (`@conexus/app-authoring`) is what an agent, or a person, writes an app
with. The package's only door is its `"."` export, which gives the folders an agent reads from disk
(`packages/app-authoring/src/index.ts`). The SDK the app's code imports is another package
([the app package](app-package.md)).

## The starter

`packages/app-authoring/starter/`, `starterDir` in the door, is a plain Vite project: React 19,
TanStack Router and Query, Tailwind, a shadcn-style kit on Base UI under `src/components/ui/`,
Recharts and TanStack Table. It has its own `package.json` and lockfile, outside the workspaces, and
one route, an empty state that says "Este app ainda está vazio". It has no `shared/`, no `server/`
and no generated client. Its recipes are `npm run dev`, `npm run build` and `npm run check`, which
type-checks and builds. The Builder's `publish` runs `npm run build` and uploads `dist/`.

Two details exist for the content security policy: `main.tsx` tells Base UI not to write style
elements, and `vite.config.ts` sets `assetsInlineLimit: 0` because the policy allows no `data:`
address. Chart colors are set on the container's `style`, in `components/ui/chart.tsx`.
