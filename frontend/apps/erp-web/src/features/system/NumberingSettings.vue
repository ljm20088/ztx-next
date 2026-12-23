<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ZAlert, ZButton, ZEmptyState, ZFormField, ZInput, ZSelect } from '@ztx/ui'
import { formatApiError, requestJsonWithAuthRedirect } from '../../shared/api'

type NumberRule = {
  doctype: string
  numberField: string
  mode: 'AUTO' | 'MANUAL'
  pattern: string | null
  resetPeriod: 'NEVER' | 'YEARLY'
  allowEditAfterCreate: boolean
}
type NumberFieldOption = { name: string; label: string }
type NumberRuleEntry = {
  doctype: string
  label: string
  numberFields: NumberFieldOption[]
  rule: NumberRule | null
}

const router = useRouter()
const entries = ref<NumberRuleEntry[]>([])
const selectedDocType = ref('')
const numberField = ref('')
const mode = ref<'AUTO' | 'MANUAL'>('MANUAL')
const pattern = ref('')
const resetPeriod = ref<'NEVER' | 'YEARLY'>('YEARLY')
const allowEditAfterCreate = ref(false)
const loading = ref(false)
const loadFailed = ref(false)
const saving = ref(false)
const error = ref('')
const success = ref('')

const selectedEntry = computed(() => entries.value.find(item => item.doctype === selectedDocType.value))
const docTypeOptions = computed(() => entries.value.map(item => ({ value: item.doctype, label: item.label || item.doctype })))
const fieldOptions = computed(() => (selectedEntry.value?.numberFields ?? []).map(field => ({
  value: field.name,
  label: field.label ? field.label + ' · ' + field.name : field.name,
})))

function request<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  return requestJsonWithAuthRedirect<T>(input, init, () => router.replace('/tenant/login'))
}

function loadRule(entry?: NumberRuleEntry) {
  if (!entry) return
  const rule = entry.rule
  numberField.value = rule?.numberField ?? entry.numberFields[0]?.name ?? ''
  mode.value = rule?.mode ?? 'MANUAL'
  pattern.value = rule?.pattern ?? ''
  resetPeriod.value = rule?.resetPeriod ?? 'YEARLY'
  allowEditAfterCreate.value = rule?.allowEditAfterCreate ?? false
}

async function refresh() {
  loading.value = true
  error.value = ''
  success.value = ''
  loadFailed.value = false
  try {
    const response = await request<{ items: NumberRuleEntry[] }>('/api/v1/number-rules', { cache: 'no-store' })
    entries.value = (response.items ?? []).filter(item => item.numberFields?.length > 0)
    if (!entries.value.some(item => item.doctype === selectedDocType.value)) {
      selectedDocType.value = entries.value[0]?.doctype ?? ''
    }
    loadRule(selectedEntry.value)
  } catch (cause) {
    loadFailed.value = true
    error.value = formatApiError(cause)
  } finally {
    loading.value = false
  }
}

async function save() {
  const entry = selectedEntry.value
  if (!entry || !numberField.value || saving.value) return
  saving.value = true
  error.value = ''
  success.value = ''
  try {
    const saved = await request<NumberRule>('/api/v1/number-rules/' + encodeURIComponent(entry.doctype), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        numberField: numberField.value,
        mode: mode.value,
        pattern: mode.value === 'AUTO' ? pattern.value : null,
        resetPeriod: mode.value === 'AUTO' ? resetPeriod.value : 'NEVER',
        allowEditAfterCreate: allowEditAfterCreate.value,
      }),
    })
    entry.rule = saved
    success.value = entry.label + '编号规则已保存'
  } catch (cause) {
    error.value = formatApiError(cause)
  } finally {
    saving.value = false
  }
}

function selectDocType(value: string) {
  selectedDocType.value = value
  loadRule(selectedEntry.value)
}

onMounted(() => { void refresh() })
</script>

