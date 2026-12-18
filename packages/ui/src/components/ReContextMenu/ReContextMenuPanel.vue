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
  panelClass?: string;
  /** 视觉变体：icon=左侧图标列（默认）；text=纯文字行（参考 IntelliJ 右键菜单） */
  variant?: "icon" | "text";
}>(), { depth: 0, panelClass: "", variant: "icon" });
const emit = defineEmits<{ select: [command: string]; "item-contextmenu": [command: string, event: MouseEvent]; dismiss: []; back: [] }>();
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

/**
 * 渲染行：把连续且 cardGroup 相同的条目打包成一个 2 列卡片网格行，其余保持普通菜单行。
 *
 * <p>打包只在模板层发生 —— data-index 仍是扁平 items 的下标，键盘导航（navigable /
 * focusIndex / button）完全沿用扁平列表，网格卡片只是换了个视觉容器。分隔线、分组标题、
 * 说明行会打断网格分组，出现顺序不受影响。</p>
 */
interface RenderRow {
  kind: "plain" | "grid";
  /** 普通行：扁平下标 + 条目 */
  index?: number;
  item?: ReContextMenuItem;
  /** 网格行：卡片分组名 + 成员（扁平下标 + 条目） */
  group?: string;
  members?: Array<{ index: number; item: ReContextMenuItem }>;
}

const rows = computed<RenderRow[]>(() => {
  const result: RenderRow[] = [];
  const flat = items.value;
  for (let i = 0; i < flat.length; i++) {
    const item = flat[i];
    if (item.cardGroup && !item.separator) {
      const group = item.cardGroup;
      const members: Array<{ index: number; item: ReContextMenuItem }> = [];
      // 吞掉后续连续同组的按钮项（分隔线/标题/说明会打断分组）
      while (i < flat.length && flat[i].cardGroup === group && !flat[i].separator && !flat[i].group && !flat[i].note) {
        members.push({ index: i, item: flat[i] });
        i++;
      }
      i--;
      result.push({ kind: "grid", group, members });
      continue;
    }
    result.push({ kind: "plain", index: i, item });
  }
  return result;
});
const navigable = computed(() => items.value.map((item, index) => ({ item, index })).filter(({ item }) => !item.separator && !item.group && !item.note && !item.disabled));
const expandedItem = computed(() => items.value[openIndex.value]);

