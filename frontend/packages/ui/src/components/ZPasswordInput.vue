<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff } from 'lucide-vue-next'
import ZIconButton from './ZIconButton.vue'
import ZInput from './ZInput.vue'

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  modelValue?: string
  invalid?: boolean
}>(), {
  modelValue: '',
  invalid: false,
})
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const visible = ref(false)
</script>

<template>
  <div class="relative min-w-0">
    <ZInput
      v-bind="$attrs"
      :model-value="props.modelValue"
      :type="visible ? 'text' : 'password'"
      :invalid="props.invalid"
      class="pr-10"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <ZIconButton
      :label="visible ? '隐藏密码' : '显示密码'"
      :tabindex="-1"
      button-class="absolute right-1 top-1/2 -translate-y-1/2"
      @click="visible = !visible"
    >
      <EyeOff v-if="visible" :size="16" aria-hidden="true" />
      <Eye v-else :size="16" aria-hidden="true" />
    </ZIconButton>
  </div>
</template>

<style scoped>
/* Edge 自带的密码显隐控件与 ZTX 统一按钮重复，统一由本组件控制。 */
:deep(input::-ms-reveal),
:deep(input::-ms-clear) {
  display: none;
}
</style>
