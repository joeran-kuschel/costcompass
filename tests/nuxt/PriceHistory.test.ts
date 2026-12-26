import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { RecurringCost, Stored } from '~~/shared/types/calculation'
import PriceHistory from '~/components/PriceHistory.vue'

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }))
mockNuxtImport('$fetch', () => fetchMock)

// 800 from January 2024, 850 from July 2024, 900 from January of next year.
const next = new Date().getUTCFullYear() + 1
const rent: Stored<RecurringCost> = {
  id: 3, kind: 'recurring', name: 'Rent', amount: 850,
  amounts: [{ validFrom: '2024-01', amount: 800 }, { validFrom: '2024-07', amount: 850 }, { validFrom: `${next}-01`, amount: 900 }],
  category: 'housing', business: false, interval: 'monthly',
}
const mount = (cost: Stored<RecurringCost> = rent) => mountSuspended(PriceHistory, { props: { cost }, attachTo: document.body })
type Wrapper = Awaited<ReturnType<typeof mount>>
const rows = (wrapper: Wrapper) => wrapper.findAll('li')
const button = (wrapper: Wrapper, name: string) => wrapper.findAll('button').find(b => b.attributes('aria-label') === name || b.text() === name)!

beforeEach(() => fetchMock.mockReset())

describe('PriceHistory rows', () => {
  it('lists the entries newest first with their periods and states', async () => {
    const wrapper = await mount()
    const texts = rows(wrapper).map(row => row.findAll('p').map(p => p.text()))
    expect(texts).toEqual([
      ['€900.00 · Upcoming', `From January ${next}`],
      ['€850.00 · Current', `July 2024 to December ${next - 1}`],
      ['€800.00', 'January 2024 to June 2024'],
    ])
    wrapper.unmount()
  })
  it('has no current entry for an ended cost and runs the last one to the end month', async () => {
    const wrapper = await mount({ ...rent, amounts: rent.amounts.slice(0, 2), endMonth: '2024-09' })
    expect(rows(wrapper)[0]!.text()).toContain('July 2024 to September 2024')
    expect(wrapper.text()).not.toContain('Current')
    wrapper.unmount()
  })
  it('offers no delete for the only entry and says why', async () => {
    const wrapper = await mount({ ...rent, amounts: rent.amounts.slice(0, 1) })
    expect(button(wrapper, 'Delete amount from January 2024')).toBeUndefined()
    expect(wrapper.text()).toContain('A cost needs at least one amount')
    wrapper.unmount()
  })
  it('reports the entry to edit', async () => {
    const wrapper = await mount()
    await button(wrapper, 'Edit amount from July 2024').trigger('click')
    expect(wrapper.emitted('edit')).toEqual([[rent.amounts[1]]])
    wrapper.unmount()
  })
})

describe('PriceHistory delete', () => {
  const trash = 'Delete amount from July 2024'

  it('asks first, and "Keep" returns the focus without deleting', async () => {
    const wrapper = await mount()
    await button(wrapper, trash).trigger('click')
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('Keep'))
    await button(wrapper, 'Keep').trigger('click')
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe(trash))
    expect(fetchMock).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('deletes after the confirmation', async () => {
    fetchMock.mockResolvedValueOnce(undefined)
    const wrapper = await mount()
    await button(wrapper, trash).trigger('click')
    await button(wrapper, 'Delete').trigger('click')
    await vi.waitFor(() => expect(wrapper.emitted('deleted')).toHaveLength(1))
    expect(fetchMock).toHaveBeenCalledWith('/api/recurring-costs/3/amounts/2024-07', { method: 'DELETE' })
    wrapper.unmount()
  })
  it('shows a banner when the request fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('boom'))
    const wrapper = await mount()
    await button(wrapper, trash).trigger('click')
    await button(wrapper, 'Delete').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').text()).toContain('Could not delete the amount.'))
    expect(wrapper.emitted('deleted')).toBeUndefined()
    wrapper.unmount()
  })
})
