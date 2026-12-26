import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import CostsPage from '~/pages/costs.vue'

const { addToast } = vi.hoisted(() => ({ addToast: vi.fn() }))
mockNuxtImport('useToast', () => () => ({ add: addToast }))

// The page talks to the real $fetch; the endpoints below stand in for the API and record what arrives.
const deleteCalls: string[] = []
// The URLs of successful DELETEs; the list endpoints leave those rows out, as the real API does.
const deleted: string[] = []
let failDelete = false
// When set, a DELETE waits for this promise, so a test can act while the request is in flight.
let holdDelete: Promise<void> | null = null
for (const url of ['/api/recurring-costs/1', '/api/recurring-costs/4', '/api/purchases/2']) {
  registerEndpoint(url, {
    method: 'DELETE',
    handler: async () => {
      deleteCalls.push(url)
      if (holdDelete) await holdDelete
      if (failDelete) throw new Error('boom')
      deleted.push(url)
      return ''
    },
  })
}

const RECURRING = [
  { id: 1, kind: 'recurring', name: 'Rent', amount: 800, amounts: [{ validFrom: '2026-01', amount: 800 }], category: 'housing', business: false, interval: 'monthly' },
  { id: 4, kind: 'recurring', name: 'Liability insurance', amount: 90, amounts: [{ validFrom: '2026-01', amount: 90 }], category: 'insurance', business: true, interval: 'yearly', dueMonth: 3 },
]
const PURCHASES = [
  { id: 2, kind: 'purchase', name: 'Laptop', amount: 1200.5, category: 'appliances', business: true, date: '2026-03-14' },
]
// A test can narrow the lists and mount the page again.
let recurringRows = RECURRING
let purchaseRows = PURCHASES
registerEndpoint('/api/recurring-costs', () => recurringRows.filter(row => !deleted.includes(`/api/recurring-costs/${row.id}`)))
registerEndpoint('/api/purchases', () => purchaseRows.filter(row => !deleted.includes(`/api/purchases/${row.id}`)))

let wrapper: Awaited<ReturnType<typeof mountSuspended>>

beforeEach(async () => {
  deleteCalls.length = 0
  deleted.length = 0
  recurringRows = RECURRING
  purchaseRows = PURCHASES
  failDelete = false
  holdDelete = null
  addToast.mockReset()
  wrapper = await mountSuspended(CostsPage)
})
afterEach(() => {
  wrapper.unmount()
  useCostDialog().close()
  // The summary tests change the selected year and the cached lists; start the next test without them.
  clearNuxtState(['year'])
  clearNuxtData()
})

// Modals are teleported to the body, so their content is not inside the wrapper.
const body = () => document.body
const button = (text: string) =>
  [...body().querySelectorAll('button')].find(b => b.textContent?.trim() === text)
const input = (name: string) => body().querySelector<HTMLInputElement>(`input[name="${name}"]`)
const click = async (element: Element | null | undefined) => {
  expect(element).toBeTruthy()
  ;(element as HTMLElement).click()
  await nextTick()
}

describe('costs page table', () => {
  it('lists recurring costs and purchases together', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const text = wrapper.find('tbody').text()
    expect(text).toContain('Rent')
    expect(text).toContain('Liability insurance')
    expect(text).toContain('Laptop')
  })
  it('formats the amount as euros and describes when each cost falls', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const text = wrapper.find('tbody').text()
    expect(text).toContain('€800.00')
    expect(text).toContain('€1,200.50')
    expect(text).toContain('Yearly, March')
    expect(text).toMatch(/3\/14\/2026/)
  })
  it('puts edit before delete in every row, both as neutral icon buttons', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    for (const row of wrapper.findAll('tbody tr')) {
      const labels = row.findAll('td').at(-1)!.findAll('button').map(button => button.attributes('aria-label'))
      expect(labels).toHaveLength(2)
      expect(labels[0]).toMatch(/^Edit /)
      expect(labels[1]).toMatch(/^Delete /)
    }
    // The red of a delete action belongs to the confirmation dialog, not to the row (BDesktopCosts mock).
    // Both buttons get the same look, so the classes of the two are the same.
    const classesOf = (label: string) => wrapper.find(`button[aria-label="${label}"]`).classes().sort()
    expect(classesOf('Delete Rent')).toEqual(classesOf('Edit Rent'))
  })
  it('gives every row an edit and a delete button named after the cost', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    for (const name of ['Rent', 'Liability insurance', 'Laptop']) {
      expect(wrapper.find(`button[aria-label="Edit ${name}"]`).exists()).toBe(true)
      expect(wrapper.find(`button[aria-label="Delete ${name}"]`).exists()).toBe(true)
    }
  })
})

