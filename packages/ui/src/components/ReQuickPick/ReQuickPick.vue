<script setup lang="ts">
/**
 * ReQuickPick —— 快速选择浮层（搜索 + 分组候选 + 键盘导航 + 底部操作行）。
 *
 * <p>对应 VS Code / Winc 的 Quick Pick：顶部搜索输入，中间按分组渲染候选条目，
 * 底部一排动作行（如「配置 SSH 主机…」）。↑/↓ 移动、Enter 选中、Esc 关闭、
 * Home/End 跳边缘；鼠标悬停跟随；禁用项可显示但跳过键盘导航。</p>
 *
 * <p>用法：传 {@code anchor}（触发元素或坐标）时，组件 Teleport 到 body、定位在锚点下方
 * （空间不足时翻到上方）；不传 anchor 时居中显示（VS Code Ctrl+P 那种）。</p>
 *
 * <pre>
 *   &lt;ReQuickPick
 *     v-model:visible="show"
 *     :anchor="btnRef"
 *     :groups="groups"
 *     :items="items"
 *     :actions="actions"
 *     placeholder="选择主机…"
 *     @select="onPick"
 *     @action="onAction"
 *   /&gt;
 * </pre>
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import ReIcon from "../ReIcon";
import ReInput from "../ReInput";
import type { ReQuickPickAction, ReQuickPickGroup, ReQuickPickItem } from "./types";

defineOptions({ name: "ReQuickPick", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 浮层显隐（v-model:visible）；不传时由 open/close 方法管理 */
    visible?: boolean;
    /** 浮层锚点：传元素则定位在其下方，传坐标则定点显示；行内面板模式忽略 */
    anchor?: HTMLElement | { x: number; y: number } | null;
    /** 候选条目 */
    items?: ReQuickPickItem[];
    /** 分组定义；条目按 {@code item.group} 归组，未归组的落在最前 */
    groups?: ReQuickPickGroup[];
    /** 底部操作行 */
    actions?: ReQuickPickAction[];
    /**
     * 操作行位置：`footer`（默认，底部灰条）/ `top`（列表区顶部，VS Code 分支面板那种）。
     *
     * <p>放顶部时操作行在搜索框下方、与候选同区滚动，语义是「先给动作，再给候选」；
     * 放底部时是不随列表滚动的常驻脚注。</p>
     */
    actionsPlacement?: "footer" | "top";
    /** 搜索框占位 */
    placeholder?: string;
    /** 是否显示搜索框（默认显示） */
    searchable?: boolean;
    /** 是否按 label/description 过滤（默认开；关掉则搜索词由业务处理） */
    filterable?: boolean;
    /** 无命中提示 */
    emptyText?: string;
    /** 浮层宽度（px） */
    width?: number;
    /** 浮层最大高度（px，候选区内部滚动） */
    maxHeight?: number;
    /** 打开时是否清空上次的搜索词（默认 true） */
    resetOnOpen?: boolean;
  }>(),
  {
    visible: undefined,
    anchor: null,
    items: () => [],
    groups: () => [],
    actions: () => [],
    actionsPlacement: "footer",
    placeholder: "输入关键词…",
    searchable: true,
    filterable: true,
    emptyText: "没有匹配项",
    width: 420,
    maxHeight: 360,
    resetOnOpen: true,
  },
);

const emit = defineEmits<{
  (e: "update:visible", value: boolean): void;
  /** 选中一条候选（条目原样回传，含业务 data） */
  (e: "select", item: ReQuickPickItem): void;
  /** 点击底部操作行 */
  (e: "action", action: ReQuickPickAction): void;
  /** 点击条目行尾的「…」更多（不关闭浮层） */
  (e: "more", item: ReQuickPickItem): void;
  /** 搜索词变化（filterable=false 时业务自己过滤） */
  (e: "search", keyword: string): void;
}>();

/* ---------- 显隐 ---------- */

const innerVisible = ref(false);
const shown = computed(() => props.visible ?? innerVisible.value);

function setVisible(value: boolean): void {
  if (props.visible === undefined) innerVisible.value = value;
  emit("update:visible", value);
}

/** ref 调用：在锚点下方打开 */
function open(anchor?: HTMLElement | { x: number; y: number }): void {
  if (anchor) anchorRef.value = anchor;
  if (props.resetOnOpen) keyword.value = "";
  setVisible(true);
}

