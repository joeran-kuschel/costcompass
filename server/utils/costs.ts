/**
 * Database access for recurring costs and purchases, the only code that queries those tables.
 *
 * @remarks
 * Input arrives already validated by the routes. The returned objects include the row's `id`,
 * although the return types (`RecurringCostWithHistory`, `Purchase`) do not list it; the UI types them as
 * `Stored<RecurringCost>` and `Stored<Purchase>`. The database stores no `kind`; the mappers add it,
 * turn a missing `dueMonth` or `endMonth`
 * from `null` into `undefined` and cut the stored dates of the price history to `YYYY-MM`.
 */
import { db } from './db'
import { eq } from 'drizzle-orm'
import { recurringCosts, recurringCostAmounts ,purchases } from '../db/schema'
import type { Month, Purchase, RecurringCost, RecurringCostWithHistory } from '~~/shared/types/calculation'
import type { CreateAmount, CreateRecurringCost, CreatePurchase, PatchAmount, PatchRecurringCost, PatchPurchase} from '~~/shared/utils/validation'
import { createRecurringCostSchema } from '~~/shared/utils/validation'

// The entry whose amount is shown: valid now, the first before the start, the last after the end. Rows are oldest first.
function currentEntry(amountRows: (typeof recurringCostAmounts.$inferSelect)[], endMonth: string | undefined) {
    const now = new Date().toISOString().slice(0, 7)
      if (endMonth !== undefined && endMonth < now) return amountRows.filter((entry) => entry.validFrom.slice(0, 7) <= endMonth).at(-1)!
    return amountRows.filter((entry) => entry.validFrom.slice(0, 7) <= now).at(-1) ?? amountRows[0]!
}

// The cost row and its amount rows, oldest first; undefined for an unknown id.
async function findWithAmounts(id: number) {
    const [cost] = await db.select().from(recurringCosts).where(eq(recurringCosts.id, id))
    if (!cost) return undefined
    const amountRows = await db.select().from(recurringCostAmounts)
        .where(eq(recurringCostAmounts.recurringCostId, id))
        .orderBy(recurringCostAmounts.validFrom)
    return { cost, amountRows }
}
// Throws a 400 when the cost would end before its first amount. Rows are oldest first.
function assertStartsBeforeEnd(endMonth: string | null, amountRows: { validFrom: string }[]) {
    if (endMonth && endMonth < amountRows[0]!.validFrom) {
        throw createError({ statusCode: 400, statusMessage: 'End month is before the start month' })
    }
}

function toRecurringCost(row: typeof recurringCosts.$inferSelect, amountRows: (typeof recurringCostAmounts.$inferSelect)[]): RecurringCostWithHistory {
    const amounts = amountRows.map((entry) => ({ validFrom: entry.validFrom.slice(0, 7), amount: entry.amount }))
    const endMonth = row.endMonth?.slice(0, 7)
    const { amount } = currentEntry(amountRows, endMonth)
    return { ...row, kind: 'recurring', dueMonth: (row.dueMonth ?? undefined) as Month | undefined, amounts, amount, endMonth }
}
function toPurchase(row: typeof purchases.$inferSelect): Purchase {
  return { ...row, kind: 'purchase'}
}
/** All recurring costs, ordered by `id`. */
export async function listRecurringCosts(): Promise<RecurringCostWithHistory[]> {
    const rows = await db.select().from(recurringCosts).orderBy(recurringCosts.id)
    const amountRows = await db.select().from(recurringCostAmounts).orderBy(recurringCostAmounts.validFrom)
    return rows.map(row => toRecurringCost(row, amountRows.filter((entry) =>entry.recurringCostId === row.id)))
}
/** All purchases, ordered by `id`. */
export async function listPurchases(): Promise<Purchase[]> {
    const rows = await db.select().from(purchases).orderBy(purchases.id)
    return rows.map(toPurchase)
}
/**
 * Inserts a recurring cost.
 *
 * @returns The stored cost with its new `id`.
 * @throws Error if the database returns no row.
 */
