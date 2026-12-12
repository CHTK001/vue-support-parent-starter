<script setup lang="ts">
/**
 * 通用图标标签组：默认叠放，悬停或键盘聚焦时展开。
 * 旧调用方的 tabs、事件、插槽和实例方法继续交给 ReTabs。
 */
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from "vue";
import { ElTooltip } from "element-plus";
import ReTag from "../ReTag/ReTag.vue";
import ReIcon from "../ReIcon/theme/default/ReIcon.vue";
import type { ReTabsContextMenu, ReTabsExpose, ReTabsItem } from "../ReTabs/types";
import type { ReTagsExpandDirection, ReTagsIconItem, ReTagsShape } from "./types";
import { resolveStackDirection, type StackDirection } from "./stack";

defineOptions({ name: "ReTags", inheritAttrs: false });

const props = withDefaults(defineProps<{
  /** stack 为图标叠放；default / idea 兼容工作区页签。传 items 时默认 stack。 */
  layout?: "stack" | "el" | "default" | "idea";
  /** 叠放标签项：每项提供 name / label，icon、active、disabled 可选。 */
  items?: ReTagsIconItem[];
  /** 方块边长，单位 px。 */
  itemSize?: number;
  /** 图标边长，单位 px。 */
  iconSize?: number;
  /** 收起时相邻方块重叠的宽度，单位 px。 */
  overlap?: number;
  /** 展开时相邻方块的间距，单位 px。 */
  gap?: number;
  /** 悬停 / 聚焦展开；关闭时常显分开排列。 */
  expandOnHover?: boolean;
  /** 手动指定展开方向；auto 按当前可用空间判断。 */
  expandDirection?: ReTagsExpandDirection;
  /** 图标容器外形。 */
  shape?: ReTagsShape;
  /** 标签组的读屏名称。 */
  ariaLabel?: string;
  /** 以下属性兼容原工作区页签，显式声明以保留模板类型检查。 */
  /** 兼容入口：与 items 互斥的页签数据，传入后按 ReTabs 契约渲染。 */
  tabs?: ReTabsItem[];
  /** 兼容入口：当前页签名，配合 tabs 使用并随页签切换更新。 */
  modelValue?: string;
  /** 兼容入口：页签是否可关闭，默认开启。 */
  closable?: boolean;
  /** 兼容入口：页签右键菜单配置。 */
  contextMenu?: ReTabsContextMenu;
  /** 兼容入口：只渲染页签栏，不渲染面板区域。 */
  headerOnly?: boolean;
  /** 兼容入口：页签最小宽度，单位 px。 */
  minTabWidth?: number;
  /** 兼容入口：在页签栏显示「全部关闭」。 */
  showCloseAll?: boolean;
  /** 兼容入口：没有页签时的空文案。 */
  emptyText?: string;
  /** 容器 id，便于样式或测试定位。 */
  id?: string;
  /** 兼容入口：页签尺寸档位。 */
  size?: "default" | "small" | "mini";
  /** 兼容入口：页签栏位于内容上方还是下方。 */
  position?: "top" | "bottom";
  /** 兼容入口：页签过多时是否收进弹出菜单。 */
  poppable?: boolean;
  /** 处于 Ctrl 多选中的页签名（透传给 ReTabs 画虚线框） */
  selectedNames?: string[];
}>(), {
  itemSize: 28,
  iconSize: 14,
  overlap: 10,
  gap: 4,
  expandOnHover: true,
  expandDirection: "auto",
  shape: "rounded",
  closable: true,
  selectedNames: () => [],
});

const emit = defineEmits<{
  (e: "update:modelValue", name: string, event?: MouseEvent): void;
  (e: "close", name: string): void;
  (e: "context-command", payload: { key: string; tab: ReTabsItem }): void;
  (e: "close-all"): void;
  (e: "popout", name: string): void;
  (e: "tab-contextmenu", tab: ReTabsItem, event: MouseEvent): void;
}>();

