# Plan: price history for recurring costs

Working plan for [issue #23](https://github.com/joerankuschel/costcompass/issues/23). Written for: whoever implements it. It describes what is going to be built, not what exists.

Branch of the first pull request: `23-keep-a-price-history-for-recurring-costs`. Each pull request needs its documentation written before it is opened.

## Decisions

| Topic | Decision |
| --- | --- |
| Existing costs | Start in January of the earliest purchase year, or of the current year if there are no purchases |
| New costs | Start prefilled with the current month, or with the month page's month when added from there; any earlier month can be chosen |
| `recurring_costs.amount` column | Dropped; the history is the only source |
| End month | Inclusive: a cost that ends in March still counts in March |

## PR 1: data and API

The app looks the same afterwards.

- [ ] **Core helper.** Type `AmountEntry { validFrom, amount }` (`validFrom` as `YYYY-MM`) in `shared/types/calculation.ts`. Function `amountIn(amounts, year, month)` in `shared/utils/costs.ts`: the latest entry on or before that month, or `undefined` before the first. It must not rely on the order of the entries or change the input.
- [ ] **Tests for `amountIn`:** first month of the first entry, month before a change, month of a change, across a year boundary, before the first entry, unsorted entries, empty list.
- [ ] **Schema and migration.**
    - New table `recurring_cost_amounts` (`recurring_cost_id` with cascade delete, `valid_from` as the first day of the month, `amount`), unique on cost and month.
    - New nullable column `recurring_costs.end_month`.
    - Edit the generated SQL so it copies each current amount into the new table **before** it drops `amount`.
- [ ] **Server and validation.**
    - List, create and update read and write the history.
    - The API returns `amounts`, `endMonth` and `amount` (valid now; the first entry if the cost has not started, the last one if it has ended).
    - `PATCH` with `amount` corrects that entry (fixing a typo).
    - `validFrom` is optional on create and defaults to the current month.
- [ ] **History routes** to add, edit and delete entries under `/api/recurring-costs/[id]/amounts`.
    - 400 for a second entry in the same month, for deleting the last entry, and for an end month before the start.
    - 404 for an unknown id.
- [ ] **Tests** for the server functions and schemas.
- [ ] **Documentation:** `database.md`, `api.md`, `decisions.md`.

## PR 2: calculation core

- [ ] **Types.** `RecurringCost` gets `amounts` and `endMonth` and becomes a union by interval, so a yearly or quarterly cost without `dueMonth` cannot exist.
- [ ] **Monthly functions.** A cost counts from the month of its first amount to its end month. `costsInMonth` returns each recurring cost with the `amount` of that month.
- [ ] **Annual functions.** `annualAmount`, `totalAnnualRecurring` and `totalsByCategory` take a year and add up its 12 months. Yearly and quarterly costs use the amount valid in the due month.
- [ ] **Past years.** `availableYears` also includes every year in which a recurring cost was active.
- [ ] **Form.** Add the start month and the optional end month, as a month select plus a year (`type="month"` is not supported in desktop Safari or Firefox).
- [ ] **Callers:** `CostGroups.vue`, the costs page and the other users of the changed functions.
- [ ] **Tests:** a change in mid-year, across a year boundary, the first entry, an ended cost, a past year; update the existing test helpers.
- [ ] **Documentation:** `calculation-core.md`, `app-structure.md` (form), and the "Known limits" notes about recurring costs without dates.

Example to test: 100 monthly until June and 120 from July gives 1,320 for the year.

## PR 3: history UI

- [ ] **Design first** (`ux-ui-designer` skill): where "change amount from…" and the history list sit in the edit dialog.
- [ ] **Change amount from a month**, which adds an entry and leaves earlier months unchanged.
- [ ] **History list** with edit and delete, focus handling, and a toast that keeps the input when a request fails.
- [ ] **Costs table:** the amount valid now, and a mark for ended costs.
- [ ] **Texts** in `en.json` and `de.json`.
- [ ] **Tests** for the history UI.
- [ ] **Documentation:** `app-structure.md`, `user-guide.md`.

## Risks

- **Back up before deploying PR 1** (`./k8s/backup-db.sh`). Once the column is dropped, `kubectl rollout undo` to the old app no longer works.
- **Old dumps (not tested):** a dump taken before the migration will probably not restore cleanly over the new schema, because the new table references `recurring_costs`.
- **Database rights:** no Kubernetes change is needed, the default privileges in `k8s/db-roles.yaml` cover the new table.
