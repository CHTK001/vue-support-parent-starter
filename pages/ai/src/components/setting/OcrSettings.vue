<template>
  <div class="flex-1 overflow-hidden">
    <div class="space-y-8">
      <SettingsPanelError
        v-if="loadError"
        :title="t('settings.ocr.loadFailed')"
        :description="t('settings.ocr.loadFailedDesc')"
        :retry-text="t('common.retry')"
        :loading="loadingSettings"
        @retry="loadSettings"
      />
      <!-- OCR 设置分组 -->
      <div v-else>
        <h3 class="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">{{ t('settings.ocr.title') }}</h3>
        <p v-if="loadingSettings" class="ocr-loading" role="status">{{ t('settings.ocr.loading') }}</p>
        <div class="rounded-xl border border-gray-200 dark:border-gray-800 bg-(--color-surface) overflow-hidden">
          <!-- OCR 提供商 -->
          <div class="px-4 py-3.5 flex items-center justify-between gap-4 border-b border-gray-100 dark:border-gray-800">
            <div class="flex flex-col gap-1 min-w-0">
              <span class="text-base text-gray-900 dark:text-gray-100">{{ t('settings.ocr.provider') }}</span>
              <span class="text-xs text-gray-500 dark:text-gray-400">{{ t('settings.ocr.providerDesc') }}<span class="text-[#409eff] cursor-pointer hover:underline" @click="openOcrDocs">{{ t('settings.ocr.viewDocs') }}</span></span>
            </div>
            <el-select v-model="settingsForm.provider" :placeholder="t('settings.ocr.selectProvider')" style="width: 200px;" class="shrink-0">
              <ReOption :label="t('settings.ocr.disabled')" value="none" />
              <ReOption :label="t('settings.ocr.umiLocal')" value="umi" />
            </el-select>
          </div>

          <!-- UMI-OCR 配置 -->
          <template v-if="settingsForm.provider === 'umi'">
            <div class="px-4 py-3.5 flex items-center justify-between gap-4 border-b border-gray-100 dark:border-gray-800">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-base text-gray-900 dark:text-gray-100">{{ t('settings.ocr.serviceHost') }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ t('settings.ocr.serviceHostDesc') }}</span>
              </div>
              <el-input v-model="settingsForm.umiHost" placeholder="127.0.0.1" style="width: 200px;" class="shrink-0" />
            </div>

            <div class="px-4 py-3.5 flex items-center justify-between gap-4">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-base text-gray-900 dark:text-gray-100">{{ t('settings.ocr.servicePort') }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ t('settings.ocr.servicePortDesc') }}</span>
              </div>
              <ReNumberInput v-model="settingsForm.umiPort" :min="1" :max="65535" placeholder="1224" class="shrink-0" />
            </div>
          </template>

          <!-- 百度 OCR 配置（暂时隐藏） -->
          <template v-if="false">
            <div class="px-4 py-3.5 flex items-center justify-between gap-4 border-b border-gray-100 dark:border-gray-800">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-base text-gray-900 dark:text-gray-100">API Key</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ t('settings.ocr.baiduApiKeyDesc') }}</span>
              </div>
              <el-input v-model="settingsForm.baiduApiKey" :placeholder="t('settings.ocr.enterApiKey')" style="width: 320px;" class="shrink-0" />
            </div>

            <div class="px-4 py-3.5 flex items-center justify-between gap-4">
              <div class="flex flex-col gap-1 min-w-0">
                <span class="text-base text-gray-900 dark:text-gray-100">Secret Key</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ t('settings.ocr.baiduSecretKeyDesc') }}</span>
              </div>
              <el-input v-model="settingsForm.baiduSecretKey" :placeholder="t('settings.ocr.enterSecretKey')" type="password" show-password style="width: 320px;" class="shrink-0" />
            </div>
          </template>

          <!-- 提示信息 -->
          <div class="px-4 py-3.5 bg-gray-50 dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800">
            <div class="text-xs text-gray-500 dark:text-gray-400 space-y-1">
              <template v-if="settingsForm.provider === 'none'">
                <div>{{ t('settings.ocr.disabledTip') }}</div>
              </template>
              <template v-else>
                <div>{{ t('settings.ocr.umiTip1') }}</div>
                <div>{{ t('settings.ocr.umiTip2') }}</div>
                <div>{{ t('settings.ocr.umiTip3') }}</div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch, onBeforeUnmount } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { apiService } from '@/services/ApiService'
import { usePopup } from '@/composables/usePopup'
import { registerSettingsPanel, type SettingsPanelSaveState } from '@/composables/useSettingsSaveStatus'
import { openInExternalBrowser } from '@/utils/browserUtils'
import { useI18n } from 'vue-i18n'
import ReNumberInput from '@repo/ui/re-input-number'
import { ReOption } from '@repo/ui/re-kit'
import SettingsPanelError from './SettingsPanelError.vue'

