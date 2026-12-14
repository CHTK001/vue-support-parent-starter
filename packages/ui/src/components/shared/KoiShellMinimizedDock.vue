<template>
  <Teleport to="body">
    <!-- v-if 而非 v-show：未最小化时不留空占位。
         每个 ReDialog/ReDrawer 实例都会 Teleport 一个，v-show 会留下一堆
         display:none 的浮标常驻 body。 -->
    <div
      v-if="visible"
      class="koi-shell-minimized-dock"
      :style="dockStyle"
      role="group"
      :aria-label="tooltip"
    >
      <button
        type="button"
        class="koi-shell-minimized-dock__restore"
        :title="title || tooltip"
        :aria-label="tooltip"
        @click="$emit('restore')"
      >
        <el-icon class="koi-shell-minimized-dock__icon"><Files /></el-icon>
        <span class="koi-shell-minimized-dock__title">{{ title }}</span>
      </button>
      <button
        type="button"
        class="koi-shell-minimized-dock__close"
        title="关闭窗口"
        aria-label="关闭窗口"
        @click="$emit('close')"
      >
        <el-icon class="koi-shell-minimized-dock__close-icon"><Close /></el-icon>
      </button>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * 弹窗 / 抽屉共用的「最小化浮标」。
 *
 * <p>组件本体只有一份，ReDialog 与 ReDrawer 直接引用这里；堆叠常量与堆叠栈见
 * {@code shared/koiWindowShell}，两侧共用同一条栈，浮标按收起顺序自下而上排列。</p>
 *
 * <p>浮标是「容器 + 两个按钮」：主体恢复窗口，右侧 × 直接关闭该窗口
 * （收起后窗口的 visible 已是 false，关闭即清掉浮标并销毁实例）。</p>
 */
import { computed } from "vue";
import { Files, Close } from "@element-plus/icons-vue";
import { KOI_MINIMIZED_DOCK_EDGE, KOI_MINIMIZED_DOCK_STEP } from "./koiWindowShell";

const props = defineProps<{
  visible: boolean;
  title: string;
  tooltip: string;
  stackIndex: number;
}>();

defineEmits<{
  restore: [];
  close: [];
}>();

const dockStyle = computed(() => {
  const i = Math.max(0, props.stackIndex);
  return {
    bottom: `${KOI_MINIMIZED_DOCK_EDGE + i * KOI_MINIMIZED_DOCK_STEP}px`,
    zIndex: 3000 + i,
  };
});
</script>

<style lang="scss" scoped>
.koi-shell-minimized-dock {
  position: fixed;
  left: 16px;
  right: auto;
  box-sizing: border-box;
  width: max-content;
  max-width: min(220px, calc(100vw - 32px));
  min-width: 0;
  min-height: 32px;
  margin: 0;
  padding: 0;
  display: inline-flex;
  align-items: stretch;
  overflow: hidden;
  color: var(--el-text-color-primary);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color-overlay);
  box-shadow: var(--el-box-shadow);
  transition: border-color 0.2s ease;

  &:hover {
    border-color: color-mix(in srgb, var(--el-color-primary) 45%, var(--el-border-color));
  }
}

.koi-shell-minimized-dock__restore {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 30px;
  margin: 0;
  padding: 4px 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color-light);
  }

  &:active {
    background: var(--el-fill-color);
  }
}

.koi-shell-minimized-dock__close {
  flex: 0 0 auto;
  width: 26px;
  margin: 0;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-left: 1px solid var(--el-border-color-lighter);
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;

  &:hover {
    color: var(--el-color-danger);
    background: color-mix(in srgb, var(--el-color-danger-light-9) 82%, var(--el-fill-color-light));
  }

  &:active {
    transform: scale(0.96);
  }
}

.koi-shell-minimized-dock__icon {
  flex-shrink: 0;
  font-size: 15px;
  color: var(--el-text-color-regular);

  :deep(svg) {
    width: 1em;
    height: 1em;
  }
}

.koi-shell-minimized-dock__close-icon {
  font-size: 13px;

  :deep(svg) {
    width: 1em;
    height: 1em;
  }
}

.koi-shell-minimized-dock__title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.35;
}

@media (prefers-reduced-motion: reduce) {
  .koi-shell-minimized-dock,
  .koi-shell-minimized-dock__close { transition: none; }
}
</style>