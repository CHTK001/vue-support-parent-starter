<template>
  <div class="koi-shell-header-actions">
    <slot />
    <button v-if="showMinimize" type="button" class="koi-toolbar-btn" aria-label="收起" @click="emit('minimize')">—</button>
    <button v-if="showMaximize" type="button" class="koi-toolbar-btn" :aria-label="isMaximized ? '还原' : '最大化'" @click="emit('toggle-maximize')">{{ isMaximized ? '❐' : '□' }}</button>
    <button v-if="showFullscreen" type="button" class="koi-toolbar-btn" :aria-label="isFullscreen ? '退出全屏' : '全屏'" @click="emit('toggle-fullscreen')">⛶</button>
    <button type="button" class="koi-toolbar-btn koi-toolbar-btn--close" aria-label="关闭此对话框" @click="emit('close')">×</button>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  isFullscreen?: boolean; isMaximized?: boolean;
  showMinimize?: boolean; showMaximize?: boolean; showFullscreen?: boolean;
  /** 仅声明以拦截属性透传：size/closeOnly 不被消费，落到 DOM 会被 UnoCSS [size~="md"] 命中成 28rem 方块 */
  size?: string; closeOnly?: boolean;
}>(), { isFullscreen: false, isMaximized: false, showMinimize: true, showMaximize: true, showFullscreen: true });
const emit = defineEmits<{ minimize: []; "toggle-maximize": []; "toggle-fullscreen": []; close: [] }>();
</script>

<style scoped>
.koi-shell-header-actions { display: inline-flex; align-items: center; gap: 2px; }
.koi-toolbar-btn { appearance: none; border: 0; background: transparent; color: var(--el-text-color-regular); cursor: pointer; min-width: 26px; height: 26px; border-radius: 6px; }
.koi-toolbar-btn:hover { background: var(--el-fill-color-light); }
</style>
