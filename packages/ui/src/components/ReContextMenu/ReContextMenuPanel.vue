<script setup lang="ts">
/** 递归菜单面板；每层独立定位并管理键盘焦点，业务页面不再维护浮层。 */
import { computed, nextTick, onMounted, ref, useId, watch } from "vue";
import ReIcon from "../ReIcon";
import type { ReContextMenuItem } from "./types";

const props = withDefaults(defineProps<{
  items: ReContextMenuItem[];
  title?: string;
  subtitle?: string;
  x: number;
  y: number;
  minWidth: number;
  maxWidth: number;
  depth?: number;
  anchorLeft?: number;
}>(), { depth: 0 });
const emit = defineEmits<{ select: [command: string]; dismiss: []; back: [] }>();
const panelId = useId();
interface PanelHandle { id: string; focus: (edge?: "first" | "last") => void; contains: (node: Node | null) => boolean }
const root = ref<HTMLElement | null>(null);
const childPanel = ref<PanelHandle | null>(null);
const openIndex = ref(-1);
const activeIndex = ref(-1);
const left = ref(props.x);
const top = ref(props.y);
const childAnchor = ref({ x: 0, y: 0, left: 0 });
const items = computed(() => {
  const result: ReContextMenuItem[] = [];
  for (const item of props.items) {
    if (item.visible === false) continue;
    if (item.separator && (!result.length || result[result.length - 1].separator)) continue;
    result.push(item);
  }
  if (result[result.length - 1]?.separator) result.pop();
  return result;
});
const navigable = computed(() => items.value.map((item, index) => ({ item, index })).filter(({ item }) => !item.separator && !item.group && !item.note && !item.disabled));
const expandedItem = computed(() => items.value[openIndex.value]);

