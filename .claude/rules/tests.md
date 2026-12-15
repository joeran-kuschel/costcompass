---
paths:
  - "tests/**"
---

# Tests

- Tests live in `tests/nuxt/` and run in the Nuxt environment (`@nuxt/test-utils`). One `describe` per function.
- Test data comes from small helper functions with defaults (`recurring()`, `purchase()`) and a `YEAR` constant, so each test only states what it cares about.
- `$fetch` is an auto-import: mock it with `mockNuxtImport('$fetch', ...)`. `vi.stubGlobal` has no effect.
- That mock also replaces what `useFetch` uses, so page tests register fake API endpoints with `registerEndpoint`.
- `UForm` validates asynchronously: wait with `vi.waitFor`.
- The API routes and the real SQL are not covered by automated tests (no test Postgres); say so instead of implying they are.
- What each test file checks: `documentation/backend/testing.md` (core and server), `documentation/frontend/testing.md` (pages, components, composables).