<template>
  <section class="mx-auto w-full max-w-ztx-content">
    <header class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="m-0 text-ztx-page-title">编号管理</h1>
        <p class="mt-1.5 text-ztx-caption text-ztx-muted">为每个 DocType 配置一个主编号字段。编号生成由后端统一维护。</p>
      </div>
      <ZButton variant="secondary" :disabled="loading" @click="refresh">{{ loading ? '正在刷新…' : '刷新' }}</ZButton>
    </header>

    <ZAlert v-if="error" class="mb-3" tone="error" role="alert">{{ error }}</ZAlert>
    <ZAlert v-if="success" class="mb-3" tone="success">{{ success }}</ZAlert>

    <section class="rounded-ztx-md border border-ztx-border bg-ztx-surface p-4">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 class="m-0 text-ztx-section-title font-semibold">编号规则</h2>
        <span class="text-ztx-caption text-ztx-muted">每个租户、每个 DocType 一条规则</span>
      </div>

      <ZEmptyState
        v-if="loading && !entries.length"
        kind="loading"
        title="正在加载编号规则"
        description="正在读取当前租户可配置的 DocType 和编号字段。"
      />
      <ZEmptyState
        v-else-if="loadFailed && !entries.length"
        kind="error"
        title="编号规则暂不可用"
        description="请检查上方错误信息，然后重试读取编号配置。"
      >
        <template #action>
          <ZButton size="sm" variant="secondary" :disabled="loading" @click="refresh">重试</ZButton>
        </template>
      </ZEmptyState>
      <ZEmptyState
        v-else-if="!entries.length"
        kind="empty"
        title="暂无可配置的编号字段"
        description="当前没有声明唯一业务编号字段的 DocType。"
      />

      <div v-else class="grid gap-3">
        <ZFormField label="单据类型" field-id="number-doctype">
          <ZSelect id="number-doctype" :model-value="selectedDocType" :options="docTypeOptions" @update:model-value="selectDocType" />
        </ZFormField>

        <ZFormField label="编号字段" field-id="number-field" required>
          <ZSelect id="number-field" v-model="numberField" :options="fieldOptions" />
        </ZFormField>

        <ZFormField label="编号方式" field-id="number-mode" required>
          <ZSelect id="number-mode" v-model="mode" :options="[
            { value: 'MANUAL', label: '手工编号' },
            { value: 'AUTO', label: '自动编号' },
          ]" />
        </ZFormField>

        <template v-if="mode === 'AUTO'">
          <ZFormField label="编号格式" field-id="number-pattern" required hint="支持固定前缀、{YY} 两位年份及 {SEQ:4} 固定位数流水号。例如 PO{YY}{SEQ:4}。">
            <ZInput id="number-pattern" v-model="pattern" placeholder="PO{YY}{SEQ:4}" />
          </ZFormField>
          <ZFormField label="流水周期" field-id="number-reset">
            <ZSelect id="number-reset" v-model="resetPeriod" :options="[
              { value: 'YEARLY', label: '每年重置' },
              { value: 'NEVER', label: '不重置' },
            ]" />
          </ZFormField>
        </template>

        <ZFormField label="保存后允许修改" field-id="number-edit">
          <ZSelect id="number-edit" :model-value="allowEditAfterCreate ? 'true' : 'false'"
            :options="[
              { value: 'false', label: '否，保存后锁定' },
              { value: 'true', label: '是，仍需字段权限' },
            ]"
            @update:model-value="allowEditAfterCreate = $event === 'true'" />
        </ZFormField>

        <div class="rounded-ztx-sm bg-ztx-surface-warm p-3 text-ztx-caption leading-relaxed text-ztx-text-secondary">
          <template v-if="mode === 'AUTO'">
            后端在保存新单据时分配流水号；前端不能指定自动编号。修改规则只影响新单据。
          </template>
          <template v-else>
            创建单据时由用户输入编号，后端负责必填及唯一性校验。
          </template>
          <span class="mt-1 block">当前原型的角色 / 字段授权中间件尚未接入；此处保存后编辑策略会由后端执行，角色权限联动将在认证授权能力接入时补齐。</span>
        </div>

        <div class="flex justify-end border-t border-ztx-border pt-3">
          <ZButton :disabled="saving || loading || !selectedEntry || !numberField" @click="save">
            {{ saving ? '正在保存…' : '保存编号规则' }}
          </ZButton>
        </div>
      </div>
    </section>
  </section>
</template>