function button(index: number): HTMLButtonElement | undefined {
  return Array.from(root.value?.querySelectorAll<HTMLButtonElement>(":scope > .re-ctx-item, :scope > .re-ctx-cards > .re-ctx-card") ?? []).find(el => Number(el.dataset.index) === index);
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
  <div :id="panelId" ref="root" class="re-ctx-menu" :class="[panelClass, `re-ctx-menu--${variant}`]" role="menu" tabindex="-1" :aria-label="title || '操作菜单'"
    :style="{ left: `${left}px`, top: `${top}px`, minWidth: `min(${minWidth}px, calc(100vw - 16px))`, maxWidth: `min(${maxWidth}px, calc(100vw - 16px))`, zIndex: 2991 + depth }"
    @keydown="onKeydown" @scroll="openIndex = -1" @pointerdown.stop @mousedown.stop @click.stop @contextmenu.prevent.stop>
    <div v-if="title || subtitle" class="re-ctx-head"><b v-if="title" :title="title">{{ title }}</b><span v-if="subtitle" :title="subtitle">{{ subtitle }}</span></div>
    <template v-for="(row, rowIndex) in rows" :key="row.kind === 'grid' ? `grid-${row.group}-${rowIndex}` : row.item!.command ?? rowIndex">
      <div v-if="row.kind === 'plain' && row.item!.separator" class="re-ctx-sep" role="separator" />
      <div v-else-if="row.kind === 'plain' && row.item!.group" class="re-ctx-group">{{ row.item!.group }}</div>
      <div v-else-if="row.kind === 'plain' && row.item!.note" class="re-ctx-note">{{ row.item!.note }}</div>
      <button v-else-if="row.kind === 'plain'" type="button" class="re-ctx-item" :data-index="row.index" :data-command="row.item!.command" :data-action="row.item!.command"
        :title="row.item!.title" :class="{ 'is-danger': row.item!.danger, 'is-warning': row.item!.warning, 'is-disabled': row.item!.disabled, 'is-muted': row.item!.muted, 'is-open': openIndex === row.index, 'is-radio': !!row.item!.radio, 'has-desc': !!row.item!.description }"
        :role="row.item!.radio && row.item!.checked !== undefined ? 'menuitemradio' : row.item!.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'" :aria-checked="row.item!.checked"
        :disabled="row.item!.disabled" :aria-disabled="row.item!.disabled || undefined" :aria-haspopup="row.item!.children?.length ? 'menu' : undefined"
        :aria-expanded="row.item!.children?.length ? openIndex === row.index : undefined" :aria-controls="openIndex === row.index ? childPanel?.id : undefined" :tabindex="activeIndex === row.index ? 0 : -1"
        @focus="activeIndex = row.index!" @mouseenter="hover(row.index!)" @click="activate(row.index!)"
        @contextmenu.prevent.stop="row.item!.disabled ? undefined : emit('item-contextmenu', row.item!.command ?? '', $event)">
        <span v-if="row.item!.checked !== undefined" class="re-ctx-check" :class="{ 're-ctx-check--radio': !!row.item!.radio }" aria-hidden="true"><template v-if="row.item!.checked">{{ row.item!.radio ? "●" : "✓" }}</template></span>
        <span v-else-if="row.item!.number !== undefined" class="re-ctx-num" aria-hidden="true">{{ row.item!.number }}</span>
        <ReIcon v-if="typeof row.item!.icon === 'string' && variant !== 'text'" :name="row.item!.icon" aria-hidden="true" />
        <component :is="row.item!.icon" v-else-if="row.item!.icon && variant !== 'text'" aria-hidden="true" />
        <span class="re-ctx-label">
          <span class="re-ctx-label__main">{{ row.item!.label }}</span>
          <span v-if="row.item!.description" class="re-ctx-label__desc">{{ row.item!.description }}</span>
        </span>
        <kbd v-if="row.item!.shortcut" class="re-ctx-shortcut">{{ row.item!.shortcut }}</kbd>
        <span v-if="row.item!.hint" class="re-ctx-hint">{{ row.item!.hint }}</span>
        <ReIcon v-if="row.item!.children?.length" name="ArrowRight" class="re-ctx-arrow" aria-hidden="true" />
      </button>
      <div v-else-if="row.members!.length" class="re-ctx-cards" role="group" :aria-label="row.group">
        <button
          v-for="m in row.members!" :key="m.item.command ?? m.index"
          type="button" class="re-ctx-card" :data-index="m.index" :data-command="m.item.command" :data-action="m.item.command"
          :title="m.item.title ?? m.item.label" :class="{ 'is-danger': m.item.danger, 'is-warning': m.item.warning, 'is-disabled': m.item.disabled, 'is-muted': m.item.muted }"
          :disabled="m.item.disabled" :aria-disabled="m.item.disabled || undefined" :tabindex="activeIndex === m.index ? 0 : -1"
          @focus="activeIndex = m.index" @mouseenter="hover(m.index)" @click="activate(m.index)">
          <ReIcon v-if="typeof m.item.icon === 'string'" :name="m.item.icon" aria-hidden="true" />
          <component :is="m.item.icon" v-else-if="m.item.icon" aria-hidden="true" />
          <span class="re-ctx-card__label">{{ m.item.label }}</span>
        </button>
      </div>
    </template>
    <Teleport to="body">
      <ReContextMenuPanel v-if="expandedItem?.children?.length" :key="expandedItem.command ?? openIndex" ref="childPanel" :items="expandedItem.children" :title="expandedItem.label" :panel-class="panelClass"
        :x="childAnchor.x" :y="childAnchor.y" :anchor-left="childAnchor.left" :depth="depth + 1" :min-width="minWidth" :max-width="maxWidth"
        @select="emit('select', $event)" @item-contextmenu="(c: string, e: MouseEvent) => emit('item-contextmenu', c, e)" @dismiss="emit('dismiss')" @back="back" />
    </Teleport>
  </div>
</template>

<style>
.re-ctx-menu { box-sizing: border-box; position: fixed; width: max-content; max-height: calc(100vh - 16px); overflow-y: auto; overscroll-behavior: contain; padding: 6px; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); box-shadow: var(--shadow-lg); color: var(--text-primary); user-select: none; outline: none; }
.re-ctx-item { box-sizing: border-box; display: flex; align-items: center; gap: 9px; width: 100%; height: 32px; padding: 0 10px; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; font-family: inherit; font-size: 13px; text-align: left; white-space: nowrap; cursor: pointer; transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out); }
.re-ctx-item > svg, .re-ctx-item > .re-icon, .re-ctx-item > .el-icon { flex: none; width: 15px; height: 15px; font-size: 15px; }
.re-ctx-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; display: flex; flex-direction: column; gap: 1px; line-height: 1.25; }
.re-ctx-label__main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-ctx-label__desc { font-size: 11px; color: var(--el-text-color-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-ctx-item.has-desc { height: auto; min-height: 32px; padding-top: 5px; padding-bottom: 5px; }
.re-ctx-item.has-desc > svg, .re-ctx-item.has-desc > .re-icon, .re-ctx-item.has-desc > .el-icon { align-self: flex-start; margin-top: 3px; }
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

/* 纯文字变体（参考 IntelliJ / Winc 右键菜单）：无图标列、行更矮、分隔线更紧 */
.re-ctx-menu--text { padding: 4px; }
.re-ctx-menu--text .re-ctx-item { height: 30px; gap: 0; padding: 0 10px; }
.re-ctx-menu--text .re-ctx-sep { margin: 4px 6px; }
.re-ctx-menu--text .re-ctx-shortcut { margin-left: 18px; }
.re-ctx-head { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px 9px; margin-bottom: 3px; border-bottom: 1px solid var(--border-subtle); }
.re-ctx-head b, .re-ctx-head span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.re-ctx-head b { color: var(--el-text-color-primary); font-size: 13px; }
.re-ctx-head span, .re-ctx-group, .re-ctx-note { color: var(--el-text-color-placeholder); }
.re-ctx-group { padding: 5px 9px 3px; font-size: 11px; font-weight: 600; }
.re-ctx-note { padding: 5px 9px; font-size: 12px; line-height: 1.5; white-space: normal; }
/* 卡片网格（cardGroup）：2 列，图标在上、文字在下，用于动作少而重的进程右键头部 */
.re-ctx-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; padding: 2px 2px 6px; }
.re-ctx-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-width: 0; min-height: 54px; padding: 8px 4px; border: 1px solid var(--border-default); border-radius: var(--radius-md); background: var(--bg-elevated); color: var(--text-primary); font-family: inherit; font-size: 11.5px; line-height: 1.3; text-align: center; cursor: pointer; transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out); }
.re-ctx-card > svg, .re-ctx-card > .re-icon, .re-ctx-card > .el-icon { flex: none; width: 17px; height: 17px; font-size: 17px; }
.re-ctx-card__label { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-ctx-card:hover:not(.is-disabled), .re-ctx-card:focus-visible { background: var(--bg-hover); color: var(--brand-700); border-color: var(--brand-500); }
.re-ctx-card:focus-visible { outline: none; box-shadow: inset 0 0 0 1px var(--brand-500); }
.re-ctx-card.is-danger { color: var(--el-color-danger); }
.re-ctx-card.is-danger:hover:not(.is-disabled) { background: var(--el-color-danger-light-9); color: var(--el-color-danger); border-color: var(--el-color-danger); }
.re-ctx-card.is-warning { color: var(--el-color-warning); }
.re-ctx-card.is-warning:hover:not(.is-disabled) { background: var(--el-color-warning-light-9); color: var(--el-color-warning); border-color: var(--el-color-warning); }
.re-ctx-card.is-disabled { color: var(--el-text-color-disabled); cursor: not-allowed; background: var(--bg-fill); border-color: var(--border-subtle); }
.re-ctx-card.is-muted { color: var(--el-text-color-disabled); }
@media (prefers-reduced-motion: reduce) {
  .re-ctx-item, .re-ctx-card { transition: none; }
}
</style>