const WorkspaceTabs = defineAsyncComponent(() => import("../ReTabs/ReTabs.vue"));
const workspace = ref<ReTabsExpose | null>(null);
const root = ref<HTMLElement | null>(null);
const hovered = ref(false);
const focused = ref(false);
const touched = ref(false);
const dismissed = ref(false);
const direction = ref<StackDirection>("right");
let directionFrame = 0;
const stacked = computed(() => props.layout === "stack" || (props.layout == null && props.items != null));
const expanded = computed(() => !props.expandOnHover || (!dismissed.value && (hovered.value || focused.value || touched.value)));
const metrics = computed(() => {
  const size = Number.isFinite(props.itemSize) ? Math.max(16, props.itemSize) : 28;
  const gap = Number.isFinite(props.gap) ? Math.max(0, props.gap) : 4;
  const overlap = Number.isFinite(props.overlap) ? Math.min(size - 1, Math.max(0, props.overlap)) : 10;
  const iconSize = Number.isFinite(props.iconSize) ? Math.min(size - 4, Math.max(1, props.iconSize)) : 14;
  const count = props.items?.length ?? 0;
  return { size, gap, overlap, iconSize, count, collapsed: count ? size + (count - 1) * (size - overlap) : 0, extent: count ? count * size + (count - 1) * gap : 0 };
});
const geometry = computed(() => ({
  "--re-tags-item-size": `${metrics.value.size}px`,
  "--re-tags-icon-size": `${metrics.value.iconSize}px`,
  width: `${metrics.value.collapsed}px`,
  height: `${metrics.value.size}px`,
}));
const vertical = computed(() => direction.value === "up" || direction.value === "down");
const surfaceStyle = computed(() => {
  const { size, collapsed, extent } = metrics.value;
  const x = expanded.value && direction.value === "left" ? collapsed - extent : 0;
  const y = expanded.value && direction.value === "up" ? size - extent : 0;
  return {
    width: `${expanded.value && !vertical.value ? extent : collapsed}px`,
    height: `${expanded.value && vertical.value ? extent : size}px`,
    transform: `translate(${x}px, ${y}px)`,
  };
});

function itemStyle(index: number): Record<string, string | number> {
  const { size, overlap, gap, count } = metrics.value;
  const step = expanded.value ? size + gap : size - overlap;
  return {
    transform: `translate(${expanded.value && vertical.value ? 0 : index * step}px, ${expanded.value && vertical.value ? index * step : 0}px)`,
    zIndex: count - index,
  };
}

function updateDirection(): void {
  const element = root.value;
  if (!element) return;
  if (props.expandDirection !== "auto") {
    direction.value = props.expandDirection;
    return;
  }
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const boundary = { left: left + 4, top: top + 4, right: left + (viewport?.width ?? window.innerWidth) - 4, bottom: top + (viewport?.height ?? window.innerHeight) - 4 };
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    if (/(hidden|clip|auto|scroll)/.test(style.overflowX)) {
      boundary.left = Math.max(boundary.left, bounds.left + parent.clientLeft);
      boundary.right = Math.min(boundary.right, bounds.left + parent.clientLeft + parent.clientWidth);
    }
    if (/(hidden|clip|auto|scroll)/.test(style.overflowY)) {
      boundary.top = Math.max(boundary.top, bounds.top + parent.clientTop);
      boundary.bottom = Math.min(boundary.bottom, bounds.top + parent.clientTop + parent.clientHeight);
    }
  }
  direction.value = resolveStackDirection(element.getBoundingClientRect(), boundary, metrics.value.extent, metrics.value.size);
}

function onPointerEnter(event: PointerEvent): void {
  if (event.pointerType === "touch") return;
  updateDirection();
  dismissed.value = false;
  hovered.value = true;
}

function onPointerDown(event: PointerEvent): void {
  if (event.pointerType !== "touch") return;
  updateDirection();
  dismissed.value = false;
  touched.value = true;
}