describe('costs page summary line', () => {
  // Rent (800 a month) and liability insurance (90 a year) recur; the laptop (1,200.50) was bought in 2026.
  // The total is shown in whole euros: 9,600 + 90 + 1,200.50 = 10,890.50, so "€10,891".
  const line = () => wrapper.find('header p')
  async function showYear(year: number) {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    useYear().year.value = year
    await nextTick()
  }

  it('counts the recurring costs and purchases and names the total of the year', async () => {
    await showYear(2026)
    expect(line().text().replace(/\s+/g, ' ')).toBe('2 recurring costs and 1 one-off cost · €10,891 in 2026')
  })
  it('sets only the amount in bold', async () => {
    await showYear(2026)
    expect(line().find('b').text()).toBe('€10,891')
    expect(line().find('b').classes()).toContain('font-extrabold')
  })
  it('sits in the page header, below the heading', async () => {
    await showYear(2026)
    // The heading shares a row with the phone search button; the summary line follows that row.
    expect(wrapper.find('header > div > h1').text()).toBe('Costs')
    expect(wrapper.find('header > div + p').exists()).toBe(true)
  })
  it('counts all costs, but adds up only the purchases of the year it names', async () => {
    // 2025 is no year with data here, so it falls back to the current year, like the dashboard.
    useYear().year.value = 2025
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await nextTick()
    const current = new Date().getUTCFullYear()
    expect(line().text()).toContain(`in ${current}`)
    expect(line().text()).toContain('2 recurring costs and 1 one-off cost')
  })
  it('updates when the lists change', async () => {
    await showYear(2026)
    const { recurring } = useCostLists()
    recurring.value = recurring.value!.filter(cost => cost.name !== 'Rent')
    await nextTick()
    expect(line().text().replace(/\s+/g, ' ')).toBe('1 recurring cost and 1 one-off cost · €1,291 in 2026')
  })
  it('uses the singular, the plural and the plural for zero', () => {
    const { t } = useNuxtApp().$i18n
    expect([0, 1, 2].map(n => t('costs.summary.recurring', n))).toEqual(['0 recurring costs', '1 recurring cost', '2 recurring costs'])
    expect([0, 1, 2].map(n => t('costs.summary.purchases', n))).toEqual(['0 one-off costs', '1 one-off cost', '2 one-off costs'])
  })
  it('has German forms with a singular that reads right', async () => {
    const { t, setLocale } = useNuxtApp().$i18n
    await setLocale('de')
    try {
      expect([0, 1, 2].map(n => t('costs.summary.recurring', n))).toEqual(['0 wiederkehrende Posten', '1 wiederkehrender Posten', '2 wiederkehrende Posten'])
      expect([0, 1, 2].map(n => t('costs.summary.purchases', n))).toEqual(['0 einmalige Posten', '1 einmaliger Posten', '2 einmalige Posten'])
      await showYear(2026)
      expect(line().text().replace(/\s+/g, ' ')).toBe('2 wiederkehrende Posten und 1 einmaliger Posten · 10.891 € im Jahr 2026')
    } finally {
      await setLocale('en')
    }
  })
})

describe('costs page name column', () => {
  // Rows are sorted by name: Laptop, Liability insurance, Rent.
  const nameCell = (index: number) => wrapper.findAll('tbody tr')[index]!.findAll('td')[0]!
  it('shows a hidden category badge, the name and the category as a caption', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const cell = nameCell(2)
    expect(cell.find('.category-disc').attributes('aria-hidden')).toBe('true')
    expect(cell.find('.category-disc').attributes('style')).toContain('--category-size: 40px')
    expect(cell.find('p').text()).toBe('Rent')
    expect(cell.findAll('p')[1]!.text()).toBe('Housing')
  })
  it('lets the name and the business badge wrap, so long names do not widen the table', async () => {
    // jsdom has no layout: this checks the classes; the widths are checked in the browser.
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const cell = nameCell(1)
    expect(cell.find('div').classes()).toContain('whitespace-normal')
    expect(cell.find('p').classes()).toContain('flex-wrap')
    const whenCell = wrapper.findAll('tbody tr')[1]!.findAll('td')[2]!
    expect(whenCell.find('span').classes()).toContain('whitespace-normal')
  })
  it('marks business costs with the business badge and no other row', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    expect(nameCell(0).find('p').text()).toContain('Business')
    expect(nameCell(1).find('p').text()).toContain('Business')
    expect(nameCell(2).text()).not.toContain('Business')
  })
})

