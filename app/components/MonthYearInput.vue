<script lang="ts" setup>
const model = defineModel<string>()
defineProps<{ monthLabel: string, yearLabel: string }>()
const { monthName } = useMonth()
// Both inputs sit in one UFormField, which would otherwise give them the same id.
const monthId = useId()
const yearId = useId()

const [initialYear, initialMonth] = model.value?.split('-').map(Number) ?? []
const year = ref(initialYear)
const month = ref(initialMonth as Month | undefined)

const monthItems = computed(() => MONTHS.map(m => ({ label: monthName(m), value: m })))

watch([year, month], () => {
    model.value = year.value && month.value ? `${year.value}-${String(month.value).padStart(2, '0')}` : undefined
})
</script>
<template>
    <div class="flex gap-2">
        <USelect :id="monthId" v-model="month" :items="monthItems" :aria-label="monthLabel" class="flex-1" :ui="{ base: 'rounded-[1rem] min-h-12 font-semibold bg-muted ring-transparent dark:bg-accented dark:ring-accented aria-invalid:ring-2 aria-invalid:ring-error' }" />
        <UInputNumber :id="yearId" v-model="year" :aria-label="yearLabel" :min="1900" :max="2999" :increment="false" :decrement="false" :format-options="{ useGrouping: false }" class="w-28" :ui="{ base: 'rounded-[1rem] min-h-12 font-semibold bg-muted ring-transparent dark:bg-accented dark:ring-accented aria-invalid:ring-2 aria-invalid:ring-error' }" />
    </div>
</template>
