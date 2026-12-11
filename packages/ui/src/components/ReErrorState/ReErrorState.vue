<template>
  <div
    class="re-error-state"
    :class="[
      `re-error-state--${type}`,
      `re-error-state--${size}`,
      { 'is-retrying': loading, 'is-status-only': isStatusOnly, 'is-spinning': type === 'loading' },
    ]"
    :role="isAccessState ? 'status' : 'alert'"
    :aria-live="loading ? 'polite' : 'off'"
    :aria-busy="loading"
  >
    <div class="re-error-state__figure" aria-hidden="true">
      <div class="re-error-state__icon">
        <slot name="icon">
          <ReIcon :name="resolvedIcon" :size="size === 'compact' ? 20 : 26" />
        </slot>
      </div>
    </div>

    <h3 v-if="resolvedTitle" class="re-error-state__title">
      <slot name="title">{{ resolvedTitle }}</slot>
    </h3>
    <p v-if="resolvedDescription" class="re-error-state__description">
      <slot name="description">{{ resolvedDescription }}</slot>
    </p>

    <div v-if="resolvedRetryText || $slots.action" class="re-error-state__actions">
      <ReButton
        v-if="resolvedRetryText"
        type="primary"
        size="small"
        :icon="loading ? 'Loading' : 'RefreshRight'"
        :loading="loading"
        :disabled="loading"
        :tip="resolvedRetryText"
        :aria-label="resolvedRetryText"
        @click="emit('retry')"
      >{{ loading ? retryLoadingText : resolvedRetryText }}</ReButton>
      <slot name="action" />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * ReErrorState —— ReEmpty 风格的失败/重试占位组件。
 *
 * <p>用于面板、表格或页面级请求失败；区别于细长错误条，它占用明确的内容区域，
 * 对服务器错误、网络错误、鉴权失败与资源不存在提供统一但可区分的状态文案。</p>
 */
import { computed } from "vue";
import ReButton from "../ReButton";
import ReIcon from "../ReIcon";
import { ERROR_STATE_DEFAULTS, type ErrorStateType } from "./types";

defineOptions({ name: "ReErrorState", inheritAttrs: true });

const props = withDefaults(
  defineProps<{
    /** 失败类型 */
    type?: ErrorStateType;
    /** 标题；空串表示使用类型默认文案 */
    title?: string;
    /** 描述；空串表示使用类型默认文案 */
    description?: string;
    /** 重试按钮文案；空串不显示按钮 */
    retryText?: string;
    /** 重试中的按钮文案 */
    retryLoadingText?: string;
    /** 重试中：禁用按钮并显示旋转图标 */
    loading?: boolean;
    /** 紧凑布局用于卡片/抽屉，默认布局用于页面主区域 */
    size?: "compact" | "default";
  }>(),
  {
    type: "error",
    title: "",
    description: "",
    retryText: undefined,
    retryLoadingText: "重新加载中…",
    loading: false,
    size: "default",
  },
);

const emit = defineEmits<{
  /** 单击重试按钮 */
  retry: [];
}>();

const defaults = computed(() => ERROR_STATE_DEFAULTS[props.type]);
const resolvedIcon = computed(() => defaults.value.icon);
const resolvedTitle = computed(() => props.title || defaults.value.title);
const resolvedDescription = computed(() => props.description || defaults.value.description);
const isAccessState = computed(
  () =>
    props.type === "auth" ||
    props.type === "notFound" ||
    props.type === "empty" ||
    props.type === "loading",
);
const isStatusOnly = computed(() => props.type === "empty" || props.type === "loading");
const resolvedRetryText = computed(() => {
  if (props.retryText != null) return props.retryText;
  return isAccessState.value ? "" : "重新加载";
});
</script>

<style scoped>
.re-error-state {
  display: flex;
  width: 100%;
  min-height: 260px;
  box-sizing: border-box;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px 24px;
  color: var(--text-secondary);
  text-align: center;
}

.re-error-state--compact {
  min-height: 168px;
  padding: 22px 16px;
  gap: 8px;
}

.re-error-state__figure {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 2px;
}

.re-error-state__icon {
  display: flex;
  width: 52px;
  height: 52px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--status-error-border);
  border-radius: 50%;
  background: var(--status-error-bg);
  color: var(--status-error);
}

.re-error-state--compact .re-error-state__icon {
  width: 40px;
  height: 40px;
}

.re-error-state--auth .re-error-state__icon,
.re-error-state--notFound .re-error-state__icon,
.re-error-state--empty .re-error-state__icon,
.re-error-state--loading .re-error-state__icon {
  border-color: var(--border-default);
  background: var(--bg-fill);
  color: var(--text-secondary);
}

.re-error-state.is-spinning .re-error-state__icon {
  animation: re-error-state-spin 1s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .re-error-state.is-spinning .re-error-state__icon {
    animation: none;
  }
}

@keyframes re-error-state-spin {
  to {
    transform: rotate(360deg);
  }
}

.re-error-state__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.re-error-state__description {
  max-width: 380px;
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.re-error-state__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 4px;
}
</style>
