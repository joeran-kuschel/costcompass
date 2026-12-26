<script lang="ts" setup>
import type { FormError, FormErrorEvent, FormSubmitEvent } from '@nuxt/ui'
import { createAmountSchema, type CreateAmount } from '~~/shared/utils/validation'

const props = defineProps<{ cost: Stored<RecurringCost>, entry?: AmountEntry }>()
const emit = defineEmits<{ saved: [cost: Stored<RecurringCost>], back: [] }>()
const { t, locale } = useI18n()
const { monthYear } = useMonth()
const { currentYear, currentMonth } = useYear()
const euros = useMoney({ cents: true })
const heading = useTemplateRef<HTMLElement>('heading')
const state = reactive({
    amount: props.entry?.amount,
    validFrom: (props.entry?.validFrom ?? `${currentYear.value}-${String(currentMonth.value).padStart(2, '0')}`) as string | undefined,
})
const saveFailed = ref(false)

const others = computed(() => props.cost.amounts.filter(entry => entry.validFrom !== props.entry?.validFrom))
const taken = computed(() => others.value.some(entry => entry.validFrom === state.validFrom))
// What the new amount means for the months around it.
const preview = computed(() => {
    const { amount, validFrom } = state
    if (!amount || !validFrom || taken.value) return undefined
    const before = others.value.filter(entry => entry.validFrom < validFrom).at(-1)
    const later = others.value.find(entry => entry.validFrom > validFrom)
    const first = before
        ? t('history.before', { month: label(validFrom, -1), amount: euros(before.amount) })
        : t('history.startsEarlier', { month: label(validFrom) })
    const second = later
        ? t('history.range', { from: label(validFrom), to: label(later.validFrom, -1), amount: euros(amount) })
        : t('history.after', { month: label(validFrom), amount: euros(amount) })
    return `${first} ${second}`
})

onMounted(() => heading.value?.focus())

// A `YYYY-MM` string as "March 2026", moved by `offset` months.
function label(value: string, offset = 0) {
    const [year, month] = value.split('-').map(Number)
    return monthYear(year!, month! + offset)
}
function validate(): FormError[] {
    if (!state.validFrom) return [{ name: 'validFrom', message: t('form.startError') }]
    const first = [state.validFrom, ...others.value.map(entry => entry.validFrom)].sort()[0]!
    if (props.cost.endMonth && first > props.cost.endMonth) return [{ name: 'validFrom', message: t('form.endBeforeStart') }]
    return taken.value ? [{ name: 'validFrom', message: t('history.duplicate', { month: label(state.validFrom) }) }] : []
}
async function onSubmit(event: FormSubmitEvent<CreateAmount>) {
    saveFailed.value = false
    try {
        const url = `/api/recurring-costs/${props.cost.id}/amounts`
        const updated = props.entry
            ? await $fetch<Stored<RecurringCost>>(`${url}/${props.entry.validFrom}`, { method: 'PATCH', body: event.data })
            : await $fetch<Stored<RecurringCost>>(url, { method: 'POST', body: event.data })
        emit('saved', updated)
    } catch {
        saveFailed.value = true
    }
}
async function onError(event: FormErrorEvent) {
    const id = event.errors[0]?.id
    if (id) setTimeout(() => document.getElementById(id)?.focus())
}
</script>
<template>
    <div class="grid gap-[18px]">
        <div class="flex items-center gap-2">
            <UButton icon="i-lucide-arrow-left" variant="ghost" color="neutral" class="pill-icon" :aria-label="t('history.back')" @click="emit('back')" />
            <h3 ref="heading" tabindex="-1" class="text-base font-extrabold">{{ entry ? t('history.edit') : t('history.change') }}</h3>
        </div>
        <UAlert v-if="saveFailed" color="error" variant="soft" role="alert" icon="i-lucide-circle-alert"
            :title="t('form.notSaved.title')" :description="t('form.notSaved.description')" />
        <UForm novalidate :validate-on="['input', 'change']" :schema="createAmountSchema" :validate="validate" :state="state" class="grid gap-[18px]" @submit="onSubmit" @error="onError">
            <UFormField required :label="t('form.amount')" name="amount" :ui="{ error: 'mt-1.5 flex items-center gap-1.5 text-[13px] font-bold' }">
                <UInputNumber
                    v-model="state.amount" required :increment="false" :decrement="false" :step="0.01" :locale="locale"
                    :format-options="{ useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 }"
                    class="w-full" :ui="{ base: 'min-h-12 rounded-[1rem] font-semibold bg-muted ring-transparent dark:bg-accented dark:ring-accented aria-invalid:ring-2 aria-invalid:ring-error' }"
                />
                <template #error="{ error }">
                    <template v-if="error">
                        <UIcon name="i-lucide-circle-alert" class="size-4 shrink-0" />
                        {{ t('form.amountError') }}
                    </template>
                </template>
            </UFormField>
            <UFormField required :label="t('history.from')" name="validFrom" :ui="{ error: 'mt-1.5 flex items-center gap-1.5 text-[13px] font-bold' }">
                <MonthYearInput v-model="state.validFrom" :month-label="t('history.fromMonth')" :year-label="t('history.fromYear')" />
            </UFormField>
            <p class="text-sm text-muted" aria-live="polite">{{ preview }}</p>
            <UButton type="submit" :label="entry ? t('common.save') : t('history.save')" class="pill-shadow min-h-12 justify-center rounded-full font-extrabold" />
        </UForm>
    </div>
</template>
