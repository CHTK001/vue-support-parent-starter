<!--
 * 下载按钮（@pages/generator）。
 *
 * 移植自上游 `src/components/common/DownloadButton.tsx`：以 Blob 触发浏览器下载。
 * 失败时把真实原因说清（不是「无法开始下载」的空话之外还有可读提示）。
-->
<script setup lang="ts">
import { ref } from 'vue'
import { msgError, msgSuccess } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import { zh } from '../i18n/locales/zh'

const props = withDefaults(
  defineProps<{
    content: string
    filename: string
    label?: string
    className?: string
    size?: 'large' | 'default' | 'small' | 'mini'
    variant?: 'default' | 'primary' | 'success' | 'warning' | 'info' | 'danger'
  }>(),
  { size: 'small', variant: 'default' },
)
const emit = defineEmits<{ (e: 'downloaded'): void }>()

const downloadFailed = ref(false)

const handleDownload = () => {
  downloadFailed.value = false
  let url: string | undefined
  let anchor: HTMLAnchorElement | undefined
  try {
    const blob = new Blob([props.content], { type: 'text/plain' })
    url = URL.createObjectURL(blob)
    anchor = document.createElement('a')
    anchor.href = url
    anchor.download = props.filename
    document.body.appendChild(anchor)
    anchor.click()
    msgSuccess(zh.interaction.downloaded)
    emit('downloaded')
  } catch {
    downloadFailed.value = true
    msgError(zh.interaction.downloadFailed)
  } finally {
    anchor?.remove()
    if (url) URL.revokeObjectURL(url)
  }
}
</script>

<template>
  <span class="sg-download-button">
    <ReButton
      :type="variant === 'default' ? undefined : variant"
      :plain="variant === 'default'"
      :size="size"
      icon="Download"
      :aria-label="label ?? zh.keyDisplay.download"
      :class="className"
      @click="handleDownload"
    >
      {{ label ?? zh.keyDisplay.download }}
    </ReButton>
    <span
      role="status"
      aria-live="polite"
      :class="downloadFailed ? 'sg-download-button__hint is-error' : 'sr-only'"
    >{{ downloadFailed ? zh.interaction.downloadFailed : '' }}</span>
  </span>
</template>

<style scoped>
.sg-download-button {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}
.sg-download-button__hint {
  max-width: 192px;
  font-size: var(--font-size-small);
  line-height: 1.5;
  color: var(--status-error);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
