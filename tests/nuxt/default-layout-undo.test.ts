import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { RecurringCost, Stored } from '~~/shared/types/calculation'
import DefaultLayout from '~/layouts/default.vue'
import CostForm from '~/components/CostForm.vue'

const { addToast, fetchMock } = vi.hoisted(() => ({ addToast: vi.fn(), fetchMock: vi.fn() }))
mockNuxtImport('useToast', () => () => ({ add: addToast }))
mockNuxtImport('$fetch', () => fetchMock)
mockNuxtImport('useCostLists', () => () => ({ retry: vi.fn() }))

const rent: Stored<RecurringCost> = {
  id: 3, kind: 'recurring', name: 'Rent', amount: 800, amounts: [{ validFrom: '2026-01', amount: 800 }], category: 'housing', business: false, interval: 'monthly',
}

beforeEach(() => {
  fetchMock.mockReset()
  addToast.mockReset()
})

describe('default layout undo', () => {
  // Edits `previous` in the dialog, then clicks Undo in the toast and returns what was patched.
  async function undoEdit(previous: Stored<RecurringCost>) {
    const wrapper = await mountSuspended(DefaultLayout)
    useCostDialog().openEdit(previous)
    await vi.waitFor(() => expect(wrapper.findComponent(CostForm).exists()).toBe(true))
    wrapper.findComponent(CostForm).vm.$emit('saved', { ...previous, endMonth: '2026-06' })
    await vi.waitFor(() => expect(addToast).toHaveBeenCalled())
    await addToast.mock.calls[0]![0].actions[0].onClick()
    wrapper.unmount()
    return fetchMock.mock.calls[0]![1].body
  }

  it('removes an end month the edit had added', async () => {
    expect((await undoEdit(rent)).endMonth).toBeNull()
  })
  it('restores the end month the cost had', async () => {
    expect((await undoEdit({ ...rent, endMonth: '2026-12' })).endMonth).toBe('2026-12')
  })
  it('sends no amount, so the price history stays as it is', async () => {
    expect(await undoEdit(rent)).not.toHaveProperty('amount')
  })
})
