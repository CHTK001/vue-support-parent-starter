<template>
  <div class="flex-1">
    <SettingsCard
      title="本地模型访问密钥"
      subtitle="控制 ONNX 与 Web 浏览器本地推理的访问，仅管理员可配置与查看">
      <!--
        两个平台的密钥都是「留空 = 不启用校验」：不配置时任何用户都能使用该平台；
        配置后，非管理员必须携带匹配密钥才能拉取对应平台模型目录 / 发起对话
        （后端逐请求校验；Web 推理发生在浏览器里，开聊前由前端先调后端校验接口把关）。
      -->
      <SettingsRow
        label="ONNX 平台密钥"
        description="使用 ONNX 模型（模型目录、对话）时需携带；留空 = 不启用校验">
        <el-input
          v-model="form.onnx_app_key"
          type="password"
          show-password
          clearable
          placeholder="未配置（该平台不启用访问控制）"
          :disabled="loading" />
      </SettingsRow>
      <SettingsRow
        label="Web 推理平台密钥"
        description="使用 Web 浏览器推理模型开聊前，由后端校验；留空 = 不启用校验">
        <el-input
          v-model="form.web_app_key"
          type="password"
          show-password
          clearable
          placeholder="未配置（该平台不启用访问控制）"
          :disabled="loading" />
      </SettingsRow>
      <div class="platform-key-actions">
        <ReButton type="primary" :loading="saving" @click="save">保存</ReButton>
        <span class="platform-key-hint">
          保存后立即生效；清空某个密钥即关闭该平台的访问控制。普通用户使用对应平台模型时由后端逐请求校验。
        </span>
      </div>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, onMounted } from 'vue'
import { apiService } from '@/services/ApiService'
import { usePopup } from '@/composables/usePopup'
import SettingsCard from './SettingsCard.vue'
import SettingsRow from './SettingsRow.vue'
import ReButton from '@repo/ui/re-button'

const { notify } = usePopup()

const form = reactive({
  onnx_app_key: '',
  web_app_key: '',
})
const loading = ref(false)
const saving = ref(false)

/** 读取 platform 分组当前值（管理员读全局层原值；字段均 adminOnly，非管理员读不到） */
const load = async () => {
  loading.value = true
  try {
    const response = await apiService.fetchGroupSettings('platform')
    const data = response?.data || response || {}
    form.onnx_app_key = String(data.onnx_app_key ?? '')
    form.web_app_key = String(data.web_app_key ?? '')
  } catch (error: any) {
    console.error('获取平台访问密钥失败:', error)
    notify.error('加载失败', error?.message || '获取平台访问密钥失败')
  } finally {
    loading.value = false
  }
}

/** 保存到 platform 分组（管理员写全局默认层，后端发布变更事件即时生效） */
const save = async () => {
  saving.value = true
  try {
    await apiService.updateGroupSettings('platform', {
      onnx_app_key: form.onnx_app_key.trim(),
      web_app_key: form.web_app_key.trim(),
    })
    notify.success('保存成功', '平台访问密钥已更新并即时生效')
  } catch (error: any) {
    console.error('保存平台访问密钥失败:', error)
    notify.error('保存失败', error?.message || '保存平台访问密钥失败')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.platform-key-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 4px 16px 6px;
}

.platform-key-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
</style>