export async function createRecurringCost(input: CreateRecurringCost): Promise<RecurringCostWithHistory> {
    const { amount, validFrom, endMonth, ...cost } = input
    const start = validFrom ?? new Date().toISOString().slice(0, 7)
    if (endMonth && endMonth < start) {
        throw createError({ statusCode: 400, statusMessage: 'End month is before the start month' })
    }
    return db.transaction(async (tx) => {
        const [row] = await tx.insert(recurringCosts)
            .values({ ...cost, endMonth: endMonth ? `${endMonth}-01` : null })
            .returning()
        if (!row) throw new Error('Insert returned no row')
        const [amountRow] = await tx.insert(recurringCostAmounts)
            .values({ recurringCostId: row.id, validFrom: `${start}-01`, amount })
            .returning()
        if (!amountRow) throw new Error('Insert returned no row')
        return toRecurringCost(row, [amountRow])
    })
}
/**
 * Inserts a purchase.
 *
 * @returns The stored purchase with its new `id`.
 * @throws Error if the database returns no row.
 */
export async function createPurchase(input: CreatePurchase): Promise<Purchase> {
    const [row] = await db.insert(purchases).values(input).returning()
    if (!row) throw new Error('Insert returned no row')
    return toPurchase(row)
}
/**
 * Applies a patch to a recurring cost.
 *
 * @remarks
 * A patched `amount` corrects the entry whose amount is shown; it adds no entry.
 * A patch alone cannot tell whether `interval` and `dueMonth` fit together, so it is merged into
 * the stored row and the result is validated as a whole with `createRecurringCostSchema`. When the
 * result is monthly, `dueMonth` is written as `null`, so a cost changed from yearly to monthly
 * keeps no stale due month.
 *
 * @returns The updated cost, or `undefined` when no cost has this `id` (the route answers 404).
 * @throws An H3 error with status 400 and the Zod issues as `data` when the merged cost is invalid,
 * for example a patch to `yearly` without a `dueMonth` on a monthly cost, and a 400 when `endMonth`
 * is before the first amount.
 */
export async function updateRecurringCost(id: number, patch: PatchRecurringCost): Promise<RecurringCostWithHistory | undefined> {
    const [existing] = await db.select().from(recurringCosts).where(eq(recurringCosts.id, id))
    if (!existing) return undefined
    const amountRows = await db.select().from(recurringCostAmounts)
        .where(eq(recurringCostAmounts.recurringCostId, id))
        .orderBy(recurringCostAmounts.validFrom)
    const entry = currentEntry(amountRows, existing.endMonth?.slice(0, 7))

    // null removes the end month, undefined keeps the stored one
    const patchedEnd = patch.endMonth === undefined ? existing.endMonth?.slice(0, 7) : patch.endMonth ?? undefined
    const merged = { ...existing, dueMonth: existing.dueMonth ?? undefined, amount: entry.amount, ...patch, endMonth: patchedEnd }
    const result = createRecurringCostSchema.safeParse(merged)
    if (!result.success) {
        throw createError({ statusCode: 400, statusMessage: 'Validation Error', data: result.error.issues })
    }
    const { amount, validFrom, endMonth, ...cost } = result.data
    if (endMonth && endMonth < amountRows[0]!.validFrom.slice(0, 7)) {
        throw createError({ statusCode: 400, statusMessage: 'End month is before the start month' })
    }

    return db.transaction(async (tx) => {
        const [row] = await tx.update(recurringCosts)
            .set({ ...cost, dueMonth: 'dueMonth' in cost ? cost.dueMonth : null, endMonth: endMonth ? `${endMonth}-01` : null })
            .where(eq(recurringCosts.id, id))
            .returning()
        if (!row) throw new Error('Update returned no row')
        await tx.update(recurringCostAmounts).set({ amount }).where(eq(recurringCostAmounts.id, entry.id))
        return toRecurringCost(row, amountRows.map((r) => r.id === entry.id ? { ...r, amount } : r))
    })
}
/**
 * Applies a patch to a purchase; every field of a purchase is valid on its own, so no merge is needed.
 *
 * @returns The updated purchase, or `undefined` when no purchase has this `id` (the route answers 404).
 */
