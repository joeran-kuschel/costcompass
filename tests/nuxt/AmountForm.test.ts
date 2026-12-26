import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import type { RecurringCost, Stored } from '~~/shared/types/calculation'
import AmountForm from '~/components/AmountForm.vue'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
mockNuxtImport('$fetch', () => fetchMock)

// 800 from January 2025, 900 from July 2026.
const rent: Stored<RecurringCost> = {
  id: 3, kind: 'recurring', name: 'Rent', amount: 900, amounts: [{ validFrom: '2025-01', amount: 800 }, { validFrom: '2026-07', amount: 900 }], category: 'housing', business: false, interval: 'monthly',
}

type Vm = { state: { amount?: number, validFrom?: string } }
async function mount(amount?: number, validFrom?: string) {
  const wrapper = await mountSuspended(AmountForm, { props: { cost: rent } })
  Object.assign((wrapper.vm as unknown as Vm).state, { amount, validFrom })
  await nextTick()
  return wrapper
}
const submit = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.find('form').trigger('submit')
const preview = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.find('p[aria-live]').text()

beforeEach(() => fetchMock.mockReset())

describe('AmountForm preview', () => {
  it('names the old amount until the month before and the new one from the month', async () => {
    expect(preview(await mount(950, '2027-01'))).toBe('Until December 2026: €900.00. From January 2027: €950.00.')
  })
  it('ends the new amount before the next entry', async () => {
    expect(preview(await mount(850, '2026-03'))).toBe('Until February 2026: €800.00. From March 2026 to June 2026: €850.00.')
  })
  it('says that the cost starts earlier for a month before the first entry', async () => {
    expect(preview(await mount(700, '2024-11'))).toBe('The cost now starts in November 2024. From November 2024 to December 2024: €700.00.')
  })
})

describe('AmountForm saving', () => {
  it('adds an entry and emits the updated cost', async () => {
    fetchMock.mockResolvedValue(rent)
    const wrapper = await mount(950, '2027-01')
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.emitted('saved')).toEqual([[rent]]))
    expect(fetchMock).toHaveBeenCalledWith('/api/recurring-costs/3/amounts', { method: 'POST', body: { amount: 950, validFrom: '2027-01' } })
  })
  it('refuses a month that already has an amount', async () => {
    const wrapper = await mount(950, '2026-07')
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.text()).toContain('July 2026 already has an amount. Edit it instead.'))
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('keeps the input and shows a banner when the request fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mount(950, '2027-01')
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect((wrapper.vm as unknown as Vm).state.amount).toBe(950)
    expect(wrapper.emitted('saved')).toBeUndefined()
  })
})

describe('AmountForm editing an entry', () => {
  const july = rent.amounts[1]!
  const edit = async (cost: Stored<RecurringCost> = rent, entry = july) => mountSuspended(AmountForm, { props: { cost, entry } })

  it('is prefilled and does not report its own month as taken', async () => {
    const wrapper = await edit()
    expect((wrapper.vm as unknown as Vm).state).toEqual({ amount: 900, validFrom: '2026-07' })
    expect(wrapper.find('h3').text()).toBe('Edit amount')
    expect(preview(wrapper)).toBe('Until June 2026: €800.00. From July 2026: €900.00.')
  })
  it('patches the entry under its old month', async () => {
    fetchMock.mockResolvedValueOnce(rent)
    const wrapper = await edit()
    ;(wrapper.vm as unknown as Vm).state.validFrom = '2026-08'
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.emitted('saved')).toHaveLength(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/recurring-costs/3/amounts/2026-07', { method: 'PATCH', body: { amount: 900, validFrom: '2026-08' } })
  })
  it('refuses to move the first entry past the end month', async () => {
    const wrapper = await edit({ ...rent, endMonth: '2025-06' }, rent.amounts[0])
    ;(wrapper.vm as unknown as Vm).state.validFrom = '2025-09'
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.text()).toContain('The end month cannot be before the start.'))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