function close(): void {
  if (shown.value) setVisible(false);
}

defineExpose({ open, close });

const anchorRef = ref<HTMLElement | { x: number; y: number } | null>(props.anchor);
watch(
  () => props.anchor,
  (next) => {
    anchorRef.value = next;
  },
);

/* ---------- 搜索与过滤 ---------- */

const keyword = ref("");
const normalizedKeyword = computed(() => keyword.value.trim().toLowerCase());

watch(keyword, (kw) => emit("search", kw));

function itemMatches(item: ReQuickPickItem): boolean {
  const kw = normalizedKeyword.value;
  if (!kw || !props.filterable) return true;
  return (
    item.label.toLowerCase().includes(kw) ||
    (item.description ?? "").toLowerCase().includes(kw) ||
    (item.detail ?? "").toLowerCase().includes(kw)
  );
}

/** 过滤后的条目（visible !== false 且命中搜索词） */
const filteredItems = computed(() => props.items.filter((item) => item.visible !== false && itemMatches(item)));

/** 折叠态 UI 状态：分组 id → 是否收起（collapsible 分组有效） */
const collapsedGroups = ref(new Set<string>());

function toggleGroup(id: string): void {
  const next = new Set(collapsedGroups.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsedGroups.value = next;
}

/** 分组渲染视图：未归组条目在最前（无标题），其余按 groups 声明顺序 */
const segments = computed(() => {
  const byGroup = new Map<string, ReQuickPickItem[]>();
  const headless: ReQuickPickItem[] = [];
  for (const item of filteredItems.value) {
    if (item.group) {
      const list = byGroup.get(item.group);
      if (list) list.push(item);
      else byGroup.set(item.group, [item]);
    } else {
      headless.push(item);
    }
  }
  const result: Array<{ key: string; group?: ReQuickPickGroup; items: ReQuickPickItem[] }> = [];
  if (headless.length) result.push({ key: "__headless", items: headless });
  // 显式隐藏的分组连同其条目一起移除，不能被下面的兜底重新渲染出来
  for (const group of props.groups) {
    if (group.visible === false) byGroup.delete(group.id);
  }
  const emitted = new Set<string>();
  for (const group of props.groups) {
    if (group.visible === false) continue;
    const list = byGroup.get(group.id);
    if (!list?.length) continue;
    emitted.add(group.id);
    result.push({ key: group.id, group, items: group.collapsible && collapsedGroups.value.has(group.id) ? [] : list });
  }
  // 未在 groups 里声明的分组也要显示：用分组 id 当标题，避免候选被静默吞掉
  for (const [id, list] of byGroup) {
    if (emitted.has(id)) continue;
    result.push({ key: id, group: { id, label: id }, items: list });
  }
  return result;
});

/* ---------- 键盘导航 ---------- */

/** 可导航条目（禁用项跳过） */
const navigable = computed(() => filteredItems.value.filter((item) => !item.disabled));

const activeIndex = ref(-1);

const activeItem = computed(() => navigable.value[activeIndex.value] ?? null);

watch(filteredItems, () => {
  // 列表收窄后保持焦点在合法范围；优先沿用同 id 条目
  const previousId = activeItem.value?.id;
  const next = previousId ? navigable.value.findIndex((item) => item.id === previousId) : -1;
  activeIndex.value = next >= 0 ? next : navigable.value.length ? 0 : -1;
  scrollActiveIntoView();
});

watch(shown, (open) => {
  if (open) {
    if (props.resetOnOpen) keyword.value = "";
    activeIndex.value = navigable.value.length ? 0 : -1;
    void nextTick(() => {
      const input = rootRef.value?.querySelector<HTMLInputElement>("input");
      if (input) input.focus();
      else rootRef.value?.focus();
      scrollActiveIntoView();
    });
  }
});

const rootRef = ref<HTMLElement | null>(null);

/** 把当前高亮条目滚进可视区；找不到就跳过（列表刚重算时节点可能还未挂载） */
function scrollActiveIntoView(): void {
  rootRef.value
    ?.querySelector<HTMLElement>(".re-quick-pick__item.is-active")
    ?.scrollIntoView({ block: "nearest" });
}

function onKeydown(event: KeyboardEvent): void {
  const key = event.key;
  if (key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(key)) return;
  if (!navigable.value.length) return;
  event.preventDefault();
  if (key === "Enter") {
    const item = activeItem.value;
    if (item) {
      emit("select", item);
      close();
    }
    return;
  }
  if (key === "Home") activeIndex.value = 0;
  else if (key === "End") activeIndex.value = navigable.value.length - 1;
  else {
    const step = key === "ArrowDown" ? 1 : -1;
    const base = activeIndex.value < 0 ? (step > 0 ? -1 : 0) : activeIndex.value;
    activeIndex.value = (base + step + navigable.value.length) % navigable.value.length;
  }
  void nextTick(scrollActiveIntoView);
}

function hoverItem(item: ReQuickPickItem): void {
  if (item.disabled) return;
  const index = navigable.value.indexOf(item);
  if (index >= 0) activeIndex.value = index;
}

function pickItem(item: ReQuickPickItem): void {
  if (item.disabled) return;
  emit("select", item);
  close();
}

function runAction(action: ReQuickPickAction): void {
  if (action.disabled) return;
  emit("action", action);
}

/* ---------- 浮层定位与外部关闭 ---------- */

const left = ref(0);
const top = ref(0);

function place(): void {
  const anchor = anchorRef.value;
  const estimatedHeight = Math.min(props.maxHeight + 128, window.innerHeight - 24);
  if (!anchor) {
    left.value = Math.max(8, Math.round((window.innerWidth - props.width) / 2));
    top.value = Math.max(24, Math.round(window.innerHeight * 0.18));
    return;
  }
  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    // 状态栏等底部触发：浮层右缘与触发按钮右缘对齐，整体贴在按钮上方，不再按视口居中/左缘硬贴
    const alignedLeft = rect.right - props.width;
    left.value = Math.max(8, Math.min(alignedLeft, window.innerWidth - props.width - 8));
    const below = rect.bottom + 6;
    const fitsBelow = below + estimatedHeight <= window.innerHeight - 8;
    top.value = fitsBelow ? below : Math.max(8, rect.top - estimatedHeight - 6);
  } else {
    left.value = Math.max(8, Math.min(anchor.x, window.innerWidth - props.width - 8));
    top.value = Math.max(8, Math.min(anchor.y, window.innerHeight - estimatedHeight - 8));
  }
}

