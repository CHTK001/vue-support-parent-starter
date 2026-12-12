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
    <p v-else-if="settingsWarning" role="status" class="decision-settings__message is-warning">
      {{ settingsWarning }}
    </p>
    <p v-else-if="!loading && !providers.length" role="status" class="decision-settings__message">
      暂无可用决策模型，请在渠道管理中配置并启用决策供应商，然后点击刷新。
    </p>
    <p v-else-if="missingValue" role="status" class="decision-settings__message">
      当前配置的决策供应商已不可用，请重新选择或选择“不使用决策模型”。
    </p>
  </SettingsCard>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { registerSettingsPanel, type SettingsPanelSaveState } from '@/composables/useSettingsSaveStatus'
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

// 壳层保存状态：即时保存型，dirty 只在 persist 窗口期为真
const panelState = reactive<SettingsPanelSaveState>({
  id: 'decision-config',
  dirty: false,
  saving: false,
  savedAt: null,
  error: '',
})
const unregisterPanel = registerSettingsPanel(panelState)
onBeforeUnmount(unregisterPanel)
const loadError = ref('')
const settingsWarning = ref('')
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
  settingsWarning.value = ''

  // 配置值与候选目录是两个独立的读取链路。旧实现用 Promise.all：在 194
  // 负载较高时 merged 配置超时会把已经成功返回的候选一起丢掉，导致下拉
  // 永久 disabled，用户无法刷新或选择。候选请求现在单独决定控件何时可用；
  // 配置值读取慢时保留 warning，但不阻塞候选选择与保存。
  const settingsTask = props.globalSave
    ? apiService.fetchGlobalDecisionSettings()
    : apiService.fetchMergedGroupSettings(group)
  const candidatesTask = apiService.listDecisionProviders()

  const settingsHandled = settingsTask
    .then(settings => {
    const item = props.globalSave
      ? { value: settings.decision_provider_id, overridden: false }
      : itemsOf(settings).find(item => item.field === field)
    if (item) {
      value.value = String(item.value ?? '')
      overridden.value = item.overridden === true
    } else {
      settingsWarning.value = '服务端尚未提供当前决策模型配置，可先选择候选并保存。'
    }
    })
    .catch(error => {
      settingsWarning.value = error instanceof Error
        ? `当前配置读取失败，可先选择候选并保存：${error.message}`
        : '当前配置读取失败，可先选择候选并保存。'
    })

  const candidatesHandled = candidatesTask
    .then(candidates => {
      providers.value = candidates
    })
    .catch(error => {
      providers.value = []
      loadError.value = error instanceof Error
        ? error.message
        : '读取决策模型候选失败，请点击刷新重试。'
    })
    .finally(() => {
      // 候选已定案即可让用户操作；配置值请求可以继续在后台收口。
      loading.value = false
    })

  await Promise.all([settingsHandled, candidatesHandled])
}

async function persist(next: string | null): Promise<void> {
  saving.value = true
  panelState.dirty = true
  panelState.saving = true
  panelState.error = ''
  try {
    if (props.globalSave) await apiService.updateGlobalDecisionSettings(next ?? '')
    else await apiService.updateUserGroupOverrides(group, { [field]: next })
    await load()
    if (loadError.value) throw new Error(loadError.value)
    panelState.dirty = false
    panelState.savedAt = Date.now()
    toast.success(next === null ? '已恢复全局默认' : '决策模型已保存，下一轮会话生效')
  } catch (error) {
    panelState.error = error instanceof Error ? error.message : '保存决策模型失败'
    notify.error('保存决策模型失败', error)
  } finally {
    saving.value = false
    panelState.saving = false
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
.decision-settings__message.is-warning { color: var(--el-color-warning); }
</style>