function onFocusIn(): void {
  updateDirection();
  dismissed.value = false;
  focused.value = true;
}

function onFocusOut(event: FocusEvent): void {
  focused.value = !!(event.relatedTarget instanceof Node && root.value?.contains(event.relatedTarget));
}

function onViewportChange(): void {
  if (!stacked.value || !expanded.value || directionFrame) return;
  directionFrame = requestAnimationFrame(() => {
    directionFrame = 0;
    if (stacked.value && expanded.value) updateDirection();
  });
}

function onOutsidePointerDown(event: PointerEvent): void {
  if (event.target instanceof Node && !root.value?.contains(event.target)) touched.value = false;
}

function dismiss(): void {
  dismissed.value = true;
  touched.value = false;
}

watch([() => props.expandDirection, () => metrics.value.collapsed, () => metrics.value.extent, stacked], () => { void nextTick(updateDirection); });
onMounted(() => { if (stacked.value) updateDirection(); });
watch([stacked, expanded, root], ([isStacked, isExpanded, element], _, onCleanup) => {
  if (!isStacked || !isExpanded || !element || typeof window === "undefined") return;
  window.addEventListener("resize", onViewportChange);
  window.addEventListener("scroll", onViewportChange, true);
  window.visualViewport?.addEventListener("resize", onViewportChange);
  window.visualViewport?.addEventListener("scroll", onViewportChange);
  document.addEventListener("pointerdown", onOutsidePointerDown, true);
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onViewportChange);
  for (let parent = element.parentElement; parent; parent = parent.parentElement) observer?.observe(parent);
  onCleanup(() => {
    window.removeEventListener("resize", onViewportChange);
    window.removeEventListener("scroll", onViewportChange, true);
    window.visualViewport?.removeEventListener("resize", onViewportChange);
    window.visualViewport?.removeEventListener("scroll", onViewportChange);
    document.removeEventListener("pointerdown", onOutsidePointerDown, true);
    observer?.disconnect();
    if (directionFrame) cancelAnimationFrame(directionFrame);
    directionFrame = 0;
  });
}, { flush: "post", immediate: true });

const workspaceProps = computed(() => ({
  tabs: props.tabs, modelValue: props.modelValue, closable: props.closable, contextMenu: props.contextMenu,
  headerOnly: props.headerOnly, minTabWidth: props.minTabWidth, showCloseAll: props.showCloseAll,
  emptyText: props.emptyText, id: props.id, size: props.size, position: props.position, poppable: props.poppable,
  selectedNames: props.selectedNames,
}));

function forwardContextCommand(payload: { key: string; tab: ReTabsItem }): void {
  emit("context-command", payload);
}

defineExpose<ReTabsExpose>({
  getNavElement: () => workspace.value?.getNavElement() ?? null,
  updateScrollState: () => workspace.value?.updateScrollState(),
  scrollByDirection: direction => workspace.value?.scrollByDirection(direction),
  scrollToSelector: selector => workspace.value?.scrollToSelector(selector),
});
</script>

