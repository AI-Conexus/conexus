---
description: The rules for how the Hub's screens are organized and written.
---

# Web guide

How the Hub's screens are organized and written. Rules read as the opening of the
[delivery guide](delivery.md) says.

Owners next door: [design](design.md) for appearance, [code](code.md) for imports, boundaries and
errors, [security](security.md) for authority and CSP, [testing](testing.md) for proof.

## 1. The tree

- **W1.** `apps/web/src` **must** have this shape, and subject folders **must** carry the server's
  names, where it has the subject. Page addresses, like file and folder names, **must** be
  English words. [dependency-cruiser; review for
  addresses]

```text
main.tsx          imports {platform,lib}/jitless.ts first, then mounts the router and the cache
routeTree.gen.ts  written by the router plugin; never edited; ignored by Biome and knip
routes/           one file per address: who enters, what loads, which screen opens
  __root.tsx      the router's context, holding the query client; nothing visible
  _public/        route.tsx (the centred column); sign in, accept an invitation, recover a password
  _app/           route.tsx: beforeLoad checks the session; index.tsx opens the last company; the
                  company, Configurações, first entry and Central layouts each draw their frame
{hub,features}/   one folder per subject; inside it api/, components/, hooks/, utils/ as needed
components/       pieces with no subject, composed from components/ui/; layouts/ holds the frames
  ui/             the shadcn primitives on Base UI, where `shadcn add` writes (aliases.ui)
locales/          the i18n catalogs: pt-BR/ and en/, one namespace per subject
{platform,lib}/   jitless.ts, hub.ts (the only fetch), cache, attempt key, failure reader,
                  auth.ts (the Better Auth client), theme, dates
config/           the Hub's places, read by the sidebar, the drawer and the palette; imports no
                  subject and no route
brand/            tokens, fonts, mark
```

The shape follows Bulletproof React's project structure and shadcn's `components.json`
([0088](../decisions/platform/0088-harness-leaves-its-subjects-join-the-hub.md)).

The router plugin owns the generated tree and route tokens. [Code C26](code.md) owns shared
behavior and [testing T6](testing.md) tests beside the owner.

## 2. Walls

- **W4.** A subject **must** import another only when the pair is on its allowed list, which only
  shrinks, and then imports the file directly: no `{public,index}.ts` door. [dependency-cruiser]
- **W5.** `components/`, `{platform,lib}/` and `brand/` **must not** import a subject or a route;
  `components/` **may** import `{platform,lib}/`. [dependency-cruiser]
- **W6.** `routes/` **must** import a subject's files directly. [dependency-cruiser]
- **W8.** A screen **must** read route parameters and data through `getRouteApi`, never by importing
  the route. A piece drawn above the route that owns the parameter, such as the Workbench drawn by
  the Projeto route reading a conversation's id, reads it with `useParams({ strict: false, select })`; `getRouteApi` there would fail on the
  parent route, where the child is absent. [dependency-cruiser, review]

## 3. Calling the Hub

- **W9.** A screen **must** call the Hub only through `{platform,lib}/hub.ts`, which builds the address
  from the operation in `packages/{hub-api,contracts}`, sends cookies same-origin and parses the reply with the
  operation's schema. `{platform,lib}/hub.ts` exports that one `fetch`: a library client that calls the
  Hub, such as Better Auth's, **must** receive it as its fetch, and **must not** keep its own cache
  of a fact TanStack Query holds, so Better Auth's `useSession` is not used. [Biome, review]
- **W10.** Only a subject's `queries.ts` **may** use `hubQuery` and `hubMutation`. [rule to write]
- **W11.** Nobody **may** write a query key; it derives from the operation and its input. [rule to
  write]
- **W12.** Cache updates after writes **should** be centralized in `MutationCache`, retaining the
  current invalidate-all policy with explicit `meta` exceptions and the conversation outside it.
  Failure: saving in one screen leaves another displaying an old version. A loader that decides whether an item exists **must** read
  fresh (`queryClient.query`), never `ensureQueryData`, which returns data a write marked stale. A
  write whose effect appears later (Rodar agora, Ligar) **must** be followed for a bounded time: its
  own re-read can come first, so `refetchInterval` also watches the person's request. [review]
