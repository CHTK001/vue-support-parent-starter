<script setup lang="ts">
/**
 * ReLayoutSwitcher —— 侧栏顶部的「视图切换胶囊」（Winc / VS Code 的 activity pill）。
 *
 * <p>一排图标按钮，当前视图用白底浮起，通知点画在右上角；右侧可放窗口控制等动作。
 * 只负责外观与选择事件，视图内容由宿主决定。</p>
 */
import { computed } from "vue";
import ReIcon from "../ReIcon";
import ReLayoutStrokeIcon, { STROKE_ICON_NAMES } from "../ReLayoutStrokeIcon/ReLayoutStrokeIcon.vue";
import type { ReLayoutSwitcherItem } from "./types";

defineOptions({ name: "ReLayoutSwitcher", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 视图项 */
    items?: ReLayoutSwitcherItem[];
    /** 当前视图 id（v-model） */
    modelValue?: string;
  }>(),
  { items: () => [], modelValue: "" },
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "select", id: string): void;
}>();

const activeId = computed(() => props.modelValue || props.items[0]?.id || "");

function pick(id: string): void {
  if (id !== activeId.value) emit("update:modelValue", id);
  emit("select", id);
}

/** 图标名命中描边图标集时走 Winc 式细描边（与页签 / 状态栏同一口径），否则回落 ReIcon */
function isStrokeIcon(name?: string): boolean {
  return !!name && STROKE_ICON_NAMES.has(name);
}
</script>

<template>
  <div v-bind="$attrs" class="re-layout-switcher">
    <slot name="leading" />
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      class="re-layout-switcher__btn"
      :class="{ 'is-active': item.id === activeId }"
      :title="item.title"
      :aria-label="item.title || item.id"
      :aria-pressed="item.id === activeId"
      @click="pick(item.id)"
    >
      <ReLayoutStrokeIcon v-if="isStrokeIcon(item.icon)" :name="item.icon!" :size="15" />
      <ReIcon v-else :name="item.icon" :size="14" />
      <span v-if="item.badge" class="re-layout-switcher__badge" :class="{ 'is-dot': item.badge === true }">
        {{ item.badge === true ? "" : item.badge }}
      </span>
    </button>
    <slot name="actions" />
  </div>
</template>

<style scoped>
.re-layout-switcher {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  box-sizing: border-box;
  padding: 2px;
  background: var(--ws-segment-track, var(--ws-group-bg, var(--bg-fill)));
  border-radius: 8px;
}

.re-layout-switcher__btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 22px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
  transition: background var(--duration-fast, 0.15s) ease, color var(--duration-fast, 0.15s) ease;
}

.re-layout-switcher__btn:hover {
  color: var(--ws-text, var(--text-primary));
}

.re-layout-switcher__btn.is-active {
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-segment-raised, var(--ws-card, var(--bg-container)));
  box-shadow: inset 0 0 0 1px var(--ws-segment-edge, var(--border-default));
}

.re-layout-switcher__btn:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--brand-500);
}

.re-layout-switcher__badge {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 12px;
  height: 12px;
  padding: 0 3px;
  color: var(--text-inverse, var(--brand-50));
  font-size: 9px;
  line-height: 12px;
  text-align: center;
  background: var(--ws-accent, var(--brand-500));
  border-radius: 6px;
  box-shadow: 0 0 0 1.5px var(--ws-segment-track, var(--ws-group-bg, var(--bg-fill)));
}

.re-layout-switcher__badge.is-dot {
  top: 4px;
  right: 4px;
  min-width: 7px;
  width: 7px;
  height: 7px;
  padding: 0;
  border-radius: 50%;
}
</style>
