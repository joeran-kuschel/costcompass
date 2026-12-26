# Database

The PostgreSQL schema and how to change it. Written for: developers.

Access goes through [Drizzle ORM](https://orm.drizzle.team) (`drizzle-orm` with the `pg` driver); migrations come from `drizzle-kit`. Only `server/utils/costs.ts` queries the tables.

## Schema

Defined in `server/db/schema.ts`. Two enums and three tables.

**Enums**

| Enum | Values | Source |
| --- | --- | --- |
| `category` | `housing`, `insurance`, `appliances`, `food`, `mobility` | `CATEGORIES` in `shared/types/calculation.ts` |
| `recurring_interval` | `monthly`, `quarterly`, `yearly` | `INTERVALS` in the same file |

Both enums are built from the shared arrays, so the list lives in one place.

**Table `recurring_costs`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `serial` | Primary key |
| `name` | `text` | Not null |
| `category` | `category` | Not null |
| `business` | `boolean` | Not null, default `false` |
| `interval` | `recurring_interval` | Not null |
| `due_month` | `integer` | Nullable; 1 to 12 for yearly and quarterly, `null` for monthly |
| `end_month` | `date` | Nullable; the first day of the last month the cost counts in, `null` while it runs |

**Table `recurring_cost_amounts`**

The price history: one row for each amount of a recurring cost.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `serial` | Primary key; not part of the API |
| `recurring_cost_id` | `integer` | Not null; references `recurring_costs.id`, `on delete cascade` |
| `valid_from` | `date` | Not null; always the first day of a month |
| `amount` | `numeric(10, 2)` | Not null; applies from `valid_from` until the next row |

`recurring_cost_id` and `valid_from` are unique together. The database does not check that a cost has at least one row, that `valid_from` is a first day or that `end_month` is not before the start; the server does.

**Table `purchases`**

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `serial` | Primary key |
| `name` | `text` | Not null |
| `amount` | `numeric(10, 2)` | Not null |
| `category` | `category` | Not null |
| `business` | `boolean` | Not null, default `false` |
| `date` | `date` | Not null; read as a `YYYY-MM-DD` string |

The database does not check `due_month` (range or presence). The Zod schemas in `shared/utils/validation.ts` do, so write only through the API.

## Change the schema

1. Edit `server/db/schema.ts`.
2. Generate a migration:

   ```bash
   pnpm drizzle-kit generate
   ```

   A new `.sql` file appears in `server/db/migrations/`, and `meta/` is updated. Commit all of it.
3. Read the generated SQL before you apply it.
4. Apply it:

   ```bash
   pnpm drizzle-kit migrate
   ```

`drizzle.config.ts` reads `NUXT_DATABASE_URL` from `.env`; see [getting-started.md](getting-started.md). The migrations:

| File | Change |
| --- | --- |
| `0000_silent_midnight.sql` | The enums, `recurring_costs` and `purchases` |
| `0001_price_history.sql` | Adds `recurring_cost_amounts` and `end_month`, copies each amount into the history and drops `recurring_costs.amount` |

### Before you apply `0001_price_history.sql`

- **Back up first** (`./k8s/backup-db.sh` for the cluster). The old app cannot run on the new schema, so `kubectl rollout undo` does not work afterwards.
- A dump taken before this migration will probably not restore cleanly over the new schema, because `recurring_cost_amounts` references `recurring_costs`. *(Not tried.)*
- Existing costs start in January of the earliest purchase year, or of the current year if there are no purchases.
- The `INSERT` that copies the amounts was added to the generated SQL by hand. It was run on a copy of the local database: every amount was the same afterwards.

If you add a category, edit `CATEGORIES`, generate a migration for the enum, and add the name to `category.*` in both locale files. *(Not tried; follows from the setup above.)*

## Migrations in production

In Kubernetes a Job runs the migrations before the app starts, never on a request: see [Migrations Job in kubernetes.md](kubernetes.md#migrations-job). The image for it is described in [Migrations in docker.md](docker.md#migrations).