- **W13.** `{platform,lib}/hub.ts` **must not** know a subject. [dependency-cruiser]

One declaration supplies address, schema and query identity. Better Auth's own session atom is a
second owner, so its `useSession` is not a substitute for the shared cache.

## 4. Routes and state

- **W15.** Session entry, expiry and exit **should** be centralized in the frame's `beforeLoad`
  and shared 401 handling, not each screen. Any read/write 401 drops cache and returns to sign-in
  with the return address. After "Sair" or expiry, the approved sign-in page explains which
  happened above the form, then returns after sign-in; there is no separate signed-out page.
  Failure: a mutation's 401 leaves another person's cached data visible.
  [review]
- **W17.** A route **should** load its main read in its `loader`, setting shared pending, error and
  not-found components and explicit pending delays. Failure: a failed loader displays
  "Something went wrong" in English or a blank first second. Native router options serve this. [review]
- **W18.** Shareable list state **should** live in the address, including page and filter. Failure:
  copying a link opens a different page/filter. `validateSearch` cannot choose meaningful filters
  for the product. [review]
- **W28.** After sign-in the session entry **must** be removed from the cache, not only invalidated,
  before `router.invalidate()`; after sign-out the cache **must** be cleared. [review, and a case per
  flow]

## 5. Pieces and forms

- **W21.** Shared visual pieces **should** use the selected native source, adapted once in
  `components/ui/`, not copied into variants per screen: Conexus's own shadcn pieces on Base UI and brand tokens
  [0033]. Read copied code; aliases do not bypass [0003]. Failure: a manual `FieldError` loses the
  alert behavior its native piece already has. [review]
- **W22.** Shared loading/error/empty states and pieces **should** work under the actual CSP,
  including error output: root Base UI `CSPProvider` with `disableStyleElements`, Base UI toast,
  no injected style elements. Fonts remain local to the brand, without a CDN. Failure: sonner
  injects a style element and the browser blocks the notification. Source `noInlineStyles` does
  not inspect vendor DOM; observe uncaught errors and CSP violations in the browser, distinguishing
  expected refusals shown by the screen. [review]
- **W23.** Forms **should** reuse `components/ui/` Form/Field, React Hook Form and the contract's body schema,
  showing refusal on its field or form as appropriate. Sign-in errors stay on the form without
  disclosing which credential failed; 429 has its own status-based sentence. Failure: a message
  without alert semantics gives a screen-reader user no feedback. [review]
- **W24.** Every write that creates something **must** use the attempt key of
  [code C37](code.md): two clicks, one request. [review, a case per form, and one on a real socket]
- **W27.** `{platform,lib}/jitless.ts` **must** set Zod's `jitless` before any schema exists, in the
  chunk that holds Zod. [`{platform,lib}/cache.test.tsx`, `vite.config.test.ts`]
