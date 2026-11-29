<template>
  <SettingsCard
    title="决策模型"
    :subtitle="globalSave ? '设置会话使用的全局默认决策模型' : '设置你的会话使用的决策模型，保存后下一轮生效'"
  >
    <SettingsRow
      label="决策模型"
      description="用于决策类工具，与对话模型独立。候选来自渠道管理中已启用的决策供应商。"
      :readout="sourceLabel"
    >
      <div class="decision-settings__controls">
        <el-select
          :model-value="value"
          :loading="loading"
          :disabled="loading || saving || !!loadError"
          filterable
          :fit-input-width="true"
          placeholder="不使用决策模型"
          aria-label="决策模型"
          class="decision-settings__select"
          @change="save"
        >
          <ReOption label="不使用决策模型" value="" />
          <ReOption v-if="missingValue" :label="`已不可用：${value}`" :value="value" disabled />
          <ReOption
            v-for="provider in providers"
            :key="provider.provider_id"
            :value="String(provider.provider_id)"
            :label="providerLabel(provider)"
          />
        </el-select>
        <ReButton :loading="loading" :disabled="saving" aria-label="刷新决策模型" @click="load">刷新</ReButton>
        <ReButton v-if="!globalSave && overridden" :loading="saving" :disabled="loading" @click="inherit">
          恢复全局默认
        </ReButton>
      </div>
    </SettingsRow>
    <p v-if="loadError" role="alert" class="decision-settings__message is-error">{{ loadError }}</p>
    <p v-else-if="!loading && !providers.length" role="status" class="decision-settings__message">
      暂无可用决策模型，请在渠道管理中配置并启用决策供应商，然后点击刷新。
    </p>
    <p v-else-if="missingValue" role="status" class="decision-settings__message">
      当前配置的决策供应商已不可用，请重新选择或选择“不使用决策模型”。
    </p>
  </SettingsCard>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ReOption } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import { apiService } from '@/services/ApiService'
import type { DecisionProvider } from '@/services/modules/decision.api'
import { usePopup } from '@/composables/usePopup'
import SettingsCard from './SettingsCard.vue'
import SettingsRow from './SettingsRow.vue'

const props = withDefaults(defineProps<{ globalSave?: boolean }>(), { globalSave: false })
const { notify, toast } = usePopup()
const group = 'session'
const field = 'decision_provider_id'
const providers = ref<DecisionProvider[]>([])
const value = ref('')
const overridden = ref(false)
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const missingValue = computed(() => !!value.value && !providers.value.some(p => p.provider_id === value.value))
const sourceLabel = computed(() => loading.value ? '正在读取配置' : props.globalSave
  ? '全局默认 · 用户可在会话配置中覆盖'
  : overridden.value ? '使用你的配置' : '继承全局默认')

function providerLabel(provider: DecisionProvider): string {
  const name = provider.name || provider.provider_id || ''
  return provider.model ? `${name} · ${provider.model}` : name
}

function itemsOf(response: any): any[] {
  const first = response?.data ?? response
  return Array.isArray(first) ? first : Array.isArray(first?.data) ? first.data : []
}

async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const [settings, candidates] = await Promise.all([
      props.globalSave ? apiService.fetchGlobalDecisionSettings() : apiService.fetchMergedGroupSettings(group),
      apiService.listDecisionProviders(),
    ])
    const item = props.globalSave
      ? { value: settings.decision_provider_id, overridden: false }
      : itemsOf(settings).find(item => item.field === field)
    if (!item) throw new Error('服务端尚未提供决策模型配置，请更新服务端后刷新。')
    providers.value = candidates
    value.value = String(item.value ?? '')
    overridden.value = item.overridden === true
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '读取决策模型失败，请点击刷新重试。'
  } finally {
    loading.value = false
  }
}

async function persist(next: string | null): Promise<void> {
  saving.value = true
  try {
    if (props.globalSave) await apiService.updateGlobalDecisionSettings(next ?? '')
    else await apiService.updateUserGroupOverrides(group, { [field]: next })
    await load()
    if (loadError.value) throw new Error(loadError.value)
    toast.success(next === null ? '已恢复全局默认' : '决策模型已保存，下一轮会话生效')
  } catch (error) {
    notify.error('保存决策模型失败', error)
  } finally {
    saving.value = false
  }
}

const save = (next: string) => persist(next)
const inherit = () => persist(null)
onMounted(load)
</script>

<style scoped>
.decision-settings__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.decision-settings__select {
  flex: 1 1 220px;
  min-width: 0;
}
.decision-settings__message {
  margin: 0;
  padding: 12px 18px;
  border-top: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.decision-settings__message.is-error { color: var(--el-color-danger); }
</style>