watch(
  () => [shown.value, anchorRef.value] as const,
  ([open]) => {
    if (open) void nextTick(place);
  },
  { immediate: true },
);

function onOutsidePointerDown(event: PointerEvent): void {
  if (!shown.value) return;
  if (!(event.target instanceof Node)) return;
  if (rootRef.value?.contains(event.target)) return;
  const anchorEl = anchorRef.value instanceof HTMLElement ? anchorRef.value : null;
  if (anchorEl?.contains(event.target)) return;
  close();
}

function onWindowResize(): void {
  if (shown.value) place();
}

/** 页面滚动时浮层跟随不到锚点，直接收起（与右键菜单一致） */
function onScroll(event: Event): void {
  if (!(event.target instanceof Element)) return;
  if (rootRef.value?.contains(event.target)) return;
  close();
}

watch(
  shown,
  (open) => {
    if (typeof window === "undefined") return;
    if (open) {
      window.addEventListener("pointerdown", onOutsidePointerDown, true);
      window.addEventListener("resize", onWindowResize);
      window.addEventListener("scroll", onScroll, true);
    } else {
      window.removeEventListener("pointerdown", onOutsidePointerDown, true);
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("scroll", onScroll, true);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (typeof window === "undefined") return;
  window.removeEventListener("pointerdown", onOutsidePointerDown, true);
  window.removeEventListener("resize", onWindowResize);
  window.removeEventListener("scroll", onScroll, true);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="shown"
      ref="rootRef"
      v-bind="$attrs"
      class="re-quick-pick"
      role="dialog"
      aria-label="快速选择"
      tabindex="-1"
      :style="{ left: `${left}px`, top: `${top}px`, width: `${width}px`, '--re-quick-pick-max': `${maxHeight}px` }"
      @keydown="onKeydown"
      @pointerdown.stop
      @click.stop
    >
      <div v-if="searchable" class="re-quick-pick__search">
        <ReInput
          v-model="keyword"
          :placeholder="placeholder"
          prefix-icon="Search"
          clearable
          aria-label="搜索候选"
        />
        <slot name="search-extra" />
      </div>

      <div class="re-quick-pick__list" role="listbox" aria-label="候选列表">
        <div v-if="actionsPlacement === 'top' && actions.length" class="re-quick-pick__top-actions" role="presentation">
          <div
            v-for="action in actions"
            :key="action.id"
            class="re-quick-pick__top-action"
            :class="{ 'is-disabled': action.disabled }"
            role="button"
            tabindex="-1"
            :aria-disabled="action.disabled || undefined"
            @click="runAction(action)"
          >
            <ReIcon v-if="action.icon" :name="action.icon" :size="15" class="re-quick-pick__icon" />
            <span class="re-quick-pick__label">{{ action.label }}</span>
            <span v-if="action.description" class="re-quick-pick__detail">{{ action.description }}</span>
          </div>
          <div class="re-quick-pick__top-sep" role="presentation" />
        </div>
        <template v-if="segments.length">
          <div
            v-for="segment in segments"
            :key="segment.key"
            class="re-quick-pick__segment"
            role="group"
            :aria-label="segment.group?.label"
          >
            <div v-if="segment.group" class="re-quick-pick__group" role="presentation">
              <button
                v-if="segment.group.collapsible"
                type="button"
                class="re-quick-pick__group-toggle"
                :aria-expanded="!collapsedGroups.has(segment.group.id)"
                :aria-controls="`re-quick-pick-group-${segment.group.id}`"
                :title="collapsedGroups.has(segment.group.id) ? '展开分组' : '收起分组'"
                @click="toggleGroup(segment.group.id)"
              >
                <ReIcon
                  :name="collapsedGroups.has(segment.group.id) ? 'ArrowRight' : 'ArrowDown'"
                  :size="11"
                  class="re-quick-pick__group-chevron"
                />
                <span class="re-quick-pick__group-label">{{ segment.group.label }}</span>
                <span v-if="segment.group.count !== undefined" class="re-quick-pick__group-count">{{ segment.group.count }}</span>
              </button>
              <template v-else>
                <span class="re-quick-pick__group-label">{{ segment.group.label }}</span>
                <span v-if="segment.group.count !== undefined" class="re-quick-pick__group-count">{{ segment.group.count }}</span>
              </template>
            </div>
            <div
              v-if="segment.items.length || !segment.group?.collapsible"
              :id="segment.group ? `re-quick-pick-group-${segment.group.id}` : undefined"
              class="re-quick-pick__group-body"
            >
              <div
                v-for="(item, itemIndex) in segment.items"
                :key="`${segment.key}:${item.id ?? itemIndex}`"
                role="option"
                tabindex="-1"
                class="re-quick-pick__item"
                :class="{ 'is-active': item === activeItem, 'is-disabled': item.disabled, 'is-selected': item.active }"
                :aria-selected="item === activeItem"
                :aria-disabled="item.disabled || undefined"
                :title="item.description"
                @mouseenter="hoverItem(item)"
                @click="pickItem(item)"
              >
                <span class="re-quick-pick__check" aria-hidden="true">
                  <ReIcon v-if="item.active" name="Check" :size="13" />
                </span>
                <ReIcon v-if="item.icon" :name="item.icon" :size="15" class="re-quick-pick__icon" />
                <span class="re-quick-pick__label">{{ item.label }}</span>
                <span v-if="item.description" class="re-quick-pick__desc">{{ item.description }}</span>
                <span v-if="item.shortcut" class="re-quick-pick__shortcut">{{ item.shortcut }}</span>
                <span v-if="item.detail" class="re-quick-pick__detail">{{ item.detail }}</span>
                <slot name="item-extra" :item="item" />
                <span
                  v-if="item.moreable"
                  class="re-quick-pick__more"
                  role="button"
                  tabindex="-1"
                  title="更多操作"
                  aria-label="更多操作"
                  @click.stop="emit('more', item)"
                >
                  <ReIcon name="MoreFilled" :size="13" />
                </span>
              </div>
            </div>
          </div>
        </template>
        <p v-else class="re-quick-pick__empty">{{ emptyText }}</p>
      </div>

      <div v-if="actionsPlacement === 'footer' && (actions.length || $slots.footer)" class="re-quick-pick__footer">
        <slot name="footer" />
        <button
          v-for="action in actions"
          :key="action.id"
          type="button"
          class="re-quick-pick__action"
          :disabled="action.disabled"
          :aria-disabled="action.disabled || undefined"
          @click="runAction(action)"
        >
          <ReIcon v-if="action.icon" :name="action.icon" :size="14" />
          <span class="re-quick-pick__action-label">{{ action.label }}</span>
          <span v-if="action.description" class="re-quick-pick__action-desc">{{ action.description }}</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.re-quick-pick {
  position: fixed;
  /* 与 ReContextMenu 同档：高于 Element Plus 常规弹层，避免被后开的对话框盖住 */
  z-index: 2991;
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 16px);
  max-height: calc(var(--re-quick-pick-max, 360px) + 128px);
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg, 10px);
  box-shadow: var(--shadow-lg);
  outline: none;
}

.re-quick-pick__search {
  flex: none;
  padding: 10px 12px 8px;
  border-bottom: 1px solid var(--border-subtle);
}

.re-quick-pick__list {
  flex: 1 1 auto;
  min-height: 0;
  padding: 6px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.re-quick-pick__group {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px 3px;
  color: var(--text-tertiary);
  font-size: 11px;
  font-weight: 600;
}

/* 顶置操作行：搜索下方先给动作，再给候选（VS Code 分支面板） */
.re-quick-pick__top-action {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 13px;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
}

.re-quick-pick__top-action:hover:not(.is-disabled) {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.re-quick-pick__top-action.is-disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.re-quick-pick__top-action .re-quick-pick__label {
  flex: 1;
}

.re-quick-pick__top-action .re-quick-pick__detail {
  color: var(--brand-500);
}

.re-quick-pick__top-sep {
  height: 1px;
  margin: 4px 8px;
  background: var(--border-subtle);
}

/* 可折叠分组：标题行整体可点，chevron 指示展开态 */
.re-quick-pick__group-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  margin: -4px -4px -4px -2px;
  padding: 4px 4px 4px 2px;
  color: var(--text-tertiary);
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.re-quick-pick__group-toggle:hover {
  color: var(--text-secondary);
}

.re-quick-pick__group-toggle:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--brand-500);
}

.re-quick-pick__group-chevron {
  flex: none;
  color: var(--text-tertiary);
}

.re-quick-pick__group-count {
  color: var(--text-tertiary);
  font-weight: 400;
}

.re-quick-pick__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  color: var(--text-primary);
  font-size: 13px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
}

