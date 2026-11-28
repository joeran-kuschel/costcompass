---
paths:
  - "app/**/*.vue"
  - "app/composables/**/*.ts"
---

# Vue components and pages

- Before you change a page, read its section in `documentation/frontend/app-structure.md` and update it with the change.
- Inside `app/` import with `~/...`; for files outside `app/` (e.g. `shared/`) use `~~/...`.
- Labels that go through `t()` in script code are wrapped in `computed`, so they update when the language changes.
- Every page sets its own translated title with `useHead({ title: () => t('...') })`. The title template and head setup live in `useAppHead()`.
- No hard-coded UI text: everything goes through the locale files in `i18n/locales/` (`en` and `de`).
- Forms: labels, translated inline errors, focus on the first invalid field.

## Order inside `<script setup>`, top to bottom

1. imports
2. local types
3. plain constants (`EMPTY_BADGES`)
4. `defineProps`, `defineEmits`, `defineModel`
5. consts from `use...` calls and `resolveComponent` (`useI18n`, `useCostLists`, `useTemplateRef`, ...)
6. `ref` and `reactive`
7. `computed`
8. statements that run at setup: `watch`, `useHead`, `useAppHead`, initial values
9. functions, `async` ones first, then the others

Keep a const above whatever reads it at setup time. A check that must run before any data is requested (the address check on the month page) stays first, right after `useRoute()`.
