<template>
  <div class="settings-panel-error" role="alert">
    <el-icon class="spe-icon"><WarningFilled /></el-icon>
    <p class="spe-title">{{ title }}</p>
    <p v-if="description" class="spe-desc">{{ description }}</p>
    <ReButton size="small" type="primary" plain :loading="loading" :disabled="loading" @click="$emit('retry')">
      {{ retryText }}
    </ReButton>
  </div>
</template>

<script setup lang="ts">
import { WarningFilled } from '@element-plus/icons-vue'
import ReButton from '@repo/ui/re-button'

/**
 * 设置面板统一「加载失败 → 重试」态。
 *
 * <p>各配置 tab 的数据源（merged / definitions 等）加载失败时，原先只弹一条
 * toast，用户只能整页刷新恢复。这个组件给出常驻的失败态与重试入口：
 * 文案由调用方传入（组件本身不依赖 i18n），retry 事件回到调用方的加载函数。</p>
 */
defineOptions({ name: 'SettingsPanelError' })
defineProps<{
  title: string
  description?: string
  retryText?: string
  loading?: boolean
}>()
defineEmits<{ retry: [] }>()
</script>

<style scoped>
.settings-panel-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 36px 16px;
  text-align: center;
  border: 1px dashed var(--el-border-color);
  border-radius: var(--el-radius-xl, 16px);
  background: var(--el-bg-color);
}
.spe-icon {
  font-size: 30px;
  color: var(--el-color-warning);
}
.spe-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.spe-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  max-width: 420px;
}
.settings-panel-error .el-button {
  margin-top: 6px;
}
</style>
