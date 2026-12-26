<script lang="ts" setup>
const props = defineProps<{ cost: Stored<RecurringCost>, focusOn?: string }>()
const emit = defineEmits<{ edit: [entry: AmountEntry], deleted: [], back: [] }>()
const { t } = useI18n()
const { monthYear } = useMonth()
const { currentYear, currentMonth } = useYear()
const euros = useMoney({ cents: true })
const heading = useTemplateRef<HTMLElement>('heading')
const confirming = ref<string>()
const deleteFailed = ref(false)

// Newest first. An entry runs until the next one starts, the last one until the end month.
const rows = computed(() => {
    const now = `${currentYear.value}-${String(currentMonth.value).padStart(2, '0')}`
    const { amounts, endMonth } = props.cost
    const ended = !!endMonth && endMonth < now
    return amounts.map((entry, index) => {
        const next = amounts[index + 1]
        const month = label(entry.validFrom)
        const end = next
            ? label(next.validFrom, -1)
            : endMonth && endMonth >= entry.validFrom ? label(endMonth) : undefined
        const period = !end
            ? t('history.since', { month })
            : end === month ? month : t('history.period', { from: month, to: end })
        const upcoming = entry.validFrom > now
        const current = !upcoming && !ended && !(next && next.validFrom <= now)
        const status = upcoming ? t('history.upcoming') : current ? t('history.current') : undefined
        return { entry, month, period, status }
    }).reverse()
})

// Back from editing an entry, the focus returns to its button.
onMounted(() => {
    if (props.focusOn) focus(`edit-${props.focusOn}`)
    else heading.value?.focus()
})

// A `YYYY-MM` string as "March 2026", moved by `offset` months.
function label(value: string, offset = 0) {
    const [year, month] = value.split('-').map(Number)
    return monthYear(year!, month! + offset)
}
async function focus(id: string) {
    await nextTick()
    document.getElementById(id)?.focus()
}
function ask(validFrom: string) {
    confirming.value = validFrom
    focus(`keep-${validFrom}`)
}
function keep(validFrom: string) {
    confirming.value = undefined
    focus(`delete-${validFrom}`)
}
async function remove(validFrom: string) {
    deleteFailed.value = false
    try {
        await $fetch(`/api/recurring-costs/${props.cost.id}/amounts/${validFrom}`, { method: 'DELETE' })
        confirming.value = undefined
        heading.value?.focus()
        emit('deleted')
    } catch {
        deleteFailed.value = true
    }
}
</script>
<template>
    <div class="grid gap-[18px]">
        <div class="flex items-center gap-2">
            <UButton icon="i-lucide-arrow-left" variant="ghost" color="neutral" class="pill-icon" :aria-label="t('history.back')" @click="emit('back')" />
            <h3 ref="heading" tabindex="-1" class="text-base font-extrabold">{{ t('history.heading') }}</h3>
        </div>
        <UAlert v-if="deleteFailed" color="error" variant="soft" role="alert" icon="i-lucide-circle-alert" :title="t('history.deleteError')" />
        <ul class="grid gap-3">
            <li v-for="row in rows" :key="row.entry.validFrom" class="rounded-[1rem] bg-muted p-3">
                <div class="flex items-center gap-2">
                    <div class="min-w-0 flex-1">
                        <p class="font-extrabold tabular-nums">{{ euros(row.entry.amount) }} <span v-if="row.status" class="text-sm font-bold text-muted">· {{ row.status }}</span></p>
                        <p class="text-sm text-muted">{{ row.period }}</p>
                    </div>
                    <UButton :id="`edit-${row.entry.validFrom}`" icon="i-lucide-pencil" variant="ghost" color="neutral" class="pill-icon" :aria-label="t('history.editEntry', { month: row.month })" @click="emit('edit', row.entry)" />
                    <UButton v-if="rows.length > 1" :id="`delete-${row.entry.validFrom}`" icon="i-lucide-trash-2" variant="ghost" color="neutral" class="pill-icon" :aria-label="t('history.deleteEntry', { month: row.month })" @click="ask(row.entry.validFrom)" />
                </div>
                <div v-if="confirming === row.entry.validFrom" class="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <p class="me-auto text-sm font-bold">{{ t('history.confirm', { month: row.month }) }}</p>
                    <UButton :id="`keep-${row.entry.validFrom}`" :label="t('history.keep')" variant="soft" color="neutral" class="min-h-11 rounded-full px-4" @click="keep(row.entry.validFrom)" />
                    <UButton :label="t('history.delete')" color="error" class="min-h-11 rounded-full px-4" @click="remove(row.entry.validFrom)" />
                </div>
            </li>
        </ul>
        <p v-if="rows.length === 1" class="text-sm text-muted">{{ t('history.last') }}</p>
    </div>
</template>