export async function updatePurchase(id: number, patch: PatchPurchase): Promise<Purchase | undefined> {
    const [row] = await db.update(purchases).set(patch).where(eq(purchases.id, id)).returning()
    return row ? toPurchase(row) : undefined
}
/**
 * Deletes a recurring cost.
 *
 * @returns `false` when no cost has this `id` (the route answers 404).
 */
export async function deleteRecurringCost(id: number): Promise<boolean> {
    const rows = await db.delete(recurringCosts).where(eq(recurringCosts.id, id)).returning({ id: recurringCosts.id})
    return rows.length > 0
}
/**
 * Deletes a purchase.
 *
 * @returns `false` when no purchase has this `id` (the route answers 404).
 */
export async function deletePurchase(id: number): Promise<boolean> {
    const rows = await db.delete(purchases).where(eq(purchases.id, id)).returning({ id: purchases.id})
    return rows.length > 0
}

// Price history

/** Adds an entry; `undefined` for an unknown cost, 400 when the month already has one. */
export async function createAmount(id: number, input: CreateAmount): Promise<RecurringCostWithHistory | undefined> {
    const found = await findWithAmounts(id)
    if (!found) return undefined
    const validFrom = `${input.validFrom}-01`
    if (found.amountRows.some((r) => r.validFrom === validFrom)) {
        throw createError({ statusCode: 400, statusMessage: 'This month already has an amount' })
    }
    const [row] = await db.insert(recurringCostAmounts)
        .values({ recurringCostId: id, validFrom, amount: input.amount })
        .returning()
    if (!row) throw new Error('Insert returned no row')
    const amountRows = [...found.amountRows, row].sort((a, b) => a.validFrom.localeCompare(b.validFrom))
    return toRecurringCost(found.cost, amountRows)
}
/** Changes the entry of a month; `undefined` for an unknown cost or month. */
export async function updateAmount(id: number, month: string, patch: PatchAmount): Promise<RecurringCostWithHistory | undefined> {
    const found = await findWithAmounts(id)
    const entry = found?.amountRows.find((r) => r.validFrom === `${month}-01`)
    if (!found || !entry) return undefined
    const validFrom = patch.validFrom ? `${patch.validFrom}-01` : entry.validFrom
    if (found.amountRows.some((r) => r.id !== entry.id && r.validFrom === validFrom)) {
        throw createError({ statusCode: 400, statusMessage: 'This month already has an amount' })
    }
    const changed = { ...entry, validFrom, amount: patch.amount ?? entry.amount }
    const amountRows = found.amountRows
        .map((r) => r.id === entry.id ? changed : r)
        .sort((a, b) => a.validFrom.localeCompare(b.validFrom))
    assertStartsBeforeEnd(found.cost.endMonth, amountRows)
    await db.update(recurringCostAmounts)
        .set({ validFrom, amount: changed.amount })
        .where(eq(recurringCostAmounts.id, entry.id))
    return toRecurringCost(found.cost, amountRows)
}
/** Deletes the entry of a month; `false` for an unknown cost or month, 400 for the last entry. */
export async function deleteAmount(id: number, month: string): Promise<boolean> {
    const found = await findWithAmounts(id)
    const entry = found?.amountRows.find((r) => r.validFrom === `${month}-01`)
    if (!found || !entry) return false
    if (found.amountRows.length === 1) {
        throw createError({ statusCode: 400, statusMessage: 'A cost needs at least one amount' })
    }
    assertStartsBeforeEnd(found.cost.endMonth, found.amountRows.filter((r) => r.id !== entry.id))
    await db.delete(recurringCostAmounts).where(eq(recurringCostAmounts.id, entry.id))
    return true
}
