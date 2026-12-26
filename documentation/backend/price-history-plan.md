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

- [x] **Core helper.** Type `AmountEntry { validFrom, amount }` (`validFrom` as `YYYY-MM`) in `shared/types/calculation.ts`. Function `amountIn(amounts, year, month)` in `shared/utils/costs.ts`: the latest entry on or before that month, or `undefined` before the first. It must not rely on the order of the entries or change the input.
- [x] **Tests for `amountIn`:** first month of the first entry, month before a change, month of a change, across a year boundary, before the first entry, unsorted entries, empty list.
- [x] **Schema and migration.**
    - New table `recurring_cost_amounts` (`recurring_cost_id` with cascade delete, `valid_from` as the first day of the month, `amount`), unique on cost and month.
    - New nullable column `recurring_costs.end_month`.
    - Edit the generated SQL so it copies each current amount into the new table **before** it drops `amount`.
- [x] **Server and validation.**
    - List, create and update read and write the history.
    - The API returns `amounts`, `endMonth` and `amount` (valid now; the first entry if the cost has not started, the last one if it has ended).
    - `PATCH` with `amount` corrects that entry (fixing a typo).
    - `validFrom` is optional on create and defaults to the current month.
- [x] **History routes** to add, edit and delete entries under `/api/recurring-costs/[id]/amounts`.
    - 400 for a second entry in the same month, for deleting the last entry, and for an end month before the start.
    - 404 for an unknown id.
- [x] **Tests** for the server functions and schemas.
- [x] **Documentation:** `database.md`, `api.md`, `decisions.md`.

## PR 2: calculation core

- [x] **Types.** `RecurringCost` gets `amounts` and `endMonth` and becomes a union by interval, so a yearly or quarterly cost without `dueMonth` cannot exist.
- [x] **Monthly functions.** A cost counts from the month of its first amount to its end month. `costsInMonth` returns each recurring cost with the `amount` of that month.
- [x] **Annual functions.** `annualAmount`, `totalAnnualRecurring` and `totalsByCategory` take a year and add up its 12 months. Yearly and quarterly costs use the amount valid in the due month.
- [x] **Past years.** `availableYears` also includes every year in which a recurring cost was active.
- [x] **Form.** Add the start month and the optional end month, as a month select plus a year (`type="month"` is not supported in desktop Safari or Firefox).
    - The start month belongs to the add form only: `PATCH` ignores `validFrom`. An existing cost gets its start changed through its first history entry (PR 3).
- [x] **Trap: clearing the end month.** The form has to send `endMonth: null`; if it sends nothing, the server keeps the old value. `createRecurringCostSchema`, which validates the form, does not accept `null` yet.
- [x] **Trap: undo after setting an end month.** `restore` in `app/layouts/default.vue` has to send `endMonth: null` when the cost had none before.
- [x] **Callers:** `CostGroups.vue`, the costs page and the other users of the changed functions.
- [x] **Tests:** a change in mid-year, across a year boundary, the first entry, an ended cost, a past year; update the existing test helpers.
- [x] **Documentation:** `calculation-core.md`, `app-structure.md` (form), and the "Known limits" notes about recurring costs without dates.

Example to test: 100 monthly until June and 120 from July gives 1,320 for the year.

## PR 3: history UI