.re-quick-pick__item:hover:not(.is-disabled),
.re-quick-pick__item.is-active {
  background: var(--bg-hover);
}

.re-quick-pick__item.is-active {
  color: var(--text-primary);
}

.re-quick-pick__item.is-disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
}

.re-quick-pick__check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 14px;
  color: var(--brand-500);
}

.re-quick-pick__icon {
  flex: none;
  color: var(--text-secondary);
}

.re-quick-pick__label {
  flex: none;
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-quick-pick__desc {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-quick-pick__shortcut {
  flex: none;
  padding: 0 5px;
  color: var(--text-tertiary);
  font-family: var(--font-family-mono, ui-monospace, monospace);
  font-size: 11px;
  background: var(--bg-fill);
  border-radius: 4px;
}

.re-quick-pick__detail {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11px;
}

/* 行尾「…」更多：悬停才显，点击不冒泡到条目选中 */
.re-quick-pick__more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  margin-right: -4px;
  color: var(--text-tertiary);
  border-radius: 4px;
  opacity: 0;
  cursor: pointer;
  transition: opacity var(--duration-fast, 0.15s) ease;
}

.re-quick-pick__item:hover .re-quick-pick__more,
.re-quick-pick__more:focus-visible {
  opacity: 1;
}

.re-quick-pick__more:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.re-quick-pick__empty {
  margin: 32px 0;
  color: var(--text-tertiary);
  font-size: 13px;
  text-align: center;
}

.re-quick-pick__footer {
  display: flex;
  flex: none;
  gap: 4px;
  padding: 6px;
  background: var(--bg-fill);
  border-top: 1px solid var(--border-subtle);
}

.re-quick-pick__action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 12px;
  background: transparent;
  border: 0;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
}

.re-quick-pick__action:hover:not(:disabled) {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.re-quick-pick__action:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.re-quick-pick__action-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-quick-pick__action-desc {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11px;
}
</style>