describe('costs page kind column', () => {
  // Rows are sorted by name: Laptop (purchase), Liability insurance and Rent (recurring). Kind is the second column.
  const kindCell = (index: number) => wrapper.findAll('tbody tr')[index]!.findAll('td')[1]!
  const iconIn = (cell: ReturnType<typeof kindCell>, icon: string) => cell.find(`[class*="i-lucide:${icon}"], [class*="i-lucide-${icon}"]`)

  it('shows the repeat icon for recurring costs and the shopping bag for purchases', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    expect(iconIn(kindCell(0), 'shopping-bag').exists()).toBe(true)
    expect(iconIn(kindCell(1), 'repeat').exists()).toBe(true)
    expect(iconIn(kindCell(2), 'repeat').exists()).toBe(true)
    expect(iconIn(kindCell(0), 'repeat').exists()).toBe(false)
  })
  it('keeps the icon decorative and the kind as text', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    expect(iconIn(kindCell(0), 'shopping-bag').attributes('aria-hidden')).toBe('true')
    expect(iconIn(kindCell(2), 'repeat').attributes('aria-hidden')).toBe('true')
    expect(kindCell(0).text()).toBe('One-off')
    expect(kindCell(2).text()).toBe('Recurring')
  })
  it('uses the same icons as the month page', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const { kindIcon } = useKind()
    expect(kindCell(0).find(`[class*="${kindIcon('purchase').replace('i-lucide-', '')}"]`).exists()).toBe(true)
    expect(kindCell(2).find(`[class*="${kindIcon('recurring').replace('i-lucide-', '')}"]`).exists()).toBe(true)
  })
  it('has German kind names next to the icons', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await useNuxtApp().$i18n.setLocale('de')
    try {
      // German sorts the same way here: Laptop, Liability insurance, Rent.
      await vi.waitFor(() => expect(kindCell(0).text()).toBe('Einmalig'))
      expect(kindCell(2).text()).toBe('Wiederkehrend')
      expect(iconIn(kindCell(0), 'shopping-bag').exists()).toBe(true)
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page sort announcement', () => {
  // The sortable headers are Name, Kind and Amount, in that order; the table starts sorted by name without a sort state.
  const sortButton = (index: number) => wrapper.findAll('th button')[index]!
  const announcement = () => wrapper.find('div[class*="sm:block"] > p[role="status"]')
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }

  it('says nothing before the first sort', async () => {
    await loaded()
    expect(announcement().text()).toBe('')
  })
  it('announces the first click on Name, although the rows already are in that order', async () => {
    await loaded()
    await sortButton(0).trigger('click')
    expect(announcement().text()).toBe('Sorted by Name, ascending')
  })
  it('announces the change of direction on the second click', async () => {
    await loaded()
    await sortButton(0).trigger('click')
    await sortButton(0).trigger('click')
    expect(announcement().text()).toBe('Sorted by Name, descending')
  })
  it('names the column that was clicked', async () => {
    await loaded()
    await sortButton(1).trigger('click')
    expect(announcement().text()).toBe('Sorted by Kind, ascending')
    await sortButton(2).trigger('click')
    expect(announcement().text()).toBe('Sorted by Amount, ascending')
  })
  it('starts ascending when another column is chosen after a descending sort', async () => {
    await loaded()
    await sortButton(0).trigger('click')
    await sortButton(0).trigger('click')
    await sortButton(2).trigger('click')
    expect(announcement().text()).toBe('Sorted by Amount, ascending')
  })
  it('keeps the announcement when the filter changes', async () => {
    await loaded()
    await sortButton(2).trigger('click')
    await wrapper.find('input[type="search"]').setValue('rent')
    expect(announcement().text()).toBe('Sorted by Amount, ascending')
  })
  it('is hidden from sight and cannot take focus', async () => {
    await loaded()
    expect(announcement().classes()).toContain('sr-only')
    expect(announcement().attributes('tabindex')).toBeUndefined()
  })
  it('follows a change of language', async () => {
    await loaded()
    await sortButton(2).trigger('click')
    await sortButton(2).trigger('click')
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(announcement().text()).toBe('Absteigend nach Betrag sortiert'))
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page kind filter', () => {
  // Two recurring costs (Liability insurance, Rent) and one purchase (Laptop); rows are sorted by name.
  const group = () => wrapper.find('[role="group"]')
  const chips = () => group().findAll('button')
  const chip = (label: string) => chips().find(c => c.text() === label)
  // The name is the first text in the cell; the business badge follows it.
  const names = () => wrapper.findAll('tbody tr').map(row => row.find('td p').element.firstChild!.textContent!.trim())
  const status = () => wrapper.find('[role="status"]')
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }

  it('is a group labelled "Show" with three chips and their counts', async () => {
    await loaded()
    expect(group().attributes('aria-label')).toBe('Show')
    expect(chips().map(c => c.text())).toEqual(['All 3', 'Recurring 2', 'One-off 1'])
  })
  it('selects "All" by default and shows every cost', async () => {
    await loaded()
    expect(chips().map(c => c.attributes('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('shows only the recurring costs', async () => {
    await loaded()
    await chip('Recurring 2')!.trigger('click')
    expect(names()).toEqual(['Liability insurance', 'Rent'])
  })
  it('shows only the purchases', async () => {
    await loaded()
    await chip('One-off 1')!.trigger('click')
    expect(names()).toEqual(['Laptop'])
  })
  it('shows every cost again after "All"', async () => {
    await loaded()
    await chip('One-off 1')!.trigger('click')
    await chip('All 3')!.trigger('click')
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('presses exactly one chip at a time and marks it with a check icon, not by colour alone', async () => {
    await loaded()
    await chip('Recurring 2')!.trigger('click')
    expect(chips().map(c => c.attributes('aria-pressed'))).toEqual(['false', 'true', 'false'])
    expect(chips().map(c => c.find('[class*="check"]').exists())).toEqual([false, true, false])
  })
  it('gives every chip a primary focus outline', async () => {
    await loaded()
    for (const c of chips()) {
      expect(c.classes()).toContain('focus-visible:outline-primary')
    }
  })
  it('keeps the counts of all costs whatever chip is pressed', async () => {
    await loaded()
    await chip('One-off 1')!.trigger('click')
    expect(chips().map(c => c.text())).toEqual(['All 3', 'Recurring 2', 'One-off 1'])
  })
  it('announces how many costs are shown', async () => {
    await loaded()
    expect(status().text()).toBe('3 costs shown')
    await chip('One-off 1')!.trigger('click')
    expect(status().text()).toBe('1 cost shown')
  })
  it('keeps the sort of the table when the filter changes', async () => {
    await loaded()
    await wrapper.find('th button').trigger('click')
    await wrapper.find('th button').trigger('click')
    expect(names()).toEqual(['Rent', 'Liability insurance', 'Laptop'])
    await chip('Recurring 2')!.trigger('click')
    expect(names()).toEqual(['Rent', 'Liability insurance'])
  })
  it('has German labels and counts', async () => {
    await loaded()
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(group().attributes('aria-label')).toBe('Anzeigen'))
      expect(chips().map(c => c.text())).toEqual(['Alle 3', 'Wiederkehrend 2', 'Einmalig 1'])
      expect(status().text()).toBe('3 Posten angezeigt')
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page category filter', () => {
  // Rent is housing and recurring, Liability insurance is insurance and recurring, the laptop is appliances and a purchase.
  const kindGroup = () => wrapper.find('[role="group"][aria-label="Show"]')
  const group = () => wrapper.find('[role="group"][aria-label="Filter by category"]')
  const chips = () => group().findAll('button')
  const chip = (name: string) => chips().find(c => c.text() === name)
  const kindChip = (label: string) => kindGroup().findAll('button').find(c => c.text() === label)
  const names = () => wrapper.findAll('tbody tr').map(row => row.find('td p').element.firstChild!.textContent!.trim())
  const status = () => wrapper.find('p[role="status"]')
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }

  it('is a group labelled "Filter by category" with one chip per category, in the CATEGORIES order', async () => {
    await loaded()
    expect(chips().map(c => c.text())).toEqual(['Housing', 'Insurance', 'Appliances', 'Food', 'Mobility'])
  })
  it('shows a decorative 28 px badge in each chip, so the name alone names the chip', async () => {
    await loaded()
    for (const c of chips()) {
      const badge = c.find('.category-disc')
      expect(badge.attributes('aria-hidden')).toBe('true')
      expect(badge.attributes('style')).toContain('--category-size: 28px')
    }
  })
  it('presses no chip and filters nothing at first', async () => {
    await loaded()
    expect(chips().map(c => c.attributes('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'false'])
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('shows only the costs of the selected category and marks the chip with a check, not by colour alone', async () => {
    await loaded()
    await chip('Insurance')!.trigger('click')
    expect(names()).toEqual(['Liability insurance'])
    expect(chip('Insurance')!.attributes('aria-pressed')).toBe('true')
    expect(chips().map(c => c.find('[class*="check"]').exists())).toEqual([false, true, false, false, false])
  })
  it('selects one category at a time', async () => {
    await loaded()
    await chip('Insurance')!.trigger('click')
    await chip('Housing')!.trigger('click')
    expect(names()).toEqual(['Rent'])
    expect(chips().map(c => c.attributes('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false'])
  })
  it('clears the filter when the selected chip is clicked again', async () => {
    await loaded()
    await chip('Housing')!.trigger('click')
    await chip('Housing')!.trigger('click')
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
    expect(chip('Housing')!.attributes('aria-pressed')).toBe('false')
  })
  it('works together with the kind chips', async () => {
    await loaded()
    await kindChip('Recurring 2')!.trigger('click')
    await chip('Insurance')!.trigger('click')
    expect(names()).toEqual(['Liability insurance'])
    await kindChip('All 3')!.trigger('click')
    await chip('Appliances')!.trigger('click')
    expect(names()).toEqual(['Laptop'])
  })
  it('leaves the counts on the kind chips at all costs', async () => {
    await loaded()
    await chip('Housing')!.trigger('click')
    expect(kindGroup().findAll('button').map(c => c.text())).toEqual(['All 3', 'Recurring 2', 'One-off 1'])
  })
  it('announces how many costs are shown', async () => {
    await loaded()
    await chip('Appliances')!.trigger('click')
    expect(status().text()).toBe('1 cost shown')
  })
  it('scrolls sideways without a scrollbar on phones and wraps from sm', async () => {
    await loaded()
    expect(group().classes()).toEqual(expect.arrayContaining(['overflow-x-auto', '[scrollbar-width:none]', 'sm:flex-wrap', 'sm:overflow-visible']))
    for (const c of chips()) expect(c.classes()).toContain('shrink-0')
  })
  it('has German labels', async () => {
    await loaded()
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(wrapper.find('[role="group"][aria-label="Nach Kategorie filtern"]').exists()).toBe(true))
      expect(wrapper.find('[role="group"][aria-label="Nach Kategorie filtern"]').findAll('button').map(c => c.text()))
        .toEqual(['Wohnen', 'Versicherung', 'Geräte', 'Essen', 'Mobilität'])
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page no match', () => {
  const card = () => wrapper.find('.card.text-center')
  const names = () => wrapper.findAll('tbody tr').map(row => row.find('td p').element.firstChild!.textContent!.trim())
  const button = (label: string) => wrapper.findAll('button').find(b => b.text() === label)
  // Housing has only Rent, a recurring cost, so One-off + Housing matches nothing.
  async function noMatch() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await button('One-off 1')!.trigger('click')
    await button('Housing')!.trigger('click')
  }
  const tableHidden = () => {
    let element: HTMLElement | null = wrapper.find('table').element
    while (element && element.style.display !== 'none') element = element.parentElement
    return element !== null
  }

  it('shows a card instead of the table when the filters match nothing', async () => {
    await noMatch()
    expect(card().find('h2').text()).toBe('No matching costs')
    expect(card().text()).toContain('Try another search or show all costs.')
    expect(tableHidden()).toBe(true)
    expect(wrapper.find('p[role="status"]').text()).toBe('0 costs shown')
  })
  it('keeps the table in the page, so the layout in main.css still finds it', async () => {
    await noMatch()
    expect(wrapper.find('table').exists()).toBe(true)
  })
  it('shows no card while costs match', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await button('Housing')!.trigger('click')
    expect(card().exists()).toBe(false)
    expect(tableHidden()).toBe(false)
  })
  it('shows no card when there are no costs at all', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    const { recurring, purchases } = useCostLists()
    recurring.value = []
    purchases.value = []
    await nextTick()
    expect(card().exists()).toBe(false)
  })
  it('clears both filters with "Show all costs"', async () => {
    await noMatch()
    await button('Show all costs')!.trigger('click')
    await nextTick()
    expect(card().exists()).toBe(false)
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
    expect(wrapper.findAll('[aria-pressed="true"]').map(b => b.text())).toEqual(['All 3'])
  })
  it('moves the focus to the "All" chip, because the button disappears with the card', async () => {
    wrapper.unmount()
    wrapper = await mountSuspended(CostsPage, { attachTo: document.body })
    await noMatch()
    await button('Show all costs')!.trigger('click')
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('All 3'))
  })
  it('moves the focus to the first category chip instead when the kind chips are hidden (phones)', async () => {
    wrapper.unmount()
    wrapper = await mountSuspended(CostsPage, { attachTo: document.body })
    await noMatch()
    // The test environment has no CSS, so the hidden "All" chip is reported as hidden by hand.
    const all = wrapper.findAll('button').find(b => b.text() === 'All 3')!.element
    all.checkVisibility = () => false
    await button('Show all costs')!.trigger('click')
    await vi.waitFor(() => expect(document.activeElement?.closest('[role="group"]')?.getAttribute('aria-label')).toBe('Filter by category'))
    expect(document.activeElement).toBe(wrapper.find('[role="group"][aria-label="Filter by category"] button').element)
  })
  it('has German texts', async () => {
    await noMatch()
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(card().find('h2').text()).toBe('Keine passenden Kosten'))
      expect(card().text()).toContain('Versuche eine andere Suche oder zeige alle Kosten an.')
      expect(card().find('button').text()).toBe('Alle Kosten anzeigen')
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page search', () => {
  // Rent is housing, Liability insurance is insurance, the laptop is appliances ("Geräte" in German).
  const field = () => wrapper.find<HTMLInputElement>('#cost-search')
  const names = () => wrapper.findAll('tbody tr').map(row => row.find('td p').element.firstChild!.textContent!.trim())
  const card = () => wrapper.find('.card.text-center')
  const button = (label: string) => wrapper.findAll('button').find(b => b.text() === label)
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }
  async function searchFor(text: string) {
    await field().setValue(text)
    await nextTick()
  }

  it('is a search input named "Search costs" with a magnifier icon', async () => {
    await loaded()
    expect(field().attributes('type')).toBe('search')
    expect(field().attributes('aria-label')).toBe('Search costs')
    expect(field().element.parentElement!.querySelector('.iconify, [class*="i-lucide-search"]')).not.toBeNull()
  })
  it('shows every cost while the search is empty', async () => {
    await loaded()
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('matches the name, ignoring case', async () => {
    await loaded()
    await searchFor('rENt')
    expect(names()).toEqual(['Rent'])
  })
  it('matches the translated category name', async () => {
    await loaded()
    await searchFor('appliances')
    expect(names()).toEqual(['Laptop'])
  })
  it('ignores spaces around the search text', async () => {
    await loaded()
    await searchFor('  laptop  ')
    expect(names()).toEqual(['Laptop'])
  })
  it('announces the number of costs found in the live region', async () => {
    await loaded()
    await searchFor('rent')
    expect(wrapper.find('p[role="status"]').text()).toBe('1 cost shown')
  })
  it('works together with the kind and category chips', async () => {
    await loaded()
    // "a" is in Laptop and Liability insurance, not in "Rent Housing".
    await searchFor('a')
    expect(names()).toEqual(['Laptop', 'Liability insurance'])
    await button('Recurring 2')!.trigger('click')
    expect(names()).toEqual(['Liability insurance'])
    await button('Housing')!.trigger('click')
    expect(card().exists()).toBe(true)
  })
  it('keeps the sort of the table', async () => {
    await loaded()
    await wrapper.findAll('thead button').find(b => b.text().startsWith('Name'))!.trigger('click')
    await wrapper.findAll('thead button').find(b => b.text().startsWith('Name'))!.trigger('click')
    expect(names()).toEqual(['Rent', 'Liability insurance', 'Laptop'])
    await searchFor('l')
    expect(names()).toEqual(['Liability insurance', 'Laptop'])
  })
  it('shows the no-match card when nothing matches, and "Show all costs" clears the search', async () => {
    await loaded()
    await searchFor('nothing like this')
    expect(card().find('h2').text()).toBe('No matching costs')
    expect(wrapper.find('p[role="status"]').text()).toBe('0 costs shown')
    await button('Show all costs')!.trigger('click')
    await nextTick()
    expect(field().element.value).toBe('')
    expect(card().exists()).toBe(false)
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('matches German category names and ignores umlauts', async () => {
    await loaded()
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(field().attributes('aria-label')).toBe('Kosten durchsuchen'))
      await searchFor('gerate')
      expect(names()).toEqual(['Laptop'])
      await searchFor('GERÄTE')
      expect(names()).toEqual(['Laptop'])
      await searchFor('versicherung')
      expect(names()).toEqual(['Liability insurance'])
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

// Below sm the field is hidden behind a round search button; jsdom has no layout, so the breakpoint is checked through the classes.
describe('costs page search on phones', () => {
  const field = () => wrapper.find<HTMLInputElement>('#cost-search')
  const toggle = () => wrapper.find('button[aria-controls="cost-search"]')
  const fieldSection = () => field().element.closest('section')!
  const names = () => wrapper.findAll('tbody tr').map(row => row.find('td p').element.firstChild!.textContent!.trim())
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }

  it('has a search button named "Search costs" that only phones see', async () => {
    await loaded()
    expect(toggle().attributes('aria-label')).toBe('Search costs')
    expect(toggle().classes()).toContain('sm:hidden')
    expect(toggle().attributes('aria-expanded')).toBe('false')
  })
  it('hides the field on phones until the button is pressed, and always shows it from sm', async () => {
    await loaded()
    expect(fieldSection().classList).toContain('hidden')
    expect(fieldSection().classList).toContain('sm:block')
    await toggle().trigger('click')
    expect(toggle().attributes('aria-expanded')).toBe('true')
    expect(fieldSection().classList).not.toContain('hidden')
  })
  it('moves the focus into the field when it opens', async () => {
    wrapper.unmount()
    wrapper = await mountSuspended(CostsPage, { attachTo: document.body })
    await loaded()
    await toggle().trigger('click')
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('cost-search'))
  })
  it('closes the field with the same button and clears the search', async () => {
    await loaded()
    await toggle().trigger('click')
    await field().setValue('rent')
    await nextTick()
    expect(names()).toEqual(['Rent'])
    await toggle().trigger('click')
    expect(toggle().attributes('aria-expanded')).toBe('false')
    expect(fieldSection().classList).toContain('hidden')
    expect(field().element.value).toBe('')
    expect(names()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
  })
  it('has a German name', async () => {
    await loaded()
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(toggle().attributes('aria-label')).toBe('Kosten durchsuchen'))
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

describe('costs page add and edit', () => {
  // The dialog itself lives in the layout (see CostDialog.test.ts); the page only asks for it.
  const dialogState = () => {
    const { open, cost, month } = useCostDialog()
    return { open: open.value, cost: cost.value, month: month.value }
  }
  const addButton = () => wrapper.findAll('button').find(b => b.text() === 'Add cost')
  it('does not ask for the dialog until a button is pressed', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    expect(dialogState().open).toBe(false)
  })
  it('has no "Add cost" button of its own, the sidebar of the layout has it', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    expect(addButton()).toBeUndefined()
  })
  it('asks for the edit dialog with the stored cost of the row when a row is edited', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await wrapper.find('button[aria-label="Edit Laptop"]').trigger('click')
    const { open, cost } = dialogState()
    expect(open).toBe(true)
    expect(cost).toMatchObject({ id: 2, kind: 'purchase', name: 'Laptop', amount: 1200.5 })
  })
  it('does not send anything when a dialog is asked for', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await wrapper.find('button[aria-label="Edit Rent"]').trigger('click')
    expect(deleteCalls).toEqual([])
  })
})

describe('costs page delete', () => {
  it('asks for confirmation first and sends nothing yet', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(body().textContent).toContain('Delete cost?'))
    expect(body().textContent).toContain('Rent')
    expect(deleteCalls).toEqual([])
  })
  it('does nothing when the confirmation is cancelled', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(body().textContent).toContain('Delete cost?'))
    await click(button('Cancel'))
    await vi.waitFor(() => expect(body().textContent).not.toContain('Delete cost?'))
    expect(deleteCalls).toEqual([])
  })
  it('DELETEs a recurring cost from /api/recurring-costs/:id after confirmation', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
    await click(button('Delete'))
    await vi.waitFor(() => expect(deleteCalls).toEqual(['/api/recurring-costs/1']))
    // Only the success message, no error toast.
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledExactlyOnceWith({ title: 'Rent deleted' }))
  })
  it('DELETEs a purchase from /api/purchases/:id after confirmation', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Laptop"]').element)
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
    await click(button('Delete'))
    await vi.waitFor(() => expect(deleteCalls).toEqual(['/api/purchases/2']))
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledExactlyOnceWith({ title: 'Laptop deleted' }))
  })
  it('announces nothing when the confirmation is cancelled', async () => {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(button('Cancel')).toBeTruthy())
    await click(button('Cancel'))
    await vi.waitFor(() => expect(body().textContent).not.toContain('Delete cost?'))
    expect(addToast).not.toHaveBeenCalled()
  })
  it('announces the delete in German', async () => {
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
      await click(wrapper.find('button[aria-label="Rent löschen"]').element)
      await vi.waitFor(() => expect(button('Löschen')).toBeTruthy())
      await click(button('Löschen'))
      await vi.waitFor(() => expect(addToast).toHaveBeenCalledExactlyOnceWith({ title: 'Rent gelöscht' }))
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
  it('shows an error toast when the delete fails', async () => {
    failDelete = true
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
    await click(button('Delete'))
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' })))
    // The error toast is the only message: no "deleted".
    expect(addToast).toHaveBeenCalledTimes(1)
  })
})

describe('costs page delete in flight', () => {
  let release: () => void
  beforeEach(() => {
    holdDelete = new Promise(resolve => { release = resolve })
  })
  async function startDelete(label: string) {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find(`button[aria-label="${label}"]`).element)
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
    await click(button('Delete'))
    await vi.waitFor(() => expect(deleteCalls).toHaveLength(1))
  }

  it('disables the Delete button while the request runs', async () => {
    await startDelete('Delete Rent')
    expect(button('Delete')?.disabled).toBe(true)
    release()
    await vi.waitFor(() => expect(button('Delete')).toBeUndefined())
  })
  it('sends exactly one DELETE when Delete is clicked twice', async () => {
    await startDelete('Delete Rent')
    // Like a double click: the second click comes before the first request has answered.
    button('Delete')?.click()
    await nextTick()
    release()
    await vi.waitFor(() => expect(button('Delete')).toBeUndefined())
    expect(deleteCalls).toEqual(['/api/recurring-costs/1'])
    // One success message and no error toast.
    expect(addToast).toHaveBeenCalledExactlyOnceWith({ title: 'Rent deleted' })
  })
  it('lets the user try again after a failed delete', async () => {
    failDelete = true
    await startDelete('Delete Rent')
    release()
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' })))
    holdDelete = null
    await click(wrapper.find('button[aria-label="Delete Rent"]').element)
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
    expect(button('Delete')?.disabled).toBe(false)
    await click(button('Delete'))
    await vi.waitFor(() => expect(deleteCalls).toHaveLength(2))
  })
})

describe('costs page delete confirmation', () => {
  const dialog = () => body().querySelector<HTMLElement>('[role="alertdialog"]')
  // The delete button is named "Delete <name>" in English and "<name> löschen" in German.
  async function openFor(name: string, label = `Delete ${name}`) {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
    await click(wrapper.find(`button[aria-label="${label}"]`).element)
    await vi.waitFor(() => expect(dialog()).not.toBeNull())
  }
  const byId = (id: string | null | undefined) => (id ? document.getElementById(id) : null)
  // German amounts have a non-breaking space before the euro sign; compare with plain spaces.
  const textOf = (element: Element) => (element.textContent ?? '').replace(/\u00a0/g, ' ')

  it('is an alert dialog named by its title and described by its message', async () => {
    await openFor('Rent')
    expect(byId(dialog()!.getAttribute('aria-labelledby'))?.textContent?.trim()).toBe('Delete cost?')
    expect(byId(dialog()!.getAttribute('aria-describedby'))?.textContent?.trim()).toBe('Rent (€800.00, monthly) will be permanently deleted.')
  })
  it('names the amount with cents and the interval of a recurring cost, without the due month', async () => {
    await openFor('Liability insurance')
    expect(dialog()!.textContent).toContain('Liability insurance (€90.00, yearly) will be permanently deleted.')
  })
  it('names the amount and the long date of a purchase', async () => {
    await openFor('Laptop')
    expect(dialog()!.textContent).toContain('Laptop (€1,200.50, March 14) will be permanently deleted.')
  })
  it('shows a decorative trash icon in the title and no close button', async () => {
    await openFor('Rent')
    const title = byId(dialog()!.getAttribute('aria-labelledby'))!
    const icon = title.querySelector('[aria-hidden="true"]')
    expect(icon).not.toBeNull()
    expect(icon!.querySelector('[class*="trash"]')).not.toBeNull()
    expect([...dialog()!.querySelectorAll('button')].map(b => b.textContent?.trim())).toEqual(['Delete', 'Cancel'])
  })
  it('puts the focus on Cancel, not on Delete', async () => {
    await openFor('Rent')
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('Cancel'))
  })
  it('has German texts', async () => {
    await useNuxtApp().$i18n.setLocale('de')
    try {
      await openFor('Rent', 'Rent löschen')
      expect(byId(dialog()!.getAttribute('aria-labelledby'))?.textContent?.trim()).toBe('Kosten löschen?')
      expect(textOf(dialog()!)).toContain('Rent (800,00 €, monatlich) wird endgültig gelöscht.')
      await click(button('Abbrechen'))
      await vi.waitFor(() => expect(dialog()).toBeNull())
      await openFor('Laptop', 'Laptop löschen')
      expect(textOf(dialog()!)).toContain('Laptop (1.200,50 €, 14. März) wird endgültig gelöscht.')
    } finally {
      await useNuxtApp().$i18n.setLocale('en')
    }
  })
})

// The lists themselves are covered in CostGroups.test.ts; here only how the page wires them up.
describe('costs page grouped lists on phones', () => {
  const groups = () => wrapper.findComponent({ name: 'CostGroups' })
  const tableWrapper = () => wrapper.find('table').element.closest('div.hidden')
  const shownNames = () => (groups().props('costs') as Stored<Cost>[]).map(cost => cost.name).sort()
  async function loaded() {
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(3))
  }

  it('shows the lists below sm and the table from sm', async () => {
    await loaded()
    expect(groups().classes()).toContain('sm:hidden')
    expect(tableWrapper()?.classList).toContain('sm:block')
  })
  it('shows the kind chips only from sm, because the lists already split the kinds', async () => {
    await loaded()
    const kinds = wrapper.find('[role="group"][aria-label="Show"]')
    expect(kinds.classes()).toEqual(expect.arrayContaining(['hidden', 'sm:inline-flex']))
  })
  it('lists the same costs as the table, including filters and search', async () => {
    await loaded()
    expect(shownNames()).toEqual(['Laptop', 'Liability insurance', 'Rent'])
    await wrapper.find('#cost-search').setValue('rent')
    await nextTick()
    expect(shownNames()).toEqual(['Rent'])
  })
  it('asks for the edit dialog with the cost a list row emits', async () => {
    await loaded()
    const laptop = (groups().props('costs') as Stored<Cost>[]).find(cost => cost.name === 'Laptop')!
    groups().vm.$emit('edit', laptop)
    await nextTick()
    expect(useCostDialog().open.value).toBe(true)
    expect(useCostDialog().cost.value).toMatchObject({ id: 2, name: 'Laptop' })
  })
  it('asks for confirmation with the cost a list row emits for delete', async () => {
    await loaded()
    const rent = (groups().props('costs') as Stored<Cost>[]).find(cost => cost.name === 'Rent')!
    groups().vm.$emit('delete', rent)
    await vi.waitFor(() => expect(body().textContent).toContain('Delete cost?'))
    expect(deleteCalls).toEqual([])
  })
})

// The table (from sm) and the phone lists (below sm) are both in the page. The test environment has
// no CSS, so checkVisibility is stubbed to hide one of them by its classes, as the browser does.
describe('costs page focus after delete', () => {
  const groups = () => wrapper.findComponent({ name: 'CostGroups' })
  const focused = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName
  function showOnly(view: 'table' | 'lists') {
    const hidden = view === 'table' ? '.sm\\:hidden' : '.hidden.sm\\:block'
    vi.spyOn(Element.prototype, 'checkVisibility').mockImplementation(function (this: Element) {
      return !this.closest(hidden)
    })
  }
  async function mount(view: 'table' | 'lists') {
    wrapper.unmount()
    clearNuxtData()
    showOnly(view)
    wrapper = await mountSuspended(CostsPage, { attachTo: document.body })
    // The lists load lazily, and while loading the table shows one empty row, so wait for the delete buttons.
    await vi.waitFor(() => expect(wrapper.findAll('button[aria-label^="Delete "]')).toHaveLength(recurringRows.length + purchaseRows.length))
  }
  // Opens the confirmation from a row button the way a keyboard user does: the button has the focus.
  // A list row opens it through CostGroups' delete event; the menu itself is tested in CostGroups.test.ts.
  async function open(label: string) {
    const opener = wrapper.find<HTMLElement>(`button[aria-label="${label}"]`).element
    opener.focus()
    if (label.startsWith('Actions for ')) {
      const name = label.slice('Actions for '.length)
      groups().vm.$emit('delete', (groups().props('costs') as Stored<Cost>[]).find(cost => cost.name === name))
    } else {
      opener.click()
    }
    await vi.waitFor(() => expect(button('Delete')).toBeTruthy())
  }
  async function answer(text: 'Delete' | 'Cancel') {
    await click(button(text))
    await vi.waitFor(() => expect(body().querySelector('[role="alertdialog"]')).toBeNull())
  }
  afterEach(() => vi.restoreAllMocks())

  describe('in the table', () => {
    // Rows by name: Laptop, Liability insurance, Rent.
    it('moves to the row that takes the place of the deleted one', async () => {
      await mount('table')
      await open('Delete Liability insurance')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Delete Rent'))
    })
    it('moves to the row above when the last row was deleted', async () => {
      await mount('table')
      await open('Delete Rent')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Delete Liability insurance'))
    })
    it('moves to the heading when no cost is left', async () => {
      recurringRows = []
      await mount('table')
      await open('Delete Laptop')
      await answer('Delete')
      await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('h1').element))
    })
    it('returns to the opener after Cancel', async () => {
      await mount('table')
      await open('Delete Liability insurance')
      await answer('Cancel')
      await vi.waitFor(() => expect(focused()).toBe('Delete Liability insurance'))
    })
    it('returns to the opener after a failed delete', async () => {
      failDelete = true
      await mount('table')
      await open('Delete Liability insurance')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Delete Liability insurance'))
    })
  })

  describe('in the phone lists', () => {
    // Rows: Recurring (Liability insurance, Rent), then One-off (Laptop).
    it('moves to the row that takes the place of the deleted one, across the sections', async () => {
      await mount('lists')
      await open('Actions for Rent')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Actions for Laptop'))
    })
    it('moves to the row above when the last row was deleted', async () => {
      await mount('lists')
      await open('Actions for Laptop')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Actions for Rent'))
    })
    it('moves to the heading when no cost is left', async () => {
      recurringRows = []
      await mount('lists')
      await open('Actions for Laptop')
      await answer('Delete')
      await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('h1').element))
    })
    it('returns to the opener after Cancel', async () => {
      await mount('lists')
      await open('Actions for Rent')
      await answer('Cancel')
      await vi.waitFor(() => expect(focused()).toBe('Actions for Rent'))
    })
    it('returns to the opener after a failed delete', async () => {
      failDelete = true
      await mount('lists')
      await open('Actions for Rent')
      await answer('Delete')
      await vi.waitFor(() => expect(focused()).toBe('Actions for Rent'))
    })
  })
})

describe('costs page cost state', () => {
  it('shows below "When" that a recurring cost has ended', async () => {
    recurringRows = [{ ...RECURRING[0]!, endMonth: '2020-08' }] as typeof RECURRING
    clearNuxtData()
    wrapper.unmount()
    wrapper = await mountSuspended(CostsPage, { route: '/costs' })
    await vi.waitFor(() => expect(wrapper.find('tbody').text()).toContain('ended August 2020'))
    recurringRows = RECURRING
  })
})