function button(index: number): HTMLButtonElement | undefined {
  return Array.from(root.value?.querySelectorAll<HTMLButtonElement>(":scope > .re-ctx-item") ?? []).find(el => Number(el.dataset.index) === index);
}
function focusIndex(index: number): void {
  activeIndex.value = index;
  const target = button(index);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function focus(edge?: "first" | "last"): void {
  if (!edge) { root.value?.focus({ preventScroll: true }); return; }
  const entry = edge === "first" ? navigable.value[0] : navigable.value[navigable.value.length - 1];
  if (entry) focusIndex(entry.index);
  else root.value?.focus({ preventScroll: true });
}
function contains(node: Node | null): boolean {
  return !!node && (!!root.value?.contains(node) || !!childPanel.value?.contains(node));
}
function place(): void {
  const el = root.value;
  if (!el) return;
  const x = props.anchorLeft !== undefined && props.x + el.offsetWidth > window.innerWidth - 8
    ? props.anchorLeft - el.offsetWidth + 2 : props.x;
  left.value = Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8));
  top.value = Math.max(8, Math.min(props.y, window.innerHeight - el.offsetHeight - 8));
}
function expand(index: number, moveFocus = false): void {
  const item = items.value[index];
  if (!item || item.disabled || !item.children?.length) return;
  const rect = button(index)?.getBoundingClientRect();
  if (!rect) return;
  childAnchor.value = { x: rect.right - 2, y: rect.top - 4, left: rect.left };
  openIndex.value = index;
  if (moveFocus) void nextTick(() => childPanel.value?.focus("first"));
}
function hover(index: number): void {
  if (openIndex.value !== index && childPanel.value?.contains(document.activeElement)) focusIndex(index);
  if (openIndex.value !== index) openIndex.value = -1;
  if (items.value[index].children?.length) expand(index);
}
function activate(index: number): void {
  const item = items.value[index];
  if (!item || item.disabled) return;
  if (item.children?.length) expand(index, true);
  else if (item.command) emit("select", item.command);
}
function back(): void {
  const parentIndex = openIndex.value;
  openIndex.value = -1;
  focusIndex(parentIndex);
}
function onKeydown(event: KeyboardEvent): void {
  // 菜单内的 Delete / F2 等按键不能冒泡到业务列表的快捷键处理器。
  event.stopPropagation();
  const key = event.key;
  if (!["Escape", "Tab", "ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "Enter", " "].includes(key)) return;
  if (key === "Tab") { emit("dismiss"); return; }
  event.preventDefault();
  if (key === "Escape") { emit("dismiss"); return; }
  if (key === "ArrowLeft") { if (props.depth) emit("back"); return; }
  if (key === "ArrowRight") { if (activeIndex.value >= 0) expand(activeIndex.value, true); return; }
  if (key === "Enter" || key === " ") { if (activeIndex.value >= 0) activate(activeIndex.value); return; }
  const entries = navigable.value;
  if (!entries.length) return;
  const current = entries.findIndex(entry => entry.index === activeIndex.value);
  const next = key === "Home" ? 0 : key === "End" ? entries.length - 1
    : current < 0 ? (key === "ArrowUp" ? entries.length - 1 : 0)
    : (current + (key === "ArrowUp" ? -1 : 1) + entries.length) % entries.length;
  if (openIndex.value !== entries[next].index) openIndex.value = -1;
  focusIndex(entries[next].index);
}
watch(items, (current, previous) => {
  const hadFocus = contains(document.activeElement);
  const hadChildFocus = childPanel.value?.contains(document.activeElement);
  const activeItem = previous[activeIndex.value];
  const openedItem = previous[openIndex.value];
  const entry = navigable.value.find(({ item }) => item === activeItem || (item.command && item.command === activeItem?.command)) ?? navigable.value[0];
  const openedEntry = navigable.value.find(({ item }) => item.children?.length && (item === openedItem || (item.command && item.command === openedItem?.command)));
  activeIndex.value = entry?.index ?? -1;
  openIndex.value = openedEntry?.index ?? -1;
  void nextTick(() => {
    place();
    if (openedEntry) expand(openedEntry.index);
    // 子菜单仍然存在时由该层接续焦点，父层不能把键盘用户拉回分组按钮。
    if (hadChildFocus && openedEntry && childPanel.value) return;
    // 异步探测或权限变化会移除原按钮；焦点仍属于本菜单时才接续到有效项。
    if (hadFocus && (document.activeElement === document.body || contains(document.activeElement))) {
      if (entry && current[entry.index]) focusIndex(entry.index);
      else focus();
    }
  });
}, { deep: true });
watch(() => [props.x, props.y, props.title, props.subtitle, props.minWidth, props.maxWidth] as const, () => {
  void nextTick(() => {
    place();
    if (openIndex.value >= 0) expand(openIndex.value);
  });
});
onMounted(place);
defineExpose({ id: panelId, focus, contains });
</script>

<template>
  <div :id="panelId" ref="root" class="re-ctx-menu" role="menu" tabindex="-1" :aria-label="title || '操作菜单'"
    :style="{ left: `${left}px`, top: `${top}px`, minWidth: `min(${minWidth}px, calc(100vw - 16px))`, maxWidth: `min(${maxWidth}px, calc(100vw - 16px))`, zIndex: 2991 + depth }"
    @keydown="onKeydown" @scroll="openIndex = -1" @pointerdown.stop @mousedown.stop @click.stop @contextmenu.prevent.stop>
    <div v-if="title || subtitle" class="re-ctx-head"><b v-if="title" :title="title">{{ title }}</b><span v-if="subtitle" :title="subtitle">{{ subtitle }}</span></div>
    <template v-for="(item, index) in items" :key="item.command ?? index">
      <div v-if="item.separator" class="re-ctx-sep" role="separator" />
      <div v-else-if="item.group" class="re-ctx-group">{{ item.group }}</div>
      <div v-else-if="item.note" class="re-ctx-note">{{ item.note }}</div>
      <button v-else type="button" class="re-ctx-item" :data-index="index" :data-command="item.command" :data-action="item.command"
        :title="item.title" :class="{ 'is-danger': item.danger, 'is-warning': item.warning, 'is-disabled': item.disabled, 'is-muted': item.muted, 'is-open': openIndex === index, 'is-radio': !!item.radio }"
        :role="item.radio && item.checked !== undefined ? 'menuitemradio' : item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'" :aria-checked="item.checked"
        :disabled="item.disabled" :aria-disabled="item.disabled || undefined" :aria-haspopup="item.children?.length ? 'menu' : undefined"
        :aria-expanded="item.children?.length ? openIndex === index : undefined" :aria-controls="openIndex === index ? childPanel?.id : undefined" :tabindex="activeIndex === index ? 0 : -1"
        @focus="activeIndex = index" @mouseenter="hover(index)" @click="activate(index)">
        <span v-if="item.checked !== undefined" class="re-ctx-check" :class="{ 're-ctx-check--radio': !!item.radio }" aria-hidden="true"><template v-if="item.checked">{{ item.radio ? "●" : "✓" }}</template></span>
        <span v-else-if="item.number !== undefined" class="re-ctx-num" aria-hidden="true">{{ item.number }}</span>
        <ReIcon v-if="typeof item.icon === 'string'" :name="item.icon" aria-hidden="true" />
        <component :is="item.icon" v-else-if="item.icon" aria-hidden="true" />
        <span class="re-ctx-label">{{ item.label }}</span>
        <kbd v-if="item.shortcut" class="re-ctx-shortcut">{{ item.shortcut }}</kbd>
        <span v-if="item.hint" class="re-ctx-hint">{{ item.hint }}</span>
        <ReIcon v-if="item.children?.length" name="ArrowRight" class="re-ctx-arrow" aria-hidden="true" />
      </button>
    </template>
    <Teleport to="body">
      <ReContextMenuPanel v-if="expandedItem?.children?.length" :key="expandedItem.command ?? openIndex" ref="childPanel" :items="expandedItem.children" :title="expandedItem.label"
        :x="childAnchor.x" :y="childAnchor.y" :anchor-left="childAnchor.left" :depth="depth + 1" :min-width="minWidth" :max-width="maxWidth"
        @select="emit('select', $event)" @dismiss="emit('dismiss')" @back="back" />
    </Teleport>
  </div>
</template>

<style>
.re-ctx-menu { box-sizing: border-box; position: fixed; width: max-content; max-height: calc(100vh - 16px); overflow-y: auto; overscroll-behavior: contain; padding: 6px; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); box-shadow: var(--shadow-lg); color: var(--text-primary); user-select: none; outline: none; }
.re-ctx-item { box-sizing: border-box; display: flex; align-items: center; gap: 9px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; font-family: inherit; font-size: 13px; text-align: left; white-space: nowrap; cursor: pointer; transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out); }
.re-ctx-item > svg, .re-ctx-item > .re-icon, .re-ctx-item > .el-icon { flex: none; width: 15px; height: 15px; font-size: 15px; }
.re-ctx-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.re-ctx-item:hover:not(.is-disabled), .re-ctx-item:focus-visible, .re-ctx-item.is-open { background: var(--bg-elevated); color: var(--brand-700); }
.re-ctx-item:focus-visible { outline: none; box-shadow: inset 0 0 0 1px var(--brand-500); }
.re-ctx-item.is-danger { color: var(--el-color-danger); }
.re-ctx-item.is-danger:hover:not(.is-disabled) { background: var(--el-color-danger-light-9); color: var(--el-color-danger); }
.re-ctx-item.is-warning { color: var(--el-color-warning); }
.re-ctx-item.is-warning:hover:not(.is-disabled) { background: var(--el-color-warning-light-9); color: var(--el-color-warning); }
.re-ctx-item.is-disabled { color: var(--el-text-color-disabled); cursor: not-allowed; }
.re-ctx-item.is-muted { color: var(--el-text-color-disabled); }
.re-ctx-shortcut, .re-ctx-hint { flex: none; padding-left: 12px; border: 0; background: transparent; color: var(--el-text-color-placeholder); font: inherit; font-size: 11px; }
.re-ctx-hint { max-width: 55%; overflow: hidden; text-overflow: ellipsis; }
.re-ctx-arrow { margin-left: auto; color: var(--el-text-color-placeholder); }
.re-ctx-check { flex: none; width: 12px; color: var(--el-color-primary); }
/* 单选组（radio）：勾选列画圆点，与 checkbox 的对勾区分 */
.re-ctx-check--radio { width: 12px; font-size: 9px; line-height: 1; text-align: center; }
/* 快速访问编号：左侧 12px 宽数字徽标，与勾选列同位（两者互斥渲染） */
.re-ctx-num { flex: none; width: 12px; color: var(--el-text-color-placeholder); font-size: 11px; line-height: 1; text-align: center; font-variant-numeric: tabular-nums; }
.re-ctx-sep { height: 1px; margin: 6px 8px; background: var(--border-subtle); }
.re-ctx-head { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px 9px; margin-bottom: 3px; border-bottom: 1px solid var(--border-subtle); }
.re-ctx-head b, .re-ctx-head span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.re-ctx-head b { color: var(--el-text-color-primary); font-size: 13px; }
.re-ctx-head span, .re-ctx-group, .re-ctx-note { color: var(--el-text-color-placeholder); }
.re-ctx-group { padding: 5px 9px 3px; font-size: 11px; font-weight: 600; }
.re-ctx-note { padding: 5px 9px; font-size: 12px; line-height: 1.5; white-space: normal; }
@media (prefers-reduced-motion: reduce) {
  .re-ctx-item { transition: none; }
}
</style>
