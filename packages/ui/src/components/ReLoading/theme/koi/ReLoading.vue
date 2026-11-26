<script setup lang="ts">
/**
 * ReLoading koi 主题 —— 全屏加载遮罩（KoiLoading 移植）
 *
 * 轻量旋转指示和加载文案，不依赖 SVG 滤镜或图片资源。
 */
import "../../../shared/modern-vars.css";
defineOptions({ name: "ReLoading", inheritAttrs: true });

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    text?: string;
  }>(),
  { loading: false, text: "加载中" },
);
</script>

<template>
  <span class="re-loading" v-bind="$attrs">
    <!-- 透传业务子项：ReLoading 是加载态容器（全屏遮罩），子项必须保留在 DOM 中
        ，否则加载完成后内容不可见（主题逻辑只负责盖遮罩，不负责丢内容） -->
    <slot />
    <transition name="el-fade-in-linear">
      <div v-if="props.loading" class="koi-loading-box" role="status" aria-live="polite">
        <div class="koi-loading">
          <span class="koi-loading__spinner" aria-hidden="true"></span>
          <span>{{ props.text }}</span>
        </div>
      </div>
    </transition>
  </span>
</template>

<style scoped lang="scss">
.koi-loading-box {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100vw;
  height: 100vh;
  background: var(--rm-overlay);

  .koi-loading {
    display: flex;
    align-items: center;
    flex-direction: column;
    gap: 16px;
    padding: 28px 36px;
    border-radius: var(--rm-radius-xl);
    background: var(--rm-bg-overlay);
    color: var(--rm-text-secondary);
    font-size: var(--rm-font-sm);
    box-shadow: var(--rm-shadow-lg);
  }
  .koi-loading__spinner {
    width: 32px;
    height: 32px;
    border: 3px solid var(--rm-border-light);
    border-top-color: var(--rm-primary);
    border-radius: var(--rm-radius-full);
    animation: koi-loading-spin .8s linear infinite;
  }
  @keyframes koi-loading-spin { to { transform: rotate(360deg); } }
}
@media (prefers-reduced-motion: reduce) { .koi-loading-box .koi-loading__spinner { animation: none; } }
</style>
