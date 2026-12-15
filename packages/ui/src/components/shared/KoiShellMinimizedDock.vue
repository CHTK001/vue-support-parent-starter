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
        :title="restoreTitle"
        :aria-label="restoreLabel"
        @click="$emit('restore')"
      >
        <el-icon class="koi-shell-minimized-dock__icon"><Files /></el-icon>
        <span class="koi-shell-minimized-dock__title">{{ title }}</span>
      </button>
      <button
        type="button"
        class="koi-shell-minimized-dock__close"
        :title="closeTitle"
        :aria-label="closeLabel"
        @click="$emit('close')"
      >
        <el-icon class="koi-shell-minimized-dock__close-icon"><Close /></el-icon>
      </button>
    </div>
    <!-- 全部恢复：只在最底一条浮标上出现（同类窗口计数 > 1 时） -->
    <button
      v-if="visible && stackIndex === 0 && dockCount > 1"
      type="button"
      class="koi-shell-minimized-dock__restore-all"
      :style="restoreAllStyle"
      :aria-label="`全部恢复（${dockCount} 个窗口）`"
      :title="`全部恢复（${dockCount} 个窗口）`"
      @click="$emit('restoreAll')"
    >
      全部恢复 <span class="koi-shell-minimized-dock__count">{{ dockCount }}</span>
    </button>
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

const props = withDefaults(
  defineProps<{
    visible: boolean;
    title: string;
    tooltip: string;
    stackIndex: number;
    /** 同一浮标栈里当前最小化的窗口总数（>1 时最底浮标显示「全部恢复」） */
    dockCount?: number;
  }>(),
  { dockCount: 1 },
);

defineEmits<{
  restore: [];
  close: [];
  restoreAll: [];
}>();

const dockStyle = computed(() => {
  const i = Math.max(0, props.stackIndex);
  return {
    bottom: `${KOI_MINIMIZED_DOCK_EDGE + i * KOI_MINIMIZED_DOCK_STEP}px`,
    zIndex: 3000 + i,
  };
});

/** 恢复按钮读屏名带标题：多窗口时屏幕阅读器能分清是哪个窗口（无标题时回落 tooltip） */
const restoreLabel = computed(() => (props.title ? `${props.tooltip}：${props.title}` : props.tooltip));
const restoreTitle = computed(() => props.title || props.tooltip);
/** 关闭按钮读屏名带标题；tooltip 是恢复语义（默认「恢复窗口」），含它时只留标题上下文、其余原样带标题 */
const closeLabel = computed(() =>
  props.title ? (props.tooltip === "恢复窗口" ? `关闭窗口：${props.title}` : `${props.tooltip}：${props.title}`) : "关闭窗口",
);
const closeTitle = computed(() => (props.title ? closeLabel.value : "关闭窗口"));

/** 「全部恢复」停在最高一条浮标正上方一行（按总数步进） */
const restoreAllStyle = computed(() => ({
  bottom: `${KOI_MINIMIZED_DOCK_EDGE + Math.max(1, props.dockCount) * KOI_MINIMIZED_DOCK_STEP}px`,
  zIndex: 3000 + Math.max(0, props.stackIndex),
}));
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

  &:focus-visible {
    outline: 2px solid var(--rm-primary, var(--el-color-primary));
    outline-offset: -2px;
    box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary, var(--el-color-primary)));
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

  &:focus-visible {
    outline: 2px solid var(--rm-primary, var(--el-color-primary));
    outline-offset: -2px;
    box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary, var(--el-color-primary)));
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
  /* 不能缩：flex:0 1 auto + min-width:0 时内在尺寸只算 min-content，标题被压到两字。
     改为 flex:0 0 auto 并靠 max-width 钳制，长标题走省略号截断。 */
  flex: 0 0 auto;
  max-width: 168px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.35;
}

.koi-shell-minimized-dock__restore-all {
  position: fixed;
  left: 16px;
  box-sizing: border-box;
  height: 28px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-primary);
  box-shadow: var(--el-box-shadow-light);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;

  &:hover {
    border-color: color-mix(in srgb, var(--el-color-primary) 50%, var(--el-border-color));
    color: var(--el-color-primary);
  }

  &:active {
    transform: translateY(1px);
  }

  &:focus-visible {
    outline: 2px solid var(--rm-primary, var(--el-color-primary));
    outline-offset: -2px;
    box-shadow: var(--focus-ring, inset 0 0 0 3px var(--rm-primary, var(--el-color-primary)));
  }
}

.koi-shell-minimized-dock__count {
  min-width: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .koi-shell-minimized-dock,
  .koi-shell-minimized-dock__close,
  .koi-shell-minimized-dock__restore-all { transition: none; }
}
</style>