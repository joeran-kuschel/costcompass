# Costcompass (Nuxt)

A web app to track household expenses (rent, insurance, appliances, etc.) with an optional business flag. A rate calculator (later) answers: "I have costs of X, how much do I have to earn?" (required annual revenue and minimum hourly rate). Overview, tech stack and setup: [`README.md`](README.md).

## How we work

- I write most of the code myself and make my own decisions on components, libraries and structure.
- Claude's role is to **guide**: explain concepts, propose next steps, point out options and trade-offs, review my code, help debug.
- Do not write large chunks of code or whole features unless I explicitly ask for it. Small illustrative snippets are fine.
- When a decision is mine to make, lay out the options briefly and let me choose.

### Fixed rules

- **Think before you make suggestions** Do not propose any code changes that turn out to be wrong or refactored later
- **I write the code, not you** Only write code when you are specifically asked to do so
- **Be precise** If asked a simple question, answer that question. Do not do a full code review or explain the universe like you tend to do
- **Every feature goes into its own branch.** Nothing is built or committed directly on `main`; the branch is merged through a pull request.
- **Documentation comes before the pull request.** A pull request is only created once the documentation for its feature is written (in `documentation/`, in `frontend/` or `backend/`). The pull request text names the documentation that belongs to it.

## Commands

- `pnpm dev`: dev server (needs `NUXT_DATABASE_URL` in `.env`)
- `pnpm vitest run`: tests (no database needed)
- `pnpm drizzle-kit migrate`: apply migrations locally
- `./deploy.sh`: build, migrate and update the cluster (Docker Desktop only)

## Architecture in short

- `shared/`: pure TypeScript core (types and functions), no DB, no Vue state, runs on client and server
- `app/`: pages, components, composables; collects input, shows results, talks to the API
- `server/api/`: Nitro routes, thin: validate with Zod, call `server/utils/`; `server/utils/` and `server/db/` are the only code that touches PostgreSQL (Drizzle)
- `i18n/locales/`: `en` (default) and `de`; no hard-coded UI text
- `tests/nuxt/`: Vitest tests
- `k8s/`, `deploy.sh`, `Dockerfile`: Docker Desktop Kubernetes

Layers, folder tree, import rules, configuration: [`documentation/backend/architecture.md`](documentation/backend/architecture.md). Frontend structure: [`documentation/frontend/app-structure.md`](documentation/frontend/app-structure.md). Conventions per area are in `.claude/rules/` (Vue components, util files, tests, Kubernetes) and load when you touch those files.

## Pages

Detail of every page (sections, states, class names, locale keys, accessibility): [`documentation/frontend/app-structure.md`](documentation/frontend/app-structure.md). **Read the section before you change a page, and update it with the change.**

1. `/` Dashboard (`app/pages/index.vue`): the year at a glance. Read [Page states](documentation/frontend/app-structure.md#page-states) and the dashboard sections below it first.
2. `/costs` (`app/pages/costs.vue`): filterable, searchable, sortable table of recurring and one-off costs with edit and delete; grouped lists below `sm`. Read [Costs page](documentation/frontend/app-structure.md#costs-page).
3. `/months/[year]/[month]` (`app/pages/months/[year]/[month].vue`): the costs of one month, month is always two digits. Read [Month page](documentation/frontend/app-structure.md#month-page).
4. `/calculator`: later (roadmap step 9).

Not pages: `app/error.vue` (Nuxt error page), and the one add/edit modal rendered by `layouts/default.vue` (state in `useCostDialog()`, form in `CostForm.vue`).

## Key decisions

Full list and reasons: [`documentation/backend/decisions.md`](documentation/backend/decisions.md) (architecture, data, API, Kubernetes) and [`documentation/frontend/decisions.md`](documentation/frontend/decisions.md) (design, dashboard, costs page, form). Open decisions are in `backend/decisions.md#open`. Those that shape most code:

- `Cost = RecurringCost | Purchase`, each with a `kind` discriminant; both extend `CostItem`. The core types have no `id`; API data is `Stored<T> = T & { id: number }`.
- Money is a plain euro number, no integer cents. Categories are the fixed `CATEGORIES` list with English ids; display names come from the locale files.
- Depreciation is parked: a purchase counts fully in the year it was bought. Business is a boolean flag, not a category.
- The UI says "One-off" for `kind: 'purchase'`; keys, types, routes and tables keep the name `purchase` (#2).
- API: all Zod schemas in `shared/utils/validation.ts`; 400 invalid input, 404 unknown id, 204 on delete, PATCH returns the updated item.
- i18n strategy is `no_prefix`; switch language with `setLocale()`, not by navigating.

## Calculation core

The functions (`monthlyTotals`, `costsInMonth`, `annualSummary`, `categoryBreakdown`, `monthSummary`, ...) and their edge cases: [`documentation/backend/calculation-core.md`](documentation/backend/calculation-core.md). Update it when a function changes.

## Documentation

- [`documentation/backend/index.md`](documentation/backend/index.md): architecture, API, database, testing, Docker, Kubernetes, health, CI
- [`documentation/frontend/index.md`](documentation/frontend/index.md): app structure, decisions, colour scheme, design system, testing
- [`documentation/frontend/user-guide.md`](documentation/frontend/user-guide.md): how to use the app

## Roadmap

1. Setup (done)
2. Cost model and core (done)
3. i18n setup (done)
4. Database (done)
5. API (done)
6. UI (in progress)
7. Containerization (done)
8. Kubernetes (done)
9. Rate calculator: tracked costs in; social security, income tax (flat rate first), buffer and savings, billable capacity; required revenue and minimum hourly rate out, with scenarios
10. Real income tax: §32a EStG tariff instead of a flat rate
11. Polish: accessibility review, prerendered info pages

## Open points

- The `RecurringCost` union type in the core (the API already enforces `dueMonth`).
- The "This month" card overflowed sideways at 320 px before the hero restyle (#38; not looked at again since).
- ESLint crashes because `typescript-eslint` does not support TypeScript 7 (`pnpm add -D typescript@6` would fix it).