<template>
  <div
    v-if="stacked"
    ref="root"
    v-bind="$attrs"
    class="re-tags re-tags--stack"
    :id="id"
    :class="[`re-tags--shape-${shape}`, { 'is-expanded': expanded }]"
    :style="geometry"
    :data-expand-direction="direction"
    role="group"
    :aria-label="ariaLabel || '图标标签组'"
    @pointerenter="onPointerEnter"
    @pointerdown="onPointerDown"
    @pointerleave="hovered = false"
    @pointercancel="hovered = false; touched = false"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
    @keydown.esc.stop="dismiss"
  >
    <div class="re-tags-stack__surface" :style="surfaceStyle">
      <ElTooltip v-for="(item, index) in items" :key="item.name" :content="item.title || item.label" :trigger="['hover', 'focus', 'click']">
        <ReTag class="re-tags-stack__item" :class="{ 'is-active': item.active && !item.disabled, 'is-disabled': item.disabled }" :style="itemStyle(index)" effect="plain" :disable-transitions="true" tabindex="0" :data-name="item.name" :aria-label="item.title || `${item.label}${item.disabled ? '，不可用' : item.active ? '，已激活' : ''}`" :aria-disabled="item.disabled || undefined">
          <span class="re-tags-stack__content" aria-hidden="true">
            <slot name="icon" :item="item" :index="index">
              <ReIcon v-if="item.icon" :name="item.icon" />
              <span v-else>{{ item.label.slice(0, 1) }}</span>
            </slot>
          </span>
          <ReIcon v-if="item.active && !item.disabled" name="CircleCheckFilled" class="re-tags-stack__active" aria-hidden="true" />
        </ReTag>
      </ElTooltip>
    </div>
  </div>
  <WorkspaceTabs
    v-else
    ref="workspace"
    v-bind="{ ...$attrs, ...workspaceProps }"
    :layout="layout === 'idea' ? 'idea' : 'el'"
    :aria-label="ariaLabel || '工作区页签'"
    @update:model-value="(name: string, event?: MouseEvent) => emit('update:modelValue', name, event)"
    @close="(name: string) => emit('close', name)"
    @context-command="forwardContextCommand"
    @close-all="emit('close-all')"
    @popout="(name: string) => emit('popout', name)"
    @tab-contextmenu="(tab: ReTabsItem, event: MouseEvent) => emit('tab-contextmenu', tab, event)"
  >
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </WorkspaceTabs>
</template>

<style scoped>
.re-tags--stack {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  vertical-align: middle;
  isolation: isolate;
}

.re-tags--stack.is-expanded { z-index: 2; }
.re-tags-stack__surface { position: absolute; inset: 0 auto auto 0; transition: transform 180ms var(--ease-out); }

.re-tags--stack .re-tags-stack__item {
  position: absolute;
  inset: 0 auto auto 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: var(--re-tags-item-size);
  height: var(--re-tags-item-size);
  padding: 0;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-tertiary);
  cursor: default;
  transition: transform 180ms var(--ease-out);
}

.re-tags--shape-circle .re-tags-stack__item { border-radius: 50%; }
.re-tags--shape-rounded .re-tags-stack__item { border-radius: var(--radius-md); }
/* ReTable 对表内 .el-tag 统一设了胶囊圆角（--rt-radius-full），
   这里用双类加权把叠放图标组恢复成自身形状：圆角方形 / 圆形。 */
.re-tags.re-tags--shape-circle .re-tags-stack__item { border-radius: 50%; }
.re-tags.re-tags--shape-rounded .re-tags-stack__item { border-radius: var(--radius-md); }
.re-tags--stack .re-tags-stack__item.is-active { border-color: var(--status-success); background: color-mix(in srgb, var(--status-success) 12%, var(--bg-container)); color: var(--status-success); }
.re-tags-stack__item.is-active .re-tags-stack__content { opacity: 1; }
.re-tags-stack__item.is-disabled .re-tags-stack__content { opacity: 0.35; filter: grayscale(1); }
.re-tags-stack__active { position: absolute; right: -3px; bottom: -3px; width: 11px; height: 11px; color: var(--status-success); border: 2px solid var(--bg-container); border-radius: 50%; background: var(--bg-container); }

.re-tags-stack__item:focus-visible {
  z-index: 10 !important;
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
  box-shadow: var(--focus-ring);
}

.re-tags-stack__content {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--re-tags-icon-size);
  height: var(--re-tags-icon-size);
  font-size: var(--re-tags-icon-size);
  line-height: 1;
  opacity: 0.65;
}

.re-tags-stack__content :deep(svg) {
  width: var(--re-tags-icon-size);
  height: var(--re-tags-icon-size);
}

.re-tags-stack__item:not(.is-disabled):focus-visible .re-tags-stack__content {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .re-tags-stack__surface, .re-tags--stack .re-tags-stack__item { transition: none; }
}
</style>
