<template>
  <Teleport to="body">
    <div
      class="pointer-events-none fixed bottom-4 right-4 z-[var(--ztx-layer-toast)] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      role="region"
      aria-label="通知区域"
      data-ztx-overlay
    >
      <slot />
    </div>
  </Teleport>
</template>
