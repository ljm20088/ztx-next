<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import WorkspaceLayout from '../shell/WorkspaceLayout.vue'

const route = useRoute()
const isAuthRoute = computed(() => route.path === '/' || route.path === '/tenant/login' || route.path === '/platform/login')
</script>

<template>
  <RouterView v-if="isAuthRoute" />
  <WorkspaceLayout v-else />
</template>
