<script setup lang="ts">
defineProps<{
  label: string
}>()
</script>

<template>
  <section class="form-field-section rounded-ztx-md border border-ztx-border bg-ztx-surface px-2 py-4">
    <header data-testid="form-section-header" class="mb-3 flex items-center justify-between gap-3 border-b border-ztx-border pb-2">
      <div class="flex min-w-0 items-center gap-2">
        <h2 class="m-0 text-ztx-section-title font-semibold">{{ label }}</h2>
        <slot name="leading" />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <slot name="actions" />
      </div>
    </header>
    <slot />
    <slot name="footer" />
  </section>
</template>