const { t } = useI18n()
const { notify } = usePopup()

// 表单引用
const formRef = ref(null)

// 表单数据
const settingsForm = reactive({
  provider: 'none',
  umiHost: '127.0.0.1',
  umiPort: 1224,
  baiduApiKey: '',
  baiduSecretKey: '',
})

// 原始设置备份，用于对比是否有改动
const originalSettings = ref<any>(null)
/** 是否至少成功加载过一次：未加载成功前禁止自动保存，避免默认值覆盖库内真实配置 */
const loadedOnce = ref(false)
/** 加载状态：失败必须常驻展示并可重试，不能用默认值冒充已加载 */
const loadingSettings = ref(false)
const loadError = ref(false)

// 计算是否有改动
const hasChanges = computed(() => {
  if (!originalSettings.value) return false
  return JSON.stringify(settingsForm) !== JSON.stringify(originalSettings.value)
})

// 壳层保存状态：防抖等待期 hasChanges 为真即 dirty，handleSave 成功后清零
const panelState = reactive<SettingsPanelSaveState>({
  id: 'ocr-config',
  dirty: false,
  saving: false,
  savedAt: null,
  error: '',
})
const unregisterPanel = registerSettingsPanel(panelState)
onBeforeUnmount(unregisterPanel)
watch(hasChanges, (v) => { panelState.dirty = v }, { flush: 'post' })

// 自动保存（防抖 300ms）
const debouncedSave = useDebounceFn(async () => {
  if (!loadedOnce.value || loadError.value || !hasChanges.value) return
  await handleSave()
}, 300)

// 监听设置变化自动保存
watch(() => ({
  provider: settingsForm.provider,
  umiHost: settingsForm.umiHost,
  umiPort: settingsForm.umiPort,
}), () => {
  debouncedSave()
}, { deep: true })

// 打开 OCR 使用说明
const openOcrDocs = () => {
  openInExternalBrowser('https://ai.dingd.cn/docs/ocr')
}

// 加载 OCR 分组设置
const loadSettings = async () => {
  loadingSettings.value = true
  loadError.value = false
  try {
    const response = await apiService.fetchGroupSettings('ocr')

    // 填充表单
    settingsForm.provider = response.provider || 'none'
    settingsForm.umiHost = response.umiHost || '127.0.0.1'
    settingsForm.umiPort = response.umiPort || 1224
    settingsForm.baiduApiKey = response.baiduApiKey || ''
    settingsForm.baiduSecretKey = response.baiduSecretKey || ''

    // 备份原始数据，并仅在真实加载成功后允许自动保存
    originalSettings.value = JSON.parse(JSON.stringify(settingsForm))
    loadedOnce.value = true
  } catch (error) {
    console.error('获取 OCR 设置失败:', error)
    // 失败常驻展示并可重试：不把默认值当作已加载配置，也不静默放行自动保存
    loadError.value = true
  } finally {
    loadingSettings.value = false
  }
}

// 保存设置
const handleSave = async () => {
  if (!loadedOnce.value || loadError.value) return
  panelState.saving = true
  panelState.error = ''
  try {
    // 构造保存数据
    const dataToSave: Record<string, any> = {
      provider: settingsForm.provider,
    }

    if (settingsForm.provider === 'umi') {
      dataToSave.umiHost = settingsForm.umiHost || '127.0.0.1'
      dataToSave.umiPort = settingsForm.umiPort || 1224
    } else if (settingsForm.provider === 'baidu') {
      dataToSave.baiduApiKey = settingsForm.baiduApiKey || ''
      dataToSave.baiduSecretKey = settingsForm.baiduSecretKey || ''
    }

    // 使用分组设置接口更新 ocr 分组
    await apiService.updateGroupSettings('ocr', dataToSave)

    // 保存成功后更新原始数据备份（hasChanges 随之清零，dirty 由 watch 跟随）
    originalSettings.value = JSON.parse(JSON.stringify(settingsForm))
    panelState.savedAt = Date.now()

    notify.success(t('common.saveSuccess'), t('settings.ocr.updated'))
  } catch (error: any) {
    console.error('保存 OCR 设置失败:', error)
    panelState.error = error.message || t('common.error.unknown')
    notify.error(t('common.saveFailed'), error.message || t('common.error.unknown'))
  } finally {
    panelState.saving = false
  }
}

// 生命周期
onMounted(() => {
  loadSettings()
})
</script>

<style scoped>
.ocr-loading {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}
</style>
