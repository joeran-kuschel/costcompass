---
paths:
  - "shared/**/*.ts"
  - "server/utils/**/*.ts"
---

# Util files and the shared core

- `shared/` holds pure functions: inputs in, results out. No database access, no Vue state. Types in `shared/types/`, functions in `shared/utils/`.
- Only the top level of `shared/types/` and `shared/utils/` is auto-imported, not subfolders.
- Files in `shared/utils/` import their types explicitly (`import type { ... } from '~~/shared/types/calculation'`), because the editor's generated types can lag behind.
- If auto-import misses a value from `shared/types/`, import it explicitly (as `CostForm` does for `INTERVALS`, #76). After adding an auto-imported file, restart the TS server or run `pnpm dlx nuxt prepare`.
- Years are passed in as numbers, never read from "today" inside the core.
- Behaviour of the core functions: `documentation/backend/calculation-core.md`. Update it when a function changes.

## Order inside a util file, top to bottom

1. imports (values, then `import type`)
2. file-level constants
3. private helpers (not exported)
4. exported functions in groups, each under a short `// Section` comment; inside a group a function that others call sits above the ones that call it
5. database functions in the order list, create, update, delete (recurring cost, then purchase), and schemas in the order create, patch, params, each schema directly followed by its inferred type
