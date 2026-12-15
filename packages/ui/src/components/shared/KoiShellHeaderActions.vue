<template>
  <div class="koi-shell-header-actions" :class="`koi-shell-header-actions--${size}`">
    <!-- 业务自定义操作（ReDialog #header-actions 插槽透传），排在内置壳按钮左侧；
         抽屉不传插槽时这里没有内容，不产生额外节点 -->
    <slot />
    <el-tooltip v-if="!closeOnly && showMinimize" content="最小化" placement="bottom">
      <button
        type="button"
        class="koi-toolbar-btn"
        aria-label="最小化"
        aria-keyshortcuts="Control+M"
        @click="$emit('minimize')"
      >
        <el-icon :size="iconSize"><Minus /></el-icon>
      </button>
    </el-tooltip>
    <el-tooltip
      v-if="!closeOnly && (showMaximize || showFullscreen)"
      :content="isShownMaximized ? '还原' : '最大化'"
      placement="bottom"
    >
      <button
        type="button"
        class="koi-toolbar-btn"
        :aria-label="isShownMaximized ? '还原' : '最大化'"
        :aria-pressed="isShownMaximized"
        @click="emitMaximize"
      >
        <el-icon :size="iconSize" v-if="!isShownMaximized"><Expand /></el-icon>
        <el-icon :size="iconSize" v-else><ScaleToOriginal /></el-icon>
      </button>
    </el-tooltip>
    <el-tooltip content="关闭" placement="bottom">
      <button type="button" class="koi-toolbar-btn koi-toolbar-btn--close" aria-label="关闭" @click="$emit('close')">
        <el-icon :size="iconSize"><Close /></el-icon>
      </button>
    </el-tooltip>
  </div>
</template>

<script setup lang="ts">
/**
 * 弹窗 / 抽屉共用的窗口壳操作区：最小化 / 最大化 / 关闭。
 *
 * <p>两处只有视觉档位不同（弹窗头部更紧凑用 14px 图标，抽屉用 18px），
 * 用 {@code size} 切换；行为与显隐规则完全一致，实现只有这一份。</p>
 *
 * <p>全屏与最大化仅差 16px 内缩，已合并：只保留最大化入口。全屏相关 props/emits
 * 作为兼容别名保留（`isFullscreen`/`showFullscreen`/`toggleFullscreen` 转发到最大化），
 * 不再渲染独立按钮；宿主继续传旧 prop 不会报错，实际行为与最大化一致。</p>
 */
import { computed } from "vue";
import { Minus, Expand, ScaleToOriginal, Close } from "@element-plus/icons-vue";

const props = withDefaults(
  defineProps<{
    /** @deprecated 全屏已合并到最大化；仅兼容旧调用方，按 maximized 展示 */
    isFullscreen?: boolean;
    /** 是否处于最大化（决定按钮的图标与提示文案） */
    isMaximized?: boolean;
    /** 视觉档位：sm = 弹窗头部（14px 图标），md = 抽屉头部（18px 图标） */
    size?: "sm" | "md";
    /** 是否显示最小化按钮 */
    showMinimize?: boolean;
    /** 是否显示最大化按钮 */
    showMaximize?: boolean;
    /** @deprecated 全屏已合并到最大化；开启后走最大化按钮（保留以兼容旧调用） */
    showFullscreen?: boolean;
    /** 仅保留关闭按钮（隐藏最小化/最大化），设置类抽屉使用 */
    closeOnly?: boolean;
  }>(),
  {
    size: "sm",
    isFullscreen: false,
    isMaximized: false,
    showMinimize: false,
    showMaximize: false,
    showFullscreen: true,
    closeOnly: false,
  },
);

const emit = defineEmits<{
  minimize: [];
  toggleMaximize: [];
  /** @deprecated 转发到最大化切换 */
  toggleFullscreen: [];
  close: [];
}>();

/** 实际展示状态：最大化镜像（fullscreen 已合并，取两者之或） */
const isShownMaximized = computed(() => props.isMaximized === true || props.isFullscreen === true);

function emitMaximize(): void {
  emit("toggleMaximize");
  // 旧监听方仍能收到全屏事件（此时 maximized 即旧 fullscreen 语义）
  emit("toggleFullscreen");
}

const iconSize = computed(() => (props.size === "md" ? 18 : 14));
</script>

<style lang="scss" scoped>
.koi-shell-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;

  &--sm {
    margin-left: 8px;
  }

  &--md {
    margin-left: 12px;
  }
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
  &:focus-visible { outline: 2px solid var(--rm-primary); outline-offset: -2px; box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary)); }

  :deep(.el-icon) {
    font-size: 13px;
  }
}

/* 抽屉档图标略大（原 ReDrawer 实现口径） */
.koi-shell-header-actions--md :deep(.el-icon) {
  font-size: 16px;
}

@media (prefers-reduced-motion: reduce) { .koi-toolbar-btn { transition: none; } }
</style>