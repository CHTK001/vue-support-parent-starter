<template>
  <div class="koi-shell-header-actions">
    <template v-if="!closeOnly">
      <el-tooltip content="最小化" placement="bottom">
        <button type="button" class="koi-toolbar-btn" aria-label="最小化" @click="$emit('minimize')">
          <el-icon size="18"><Minus /></el-icon>
        </button>
      </el-tooltip>
      <el-tooltip :content="isFullscreen ? '退出全屏' : '全屏'" placement="bottom">
        <button type="button" class="koi-toolbar-btn" :aria-label="isFullscreen ? '退出全屏' : '全屏'" @click="$emit('toggleFullscreen')">
          <el-icon size="18" v-if="!isFullscreen"><FullScreen /></el-icon>
          <el-icon size="18" v-else><Aim /></el-icon>
        </button>
      </el-tooltip>
    </template>
    <el-tooltip content="关闭" placement="bottom">
      <button type="button" class="koi-toolbar-btn koi-toolbar-btn--close" aria-label="关闭" @click="$emit('close')">
        <el-icon size="18"><Close /></el-icon>
      </button>
    </el-tooltip>
  </div>
</template>

<script setup lang="ts">
import { Minus, FullScreen, Close, Aim } from "@element-plus/icons-vue";

withDefaults(
  defineProps<{
    isFullscreen: boolean;
    /** 父级弹窗是否处于打开态 */
    enabled?: boolean;
    /** 仅保留关闭按钮（隐藏最小化/全屏），设置类抽屉使用 */
    closeOnly?: boolean;
  }>(),
  { enabled: true, closeOnly: false },
);

defineEmits<{
  minimize: [];
  toggleFullscreen: [];
  close: [];
}>();
</script>

<style lang="scss" scoped>
.koi-shell-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  margin-left: 12px;
}

.koi-toolbar-btn {
  border: unset;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  color: var(--el-text-color-regular);
  cursor: pointer;
  user-select: none;
  border-radius: var(--rm-radius-sm);
  background: transparent;
  transition: background var(--rm-transition), color var(--rm-transition), transform var(--rm-transition);

  &:hover {
    color: var(--el-color-primary);
    background: color-mix(in srgb, var(--el-color-primary-light-9) 78%, var(--el-fill-color-light));
  }

  &.koi-toolbar-btn--close:hover {
    color: var(--el-color-danger);
    background: color-mix(in srgb, var(--el-color-danger-light-9) 82%, var(--el-fill-color-light));
  }

  &:active {
    transform: scale(0.96);
  }
  &:focus-visible { outline: 2px solid var(--rm-primary); outline-offset: 2px; }

  :deep(.el-icon) {
    font-size: 16px;
  }
}
@media (prefers-reduced-motion: reduce) { .koi-toolbar-btn { transition: none; } }
</style>