- **W37.** Every visible string, accessible name and placeholder **must** come from the i18n
  catalog, in `pt-BR` and `en`; code, keys and documents are English. Dates and numbers stay
  Brazilian in both until a card adds a format per language. A connector's declared names follow
  it through the kit; lake names never change. Failure: a phrase in a `.tsx` stays Portuguese in
  an English browser. [rule to write: oxlint `react/jsx-no-literals`, #2047; review]

[Design V23](design.md) owns style reuse and the width-token collision; its existing GritQL plugin
stays enabled. [Code C37](code.md) owns attempt identity end to end.

## 6. Information architecture

Where each screen lives. The lines of [screens](../reference/screens.md) say which screen is on which floor.

- **W29.** Every screen **must** live on one floor, and `docs/reference/screens.md` **must** carry
  its line: Entrada (`/login`, `/set-password`, `/invitations/…`, one centred column); Primeira
  entrada (`/welcome/<id>/<step>`, the owner, once); Empresa (`/<nickname>`: Início, its
  conversations with the Assistant and its Projetos); Projeto
  (`/<nickname>/projects/<name>/<tab>`, with its conversations with the Assistant); Configurações
  (`/<nickname>/settings/<section>`); Central (`/operations/…`). A person who only uses an app
  sees only "Seus apps" at `/` and never enters them. [review]
- **W30.** The frame **should** be a 72px rail and a 280px panel the area swaps. The rail opens
  with the Conexus mark, a link to Início, and the company below it; then the sections Início,
  Conversas, Dados, Agentes and Apps, a planned one drawn muted (W36); at the foot, Buscar, Avisos,
  Ajustes and the account, each tile named under its icon. An empty section has no panel. Open, the mark goes to Início and the collapse
  button waits beside it, shown near or by keyboard; collapsed, the expand button takes the mark's
  place and keeps the focus; on touch from 768px, below.
  Ctrl+B collapses, not from a text field; the choice is not kept. A Projeto,
  Configurações and the Central keep the rail and swap the panel; the Central puts its
  plate in the company's place, with Clientes and Estado do Hub. The account menu has
  name, theme, Central for its operator, Sair and "Suas empresas" for a person with two
  companies. The phone drawer has none. [review]
- **W31.** A Projeto **should** open on its Prévia with the latest conversation on the right; a new
  one focuses the composer. The top line holds the tabs Prévia, Código and Alterações, and Versão ▾,
  Abrir app and Publicar on the right. It keeps the rail, Apps current; its panel opens with "Todos
  os projetos" and the Projeto's name with the switcher, the app's state below, in groups:
  Construir; Conversas, Agentes, Automações; Integrações, Dados; Quem usa o app, Sobre. In a Projeto a control
  appears only when its step exists; in the company's rail and panels a planned place follows W36. Sobre's parts, each added by its step:
  Sobre, Versões, Publicação. [review]
- **W36.** The rail's sections and places **must** be declared in `places.ts`, in `config/`, which
  the rail, drawer and palette read through `placesFor`, one permission filter (W34), and so are
  each section's panel (groups, head) and each place's status: a planned place keeps its position,
  muted and inert, with no address, out of the palette and of `placeOf`;
  Configurações' sections stay in their routes. Failure: the search forgets a place the rail has. [Vitest: the places test, review]
- **W32.** Configurações **should** keep the rail, Configurações current, with no "← Voltar". Its panel
  holds a search; the company's group, under its name and by task: Geral, Pessoas e acesso, Modelos
  (Contas da empresa, Padrões da empresa, a collapsed Avançado with Memória observacional) and
  Avisos; then Integrações on its own line, which opens there; then Você (Minha conta, Suas contas
  de modelo, Meus padrões). Owner and administrator change the company's group; a developer or a
  member reads Pessoas. Registro de dados: owner and administrator only, after Papéis. Atividade
  and Uso appear only when a card asks. [review]
- **W33.** An owner's first entry **should** be four steps with progress, "Voltar" and "Sair":
  Sua empresa, Ligue uma conta de modelo, Convide sua equipe, O que vamos construir primeiro? Steps
  two and three are skippable; what was skipped becomes the card "Termine de preparar a empresa" on
  Início, for owner and administrator, until done. An invited member sets a password and lands on
  Início with no steps. Target: add Ligue seus sistemas and a conversation, with Brain item 6. [review]
- **W34.** Every card's state matrix **must** carry the columns 'primeira vez' and 'sem
  permissão' beside its other states. Loading shows the frame at once and a skeleton only in the
  content; an error stays in the content area with "Tentar de novo"; not found offers "Voltar ao
  início" ([code C48](code.md)). A missing permission takes two
  forms, as references do (Mastra 1.86 Studio's `filterItem`,
  `packages/playground/src/components/ui/app-sidebar.tsx:64-77`; GitHub's organization roles). An
  administration area the person's role never uses is hidden from the navigation and its address
  answers not found (S10): Automações, Agentes and Cópias for the member, Papéis for the developer and the member; the developer sees Automações,
  Agentes and Cópias. On a page the person uses, an action
  outside the role says who can (design V29), as Conectores and Contas de modelo do.
  Failure: a used page hiding an action leaves them guessing. [review]
- **W35.** The Hub added to the iPhone home screen (iOS 26.1 or newer) draws a blurred band under
  the status bar: WebKit bug 301994, with no fix in the page. The page **must not** carry a
  workaround for it, such as a fixed padding or a status-bar style, and each iOS release is
  retested in issue #387. Failure: a fixed offset tuned to one iPhone leaves a gap on the next. [review]
