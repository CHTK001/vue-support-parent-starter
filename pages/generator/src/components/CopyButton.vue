<!--
 * 复制按钮（@pages/generator）。
 *
 * 移植自上游 `src/components/common/CopyButton.tsx`：复制成功后显示「已复制！」，
 * 失败时行内提示可读原因。样式走系统 @repo/ui 的 ReButton（el 布局）+ koi 令牌。
-->
<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue'
import { msgError, msgSuccess } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import { zh } from '../i18n/locales/zh'

const props = withDefaults(
  defineProps<{
    text: string
    label?: string
    className?: string
    size?: 'large' | 'default' | 'small' | 'mini'
    variant?: 'default' | 'primary' | 'success' | 'warning' | 'info' | 'danger'
  }>(),
  { size: 'small', variant: 'default' },
)
const emit = defineEmits<{ (e: 'copied'): void }>()

const copied = ref(false)
const copyFailed = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

const ariaLabel = computed(() =>
  copied.value ? zh.keyDisplay.copied : (props.label ?? zh.keyDisplay.copy),
)

const handleCopy = async () => {
  if (resetTimer) clearTimeout(resetTimer)
  copyFailed.value = false
  copied.value = false
  try {
    await navigator.clipboard.writeText(props.text)
    copied.value = true
    resetTimer = setTimeout(() => (copied.value = false), 2000)
    msgSuccess(zh.keyDisplay.copied)
    emit('copied')
  } catch {
    copyFailed.value = true
    msgError(zh.interaction.copyFailed)
  }
}

onBeforeUnmount(() => {
  if (resetTimer) clearTimeout(resetTimer)
})
</script>

<template>
  <span class="sg-copy-button">
    <ReButton
      :type="variant === 'default' ? undefined : variant"
      :plain="variant === 'default'"
      :size="size"
      :icon="copied ? 'Check' : 'CopyDocument'"
      :aria-label="ariaLabel"
      :class="className"
      @click="handleCopy"
    >
      {{ label ?? zh.keyDisplay.copy }}
    </ReButton>
    <span
      role="status"
      aria-live="polite"
      :class="copyFailed ? 'sg-copy-button__hint is-error' : 'sr-only'"
    >{{ copyFailed ? zh.interaction.copyFailed : copied ? zh.keyDisplay.copied : '' }}</span>
  </span>
</template>

<style scoped>
.sg-copy-button {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}
.sg-copy-button__hint {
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
