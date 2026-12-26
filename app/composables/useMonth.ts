import type { Stored, RecurringCost, Purchase, Cost } from '~~/shared/types/calculation'
/**
 * Month and date formatting in the current language, and the list row and state of a cost.
 *
 * @remarks
 * Every date is formatted in UTC, like the core reads it, so a purchase on the 1st never shows as
 * the last day of the month before.
 *
 * @returns
 * - `monthName(month, style?)`: "March" or "Mar"; `month` is 1-12.
 * - `monthYear(year, month)`: "March 2026".
 * - `monthPath(year, month)`: the month page URL with a two-digit month, `/months/2026/03`.
 * - `formatDate(date, form?)`: day and month without the year: "Mar 14" or "March 14", in German "14. März".
 * - `toRow(cost, form?)`: name, category subline, formatted amount with cents and a `key` unique
 *   across both lists (`recurring-1`, `purchase-1`). The `'long'` form adds the due month to yearly costs.
 * - `costState(cost)`: "ended August 2020", "from March 2027" or "until December 2027"; `undefined` for a
 *   purchase and for a recurring cost that runs without an end.
 */
export function useMonth() {
    const { t, locale } = useI18n()
    const euros = useMoney({ cents: true })
    const { currentYear, currentMonth } = useYear()

    const monthName = (month: number, style: 'long' | 'short' = 'long' ) => new Intl.DateTimeFormat(locale.value, { month: style, timeZone: 'UTC'}).format(new Date((Date.UTC(2000, month - 1, 1))))
    const monthYear = (year: number, month: number) => new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)))
    const monthPath = (year: number, month: number) => `/months/${year}/${String(month).padStart(2, '0')}`
    const formatDate = (date: string, form: 'short' | 'long' = 'short') => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: form === 'long' ? 'long' : 'short', timeZone: 'UTC'}).format(new Date(date))

    function toRow(cost: Stored<RecurringCost> | Stored<Purchase>, form: 'short' | 'long' = 'short') {
        const detail = cost.kind === 'purchase'
            ? formatDate(cost.date, form)
            : form === 'long' && cost.interval === 'yearly' && cost.dueMonth
            ? t('interval.yearlyIn', { month: monthName(cost.dueMonth) })
            : t(`interval.${cost.interval}`)
        return {
            key: `${cost.kind}-${cost.id}`,
            name: cost.name,
            subline: `${t(`category.${cost.category}`)} · ${detail}`,
            business: cost.business,
            amount: euros(cost.amount),
            category: cost.category
        }
    }

    // An end in the past wins over a start in the future; a cost that simply runs has no state.
    function costState(cost: Cost): { text: string, ended: boolean } | undefined {
        if (cost.kind !== 'recurring') return undefined
        const now = `${currentYear.value}-${String(currentMonth.value).padStart(2, '0')}`
        const label = (value: string) => monthYear(Number(value.slice(0, 4)), Number(value.slice(5, 7)))
        const start = cost.amounts[0]!.validFrom
        const end = cost.endMonth
        if (end && end < now) return { text: t('costs.ended', { month: label(end) }), ended: true }
        if (start > now) return { text: t('costs.starts', { month: label(start) }), ended: false }
        return end ? { text: t('costs.until', { month: label(end) }), ended: false } : undefined
    }

    return { costState, monthName, monthYear, monthPath, toRow, formatDate}
}
