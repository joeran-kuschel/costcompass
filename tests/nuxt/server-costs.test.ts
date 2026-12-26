import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const db = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  transaction: vi.fn(),
}))
vi.mock('../../server/utils/db', () => ({ db }))

import {
  listRecurringCosts,
  listPurchases,
  createRecurringCost,
  createPurchase,
  deleteRecurringCost,
  deletePurchase,
  updateRecurringCost,
  updatePurchase,
  createAmount,
  updateAmount,
  deleteAmount,
} from '../../server/utils/costs'

// A stand-in for a Drizzle query: every builder method returns the same object,
// and awaiting it resolves to the rows the test hands in.
function query(rows: unknown[]) {
  const q: Record<string, unknown> = {}
  for (const method of ['from', 'where', 'orderBy', 'set', 'values', 'returning']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (resolve: (value: unknown[]) => unknown) => resolve(rows)
  return q as Record<string, ReturnType<typeof vi.fn>> & { then: unknown }
}

function recurringRow(overrides: Record<string, unknown> = {}) {
  return { id: 1, name: 'Rent', category: 'housing', business: false, interval: 'monthly', dueMonth: null, endMonth: null, ...overrides }
}
function amountRow(overrides: Record<string, unknown> = {}) {
  return { id: 10, recurringCostId: 1, validFrom: '2026-01-01', amount: 800, ...overrides }
}
function purchaseRow(overrides: Record<string, unknown> = {}) {
  return { id: 2, name: 'Laptop', amount: 1200, category: 'appliances', business: true, date: '2026-03-14', ...overrides }
}

// The two selects of list and update: the cost rows, then their amount rows.
function selectReturns(costs: unknown[], amounts: unknown[] = [amountRow()]) {
  db.select.mockReturnValueOnce(query(costs)).mockReturnValueOnce(query(amounts))
}
// The two updates of a recurring cost: the cost row, then the current amount.
function updateReturns(costs: unknown[]) {
  const cost = query(costs)
  const amount = query([])
  db.update.mockReturnValueOnce(cost).mockReturnValueOnce(amount)
  return { cost, amount }
}

beforeEach(() => {
  vi.resetAllMocks()
  db.transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-06-15T12:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('listRecurringCosts', () => {
  it('maps rows to recurring costs and turns null months into undefined', async () => {
    selectReturns(
      [recurringRow(), recurringRow({ id: 3, interval: 'yearly', dueMonth: 5, endMonth: '2026-12-01' })],
      [amountRow(), amountRow({ id: 11, recurringCostId: 3, amount: 90 })],
    )
    const result = await listRecurringCosts()
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ id: 1, kind: 'recurring', amount: 800, dueMonth: undefined, endMonth: undefined })
    expect(result[1]).toMatchObject({ id: 3, kind: 'recurring', amount: 90, dueMonth: 5, endMonth: '2026-12' })
    expect(result[0]!.amounts).toEqual([{ validFrom: '2026-01', amount: 800 }])
  })
  it('shows the amount valid now', async () => {
    selectReturns([recurringRow()], [
      amountRow(),
      amountRow({ id: 11, validFrom: '2026-06-01', amount: 850 }),
      amountRow({ id: 12, validFrom: '2026-07-01', amount: 900 }),
    ])
    expect((await listRecurringCosts())[0]!.amount).toBe(850)
  })
  it('shows the first amount of a cost that has not started', async () => {
    selectReturns([recurringRow()], [
      amountRow({ validFrom: '2026-09-01' }),
      amountRow({ id: 11, validFrom: '2027-01-01', amount: 900 }),
    ])
    expect((await listRecurringCosts())[0]!.amount).toBe(800)
  })
  it('shows the last amount of a cost that has ended', async () => {
    selectReturns([recurringRow({ endMonth: '2026-03-01' })], [
      amountRow(),
      amountRow({ id: 11, validFrom: '2026-03-01', amount: 850 }),
    ])
    expect((await listRecurringCosts())[0]!.amount).toBe(850)
  })
  it('orders the costs by id and the amounts by month', async () => {
    const costs = query([])
    const amounts = query([])
    db.select.mockReturnValueOnce(costs).mockReturnValueOnce(amounts)
    await listRecurringCosts()
    expect(costs.orderBy).toHaveBeenCalledTimes(1)
    expect(amounts.orderBy).toHaveBeenCalledTimes(1)
  })
})

describe('listPurchases', () => {
  it('maps rows to purchases', async () => {
    db.select.mockReturnValueOnce(query([purchaseRow()]))
    expect(await listPurchases()).toEqual([{ ...purchaseRow(), kind: 'purchase' }])
  })
  it('orders the rows by id', async () => {
    const q = query([])
    db.select.mockReturnValueOnce(q)
    await listPurchases()
    expect(q.orderBy).toHaveBeenCalledTimes(1)
  })
})

describe('createRecurringCost', () => {
  const input = { name: 'Rent', amount: 800, category: 'housing', business: false, interval: 'monthly' } as const
  const cost = { name: 'Rent', category: 'housing', business: false, interval: 'monthly' }
  function insertReturns(costs: unknown[], amounts: unknown[] = [amountRow()]) {
    const costQuery = query(costs)
    const amountQuery = query(amounts)
    db.insert.mockReturnValueOnce(costQuery).mockReturnValueOnce(amountQuery)
    return { cost: costQuery, amount: amountQuery }
  }

  it('writes the cost and its first amount, starting in the current month', async () => {
    const q = insertReturns([recurringRow()])
    const result = await createRecurringCost(input)
    expect(q.cost.values).toHaveBeenCalledWith({ ...cost, endMonth: null })
    expect(q.amount.values).toHaveBeenCalledWith({ recurringCostId: 1, validFrom: '2026-06-01', amount: 800 })
    expect(db.transaction).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ id: 1, kind: 'recurring', name: 'Rent', amount: 800 })
  })
  it('stores a given start and end month as the first of the month', async () => {
    const q = insertReturns([recurringRow({ endMonth: '2026-04-01' })])
    await createRecurringCost({ ...input, validFrom: '2026-02', endMonth: '2026-04' })
    expect(q.cost.values).toHaveBeenCalledWith({ ...cost, endMonth: '2026-04-01' })
    expect(q.amount.values).toHaveBeenCalledWith(expect.objectContaining({ validFrom: '2026-02-01' }))
  })
  it('accepts an end month equal to the start', async () => {
    insertReturns([recurringRow({ endMonth: '2026-06-01' })])
    await expect(createRecurringCost({ ...input, endMonth: '2026-06' })).resolves.toMatchObject({ endMonth: '2026-06' })
  })
  it('rejects an end month before the start with a 400, and writes nothing', async () => {
    await expect(createRecurringCost({ ...input, endMonth: '2026-05' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.insert).not.toHaveBeenCalled()
  })
  it('throws when the cost insert returns no row', async () => {
    insertReturns([])
    await expect(createRecurringCost(input)).rejects.toThrow('Insert returned no row')
  })
  it('throws when the amount insert returns no row', async () => {
    insertReturns([recurringRow()], [])
    await expect(createRecurringCost(input)).rejects.toThrow('Insert returned no row')
  })
})

describe('createPurchase', () => {
  const input = { name: 'Laptop', amount: 1200, category: 'appliances', business: true, date: '2026-03-14' } as const
  it('returns the stored row as a purchase', async () => {
    const q = query([purchaseRow()])
    db.insert.mockReturnValueOnce(q)
    const result = await createPurchase(input)
    expect(q.values).toHaveBeenCalledWith(input)
    expect(result).toMatchObject({ id: 2, kind: 'purchase', name: 'Laptop' })
  })
  it('throws when the insert returns no row', async () => {
    db.insert.mockReturnValueOnce(query([]))
    await expect(createPurchase(input)).rejects.toThrow('Insert returned no row')
  })
})

describe('deleteRecurringCost', () => {
  it('returns true when a row was deleted', async () => {
    db.delete.mockReturnValueOnce(query([{ id: 1 }]))
    expect(await deleteRecurringCost(1)).toBe(true)
  })
  it('returns false for an unknown id', async () => {
    db.delete.mockReturnValueOnce(query([]))
    expect(await deleteRecurringCost(99)).toBe(false)
  })
})

describe('deletePurchase', () => {
  it('returns true when a row was deleted', async () => {
    db.delete.mockReturnValueOnce(query([{ id: 2 }]))
    expect(await deletePurchase(2)).toBe(true)
  })
  it('returns false for an unknown id', async () => {
    db.delete.mockReturnValueOnce(query([]))
    expect(await deletePurchase(99)).toBe(false)
  })
})

describe('updateRecurringCost', () => {
  const history = [
    amountRow(),
    amountRow({ id: 11, validFrom: '2026-05-01', amount: 850 }),
    amountRow({ id: 12, validFrom: '2026-09-01', amount: 900 }),
  ]

  it('returns undefined for an unknown id and writes nothing', async () => {
    db.select.mockReturnValueOnce(query([]))
    expect(await updateRecurringCost(99, { name: 'Flat' })).toBeUndefined()
    expect(db.update).not.toHaveBeenCalled()
  })
  it('merges the patch into the stored row', async () => {
    selectReturns([recurringRow()])
    const q = updateReturns([recurringRow()])
    const result = await updateRecurringCost(1, { amount: 900 })
    expect(q.cost.set).toHaveBeenCalledWith(expect.objectContaining({ name: 'Rent', interval: 'monthly' }))
    expect(q.cost.set.mock.calls[0]![0]).not.toHaveProperty('amount')
    expect(q.amount.set).toHaveBeenCalledWith({ amount: 900 })
    expect(result).toMatchObject({ id: 1, kind: 'recurring', amount: 900 })
  })
  it('changes only the amount valid now', async () => {
    selectReturns([recurringRow()], history)
    updateReturns([recurringRow()])
    const result = await updateRecurringCost(1, { amount: 860 })
    expect(result!.amounts.map((entry) => entry.amount)).toEqual([800, 860, 900])
  })
  it('changes the first amount of a cost that has not started', async () => {
    selectReturns([recurringRow()], [amountRow({ validFrom: '2026-09-01' })])
    updateReturns([recurringRow()])
    const result = await updateRecurringCost(1, { amount: 860 })
    expect(result!.amounts).toEqual([{ validFrom: '2026-09', amount: 860 }])
  })
  it('changes the amount valid in the end month of a cost that has ended', async () => {
    selectReturns([recurringRow({ endMonth: '2026-05-01' })], history)
    updateReturns([recurringRow({ endMonth: '2026-05-01' })])
    const result = await updateRecurringCost(1, { amount: 950 })
    expect(result!.amounts.map((entry) => entry.amount)).toEqual([800, 950, 900])
  })
  it('keeps the current amount when the patch has none', async () => {
    selectReturns([recurringRow()], history)
    const q = updateReturns([recurringRow()])
    await updateRecurringCost(1, { name: 'Flat' })
    expect(q.amount.set).toHaveBeenCalledWith({ amount: 850 })
  })
  it('sets, keeps and removes the end month', async () => {
    for (const [stored, patch, written] of [
      [null, { endMonth: '2026-08' }, '2026-08-01'],
      ['2026-08-01', { name: 'Flat' }, '2026-08-01'],
      ['2026-08-01', { endMonth: null }, null],
    ] as const) {
      selectReturns([recurringRow({ endMonth: stored })])
      const q = updateReturns([recurringRow({ endMonth: written })])
      await updateRecurringCost(1, patch)
      expect(q.cost.set).toHaveBeenCalledWith(expect.objectContaining({ endMonth: written }))
    }
  })
  it('rejects an end month before the start with a 400, and writes nothing', async () => {
    selectReturns([recurringRow()])
    await expect(updateRecurringCost(1, { endMonth: '2025-12' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.update).not.toHaveBeenCalled()
  })
  it('never writes the id back into the row', async () => {
    selectReturns([recurringRow()])
    const q = updateReturns([recurringRow()])
    await updateRecurringCost(1, { name: 'Flat' })
    expect(q.cost.set.mock.calls[0]![0]).not.toHaveProperty('id')
  })
  it('keeps the stored due month when the patch does not touch it', async () => {
    selectReturns([recurringRow({ interval: 'yearly', dueMonth: 3 })])
    const q = updateReturns([recurringRow({ interval: 'yearly', dueMonth: 3, name: 'Flat' })])
    await updateRecurringCost(1, { name: 'Flat' })
    expect(q.cost.set).toHaveBeenCalledWith(expect.objectContaining({ interval: 'yearly', dueMonth: 3 }))
  })
  it('writes a null due month when the cost becomes monthly', async () => {
    selectReturns([recurringRow({ interval: 'yearly', dueMonth: 3 })])
    const q = updateReturns([recurringRow()])
    await updateRecurringCost(1, { interval: 'monthly' })
    expect(q.cost.set).toHaveBeenCalledWith(expect.objectContaining({ interval: 'monthly', dueMonth: null }))
  })
  it('lets the patch set a due month together with a new interval', async () => {
    selectReturns([recurringRow()])
    const q = updateReturns([recurringRow({ interval: 'quarterly', dueMonth: 2 })])
    await updateRecurringCost(1, { interval: 'quarterly', dueMonth: 2 })
    expect(q.cost.set).toHaveBeenCalledWith(expect.objectContaining({ interval: 'quarterly', dueMonth: 2 }))
  })
  it('rejects with a 400 when the merged cost is invalid, and writes nothing', async () => {
    selectReturns([recurringRow()])
    await expect(updateRecurringCost(1, { interval: 'yearly' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.update).not.toHaveBeenCalled()
  })
  it('throws when the update returns no row', async () => {
    selectReturns([recurringRow()])
    updateReturns([])
    await expect(updateRecurringCost(1, { name: 'Flat' })).rejects.toThrow('Update returned no row')
  })
})

describe('updatePurchase', () => {
  it('returns the updated purchase', async () => {
    const q = query([purchaseRow({ amount: 999 })])
    db.update.mockReturnValueOnce(q)
    const result = await updatePurchase(2, { amount: 999 })
    expect(q.set).toHaveBeenCalledWith({ amount: 999 })
    expect(result).toMatchObject({ id: 2, kind: 'purchase', amount: 999 })
  })
  it('returns undefined for an unknown id', async () => {
    db.update.mockReturnValueOnce(query([]))
    expect(await updatePurchase(99, { amount: 999 })).toBeUndefined()
  })
})

// January 800, July 900.
const twoAmounts = [amountRow(), amountRow({ id: 11, validFrom: '2026-07-01', amount: 900 })]

describe('createAmount', () => {
  it('returns undefined for an unknown cost and writes nothing', async () => {
    db.select.mockReturnValueOnce(query([]))
    expect(await createAmount(99, { amount: 1, validFrom: '2026-07' })).toBeUndefined()
    expect(db.insert).not.toHaveBeenCalled()
  })
  it('adds the entry and returns the history oldest first', async () => {
    selectReturns([recurringRow()], twoAmounts)
    const q = query([amountRow({ id: 12, validFrom: '2026-03-01', amount: 850 })])
    db.insert.mockReturnValueOnce(q)
    const result = await createAmount(1, { amount: 850, validFrom: '2026-03' })
    expect(q.values).toHaveBeenCalledWith({ recurringCostId: 1, validFrom: '2026-03-01', amount: 850 })
    expect(result!.amounts.map((entry) => entry.validFrom)).toEqual(['2026-01', '2026-03', '2026-07'])
    expect(result!.amount).toBe(850)
  })
  it('rejects a second entry in a month with a 400', async () => {
    selectReturns([recurringRow()], twoAmounts)
    await expect(createAmount(1, { amount: 1, validFrom: '2026-07' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.insert).not.toHaveBeenCalled()
  })
  it('throws when the insert returns no row', async () => {
    selectReturns([recurringRow()])
    db.insert.mockReturnValueOnce(query([]))
    await expect(createAmount(1, { amount: 1, validFrom: '2026-07' })).rejects.toThrow('Insert returned no row')
  })
})

describe('updateAmount', () => {
  it('returns undefined for an unknown cost or month and writes nothing', async () => {
    db.select.mockReturnValueOnce(query([]))
    expect(await updateAmount(99, '2026-01', { amount: 1 })).toBeUndefined()
    selectReturns([recurringRow()])
    expect(await updateAmount(1, '2030-01', { amount: 1 })).toBeUndefined()
    expect(db.update).not.toHaveBeenCalled()
  })
  it('changes the amount of one month', async () => {
    selectReturns([recurringRow()], twoAmounts)
    const q = query([])
    db.update.mockReturnValueOnce(q)
    const result = await updateAmount(1, '2026-07', { amount: 950 })
    expect(q.set).toHaveBeenCalledWith({ validFrom: '2026-07-01', amount: 950 })
    expect(result!.amounts).toEqual([{ validFrom: '2026-01', amount: 800 }, { validFrom: '2026-07', amount: 950 }])
  })
  it('moves an entry and keeps its amount', async () => {
    selectReturns([recurringRow()], twoAmounts)
    const q = query([])
    db.update.mockReturnValueOnce(q)
    const result = await updateAmount(1, '2026-07', { validFrom: '2025-12' })
    expect(q.set).toHaveBeenCalledWith({ validFrom: '2025-12-01', amount: 900 })
    expect(result!.amounts.map((entry) => entry.validFrom)).toEqual(['2025-12', '2026-01'])
  })
  it('rejects a move to a taken month with a 400', async () => {
    selectReturns([recurringRow()], twoAmounts)
    await expect(updateAmount(1, '2026-07', { validFrom: '2026-01' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.update).not.toHaveBeenCalled()
  })
  it('rejects a start after the end month with a 400', async () => {
    selectReturns([recurringRow({ endMonth: '2026-03-01' })])
    await expect(updateAmount(1, '2026-01', { validFrom: '2026-04' })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.update).not.toHaveBeenCalled()
  })
})

describe('deleteAmount', () => {
  it('returns false for an unknown cost or month and deletes nothing', async () => {
    db.select.mockReturnValueOnce(query([]))
    expect(await deleteAmount(99, '2026-01')).toBe(false)
    selectReturns([recurringRow()], twoAmounts)
    expect(await deleteAmount(1, '2030-01')).toBe(false)
    expect(db.delete).not.toHaveBeenCalled()
  })
  it('deletes the entry', async () => {
    selectReturns([recurringRow()], twoAmounts)
    db.delete.mockReturnValueOnce(query([]))
    expect(await deleteAmount(1, '2026-07')).toBe(true)
    expect(db.delete).toHaveBeenCalledTimes(1)
  })
  it('rejects deleting the last entry with a 400', async () => {
    selectReturns([recurringRow()])
    await expect(deleteAmount(1, '2026-01')).rejects.toMatchObject({ statusCode: 400 })
    expect(db.delete).not.toHaveBeenCalled()
  })
  it('rejects deleting the first entry when the cost would end before it starts', async () => {
    selectReturns([recurringRow({ endMonth: '2026-03-01' })], twoAmounts)
    await expect(deleteAmount(1, '2026-01')).rejects.toMatchObject({ statusCode: 400 })
    expect(db.delete).not.toHaveBeenCalled()
  })
})
