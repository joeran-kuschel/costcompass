<script setup lang="ts">
    const { t } = useI18n()
    const { open, cost, month, close, openAdd } = useCostDialog()
    const { recurring, retry } = useCostLists()
    const { items } = useNavItems()
    const toast = useToast()
    // The dialog shows the form or one of the views on top of it; the form keeps its input.
    const view = ref<'edit' | 'amount' | 'history' | 'entry'>('edit')
    const entry = ref<AmountEntry>()
    const focusEntry = ref<string>()

    watch(open, () => { view.value = 'edit' })

    async function onSaved(saved: Stored<Cost>) {
        const previous = cost.value
        await retry()
        close()
        toast.add({
            title: t('common.saved', { name: saved.name }),
            actions: [{ label: t('common.undo'), onClick: () => previous ? restore(previous) : remove(saved) }]
        })
    }
    async function showForm(buttonId: string) {
        view.value = 'edit'
        await nextTick()
        document.getElementById(buttonId)?.focus()
    }
    function showHistory(focusOn?: string) {
        focusEntry.value = focusOn
        view.value = 'history'
    }
    function editEntry(picked: AmountEntry) {
        entry.value = picked
        view.value = 'entry'
    }
    async function onAmountSaved(updated: Stored<RecurringCost>) {
        // Leave the view first, or it would report the new month as taken.
        view.value = 'edit'
        cost.value = updated
        await retry()
        await showForm('change-amount')
        toast.add({ title: t('history.saved') })
    }
    async function onEntrySaved(updated: Stored<RecurringCost>) {
        // The entry may have moved to another month; its pencil gets the focus.
        const before = cost.value?.kind === 'recurring' ? cost.value.amounts : []
        const moved = updated.amounts.find(a => !before.some(b => b.validFrom === a.validFrom))
        showHistory(moved?.validFrom ?? entry.value?.validFrom)
        cost.value = updated
        await retry()
        toast.add({ title: t('history.saved') })
    }
    async function onAmountDeleted() {
        // A delete returns nothing, so the cost comes from the reloaded list.
        await retry()
        cost.value = recurring.value?.find(item => item.id === cost.value?.id) ?? cost.value
        toast.add({ title: t('history.deleted') })
    }
    async function remove(cost: Stored<Cost>) {
        const url = cost.kind === 'recurring' ? '/api/recurring-costs' : '/api/purchases'
        try {
            await $fetch(`${url}/${cost.id}`, { method: 'DELETE' })
            await retry()
            toast.add({ title: t('costs.deleted', { name: cost.name }) })
        } catch {
            toast.add({ title: t('costs.undoError'), color: 'error'})
        }
    }
    async function restore(previous: Stored<Cost>) {
        const base = previous.kind === 'recurring' ? '/api/recurring-costs' : '/api/purchases'
        try {
            // Without the null, an end month set by the edit would stay. The amount belongs to the history.
            let body: object = previous
            if (previous.kind === 'recurring') {
                const { amount, ...rest } = previous
                body = { ...rest, endMonth: previous.endMonth ?? null }
            }
            await $fetch(`${base}/${previous.id}`, { method: 'PATCH', body })
            await retry()
            toast.add({ title: t('costs.undone', { name: previous.name }) })
        } catch {
            toast.add({ title: t('costs.undoError'), color: 'error' })
        }
    }
</script>
<template>
    <div class="relative lg:flex lg:min-h-screen">
        <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-full focus:bg-default focus:px-4 focus:py-2">
            {{ t('nav.skip') }}
        </a>
        <LanguageSwitcher compact class="absolute right-4 top-4 z-30 lg:hidden" />
        <USidebar :title="t('app.name')" collapsible="none" as="div" breakpoint="lg" class="hidden shrink-0 lg:block [--sidebar-width:15.5rem]">
            <template #title>
                <NuxtLink to="/">
                    <span class="flex items-center gap-2.5">
                        <LogoMark class="size-9 shrink-0" />
                        {{ t('app.name') }}
                    </span>
                </NuxtLink>
            </template>
            <p><UButton :label="t('costs.add')" icon="i-lucide-plus" class="pill pill-shadow" @click="openAdd()" /></p>
            <UNavigationMenu :items="items" orientation="vertical" :aria-label="t('nav.label')"/>
            <template #footer>
                <LanguageSwitcher />
            </template>
        </USidebar>
        <UMain id="main" class="min-w-0 flex-1">
            <UContainer class="mx-0">
                <slot />
            </UContainer>
        </UMain>
    </div>
    <MobileBar />
    <UModal
        :ui="{
            content: 'rounded-[2rem] bg-elevated divide-y-0 ring-0 shadow-[0_24px_48px_-12px_rgba(20,22,43,0.3)]',
            header: 'min-h-0 h-15 pt-4 pb-0 ps-5 pe-3 sm:h-17 sm:pt-6 sm:pb-0 sm:ps-8 sm:pe-5',
            title: 'text-xl font-extrabold tracking-[-0.02em] sm:text-[22px]',
            close: 'top-4 end-3 size-11 justify-center rounded-full bg-muted text-default hover:bg-accented dark:bg-accented sm:top-6 sm:end-5',
            body: 'px-5 pt-2 pb-7 sm:px-8 sm:pt-2 sm:pb-7',
            description: 'sr-only'
        }"
        :description="cost ? t('costs.editDescription', { name: cost.name }) : t('costs.addDescription')"
        :open="open"
        :title="cost ? t('costs.edit', { name: cost.name }) : t('costs.add')"
        @update:open="(isOpen: boolean) => { if (!isOpen) close() }"
    >
        <template #body>
            <CostForm v-show="view === 'edit'" :cost="cost" :month="month" @saved="onSaved" @cancel="close" @change-amount="view = 'amount'" @history="showHistory()" />
            <template v-if="cost?.kind === 'recurring'">
                <AmountForm v-if="view === 'amount'" :cost="cost" @saved="onAmountSaved" @back="showForm('change-amount')" />
                <PriceHistory v-else-if="view === 'history'" :cost="cost" :focus-on="focusEntry" @edit="editEntry" @deleted="onAmountDeleted" @back="showForm('price-history')" />
                <AmountForm v-else-if="view === 'entry'" :cost="cost" :entry="entry" @saved="onEntrySaved" @back="showHistory(entry?.validFrom)" />
            </template>
        </template>
    </UModal>
</template>