- [x] **Design first** (`ux-ui-designer` skill): see [Design](#design-of-the-history-ui) below.
- [x] **Read-only amount** for an existing recurring cost in the edit dialog.
- [x] **Change amount from a month**, which adds an entry and leaves earlier months unchanged.
- [x] **History list** with edit and delete, focus handling, and a banner that keeps the input when a request fails.
- [x] **Trap: stale amount.** The edit form and undo both `PATCH` an `amount`, which overwrites the current history entry. Leave `amount` out for recurring costs.
- [x] **Costs table and phone list:** the amount valid now, and the state of the cost as text.
- [x] **Texts** in `en.json` and `de.json`.
- [x] **Tests** for the history UI.
- [x] **Documentation:** `app-structure.md`, `user-guide.md`.

## Design of the history UI

A price change and a typo fix are different actions. For an existing recurring cost the amount is read-only, "Change amount" adds a new price, and a typo is fixed in the history list. Purchases and the add form stay as they are.

### Edit dialog

All three views live in the same modal, with no second modal on top.

```text
Edit form                    Change amount                Price history
-------------------------    -------------------------    -------------------------
Edit Electricity        X    Edit Electricity        X    Edit Electricity        X
        €120.00              <- Change amount             <- Price history
  monthly, since July 2026           €135.00              €120.00  Current    edit del
[ Change amount          ]   From month                   From July 2026
[ Price history (2)    > ]   [ January ] [ 2027 ]         €100.00             edit del
Name, category, interval     Until December 2026: €120.00 January to June 2026
End month (optional)         From January 2027: €135.00
          Cancel   Save      [ Save new amount ]          [ Change amount ]
```

| View | Content | Behaviour |
| --- | --- | --- |
| Edit form | Current amount as text, "Change amount", "Price history (n)", then the existing fields | Save and Cancel cover only these fields |
| Change amount, also used to edit an entry | Amount, month and year, a preview sentence, one Save button | Saves at once, then returns to the view it came from |
| Price history | Entries newest first, with "Current" or "Upcoming" as text; edit and delete | Delete asks inline on the row ("Delete" / "Keep") |

- History changes save immediately, so they are not inside the form, where Cancel could not undo them.
- Hide the form with `v-show`, not `v-if`, so it keeps its input.
- "From month" defaults to the current month. A month before the first entry is allowed; the preview says that the cost now starts earlier.
- Duplicate month: a field error, "July 2026 already has an amount. Edit it instead."
- One entry left: no delete button, and the text "A cost needs at least one amount".
- Failed request: the red banner inside the view, input kept (as for a failed form save, #95).
- Success: toast "Amount saved" or "Amount deleted", without Undo. Update the dialog's `cost` and reload the lists.
- Focus: entering a view focuses its heading; going back focuses the button that opened it.
- Buttons are at least 44 px. Icon buttons have names such as "Edit amount from July 2026".

### Costs table and phone list

The amount column shows the current price. The state is text under "When" (on phones in the subline), and the amount's caption in the dialog uses the same wording (the caption is not built).

| State | Text |
| --- | --- |
| Ended | Monthly · ended August 2024, with a stop icon |
| Ends later | Monthly · until December 2026 |
| Not started | Monthly · from March 2027 |

### Texts

| Key | en | de |
| --- | --- | --- |
| `history.change` | Change amount | Betrag ändern |
| `history.title` | Price history ({count}) | Preisverlauf ({count}) |
| `history.from` | From month | Ab Monat |
| `history.save` | Save new amount | Neuen Betrag speichern |
| `history.current` | Current | Aktuell |
| `history.upcoming` | Upcoming | Geplant |
| `history.preview` | Until {month}: {old}. From {next}: {new}. | Bis {month}: {old}. Ab {next}: {new}. |
| `history.duplicate` | {month} already has an amount. Edit it instead. | Für {month} gibt es schon einen Betrag. Bearbeite diesen. |
| `history.last` | A cost needs at least one amount | Eine Ausgabe braucht mindestens einen Betrag |
| `costs.ended` | ended {month} | beendet {month} |
| `costs.until` | until {month} | bis {month} |
| `costs.starts` | from {month} | ab {month} |

The list is not complete: the delete confirmation, the toasts and the button names still need keys.

## Risks

- **Back up before deploying PR 1** (`./k8s/backup-db.sh`). Once the column is dropped, `kubectl rollout undo` to the old app no longer works.
- **Old dumps (not tested):** a dump taken before the migration will probably not restore cleanly over the new schema, because the new table references `recurring_costs`.
- **Database rights:** no Kubernetes change is needed, the default privileges in `k8s/db-roles.yaml` cover the new table.
