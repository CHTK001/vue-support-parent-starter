<script setup lang="ts">
/**
 * ReLayoutTabs —— 工作区页签条（Winc / VS Code 版式）。
 *
 * <p>圆角页签 + 文件图标 + 未保存圆点 + 关闭 ×，右侧「+」新建；右键出页签菜单
 * （关闭 / 关闭其他 / 关闭左右 / 关闭已保存 / 全部关闭、拆分、复制路径、设为只读）。
 * 关闭类命令在本组件内直接结算成 {@code close} / {@code close-many} 事件，
 * 其余命令原样抛出 {@code command} 交宿主处理。</p>
 */
import { computed, h, nextTick, onMounted, onUpdated, ref } from "vue";
import ReIcon from "../ReIcon";
import ReContextMenu from "../ReContextMenu";
import type { ReContextMenuItem } from "../ReContextMenu";
import ReLayoutStrokeIcon from "../ReLayoutStrokeIcon/ReLayoutStrokeIcon.vue";
import ReFileIcon from "../ReFileIcon/ReFileIcon.vue";
import type { ReLayoutTab } from "../ReLayout/types";

defineOptions({ name: "ReLayoutTabs", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 页签集合 */
    tabs?: ReLayoutTab[];
    /** 当前页签 id（v-model） */
    modelValue?: string;
    /** 是否显示「+」新建 */
    addable?: boolean;
    /** 是否允许右键菜单 */
    menu?: boolean;
    /** 业务自定义菜单项（追加在默认项之后） */
    extraMenu?: ReContextMenuItem[];
    /** 是否按文本贴合宽度（Winc tab_label_width：80–max 钳制）；关闭恢复固定 80–180 */
    fitWidth?: boolean;
    /** 页签最大宽度（px）；不传默认 180，与 Winc TAB_WIDTH_MAX 同口径 */
    maxWidth?: number;
    /** 页签最小宽度（px）；不传默认 80，与 Winc TAB_WIDTH_MIN 同口径 */
    minWidth?: number;
  }>(),
  { tabs: () => [], modelValue: "", addable: true, menu: true, extraMenu: () => [], fitWidth: true, maxWidth: 180, minWidth: 80 },
);

const emit = defineEmits<{
  (e: "update:modelValue", id: string): void;
  (e: "close", id: string): void;
  (e: "close-many", ids: string[]): void;
  (e: "add"): void;
  (e: "command", payload: { command: string; tabId: string }): void;
  (e: "menu-command", payload: { command: string; tabId: string }): void;
  (e: "reorder", payload: { from: number; to: number }): void;
}>();

/* ---------- 拖拽排序 ---------- */

const dragIndex = ref(-1);
const dragOverIndex = ref(-1);

function onDragStart(event: DragEvent, index: number): void {
  dragIndex.value = index;
  dragOverIndex.value = index;
  event.dataTransfer?.setData("text/plain", String(index));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
}

function onDragOver(event: DragEvent, index: number): void {
  if (dragIndex.value < 0) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  dragOverIndex.value = index;
}

function onDrop(event: DragEvent, index: number): void {
  event.preventDefault();
  const from = dragIndex.value;
  if (from >= 0 && from !== index) emit("reorder", { from, to: index });
  dragIndex.value = -1;
  dragOverIndex.value = -1;
}

function onDragEnd(): void {
  dragIndex.value = -1;
  dragOverIndex.value = -1;
}

/* ---------- 溢出下拉：页签放不下时在右端列全部页签 ---------- */

const overflowMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);
const overflowOpen = ref(false);

const overflowItems = computed<ReContextMenuItem[]>(() =>
  props.tabs.map((tab) => ({
    label: tab.label,
    // 次行给所在目录（Winc 的溢出列表是「文件名 / 后缀」两行），无路径时留空
    description: tabFolder(tab),
    command: tab.id,
    checked: tab.id === activeId.value,
    shortcut: tab.dirty ? "●" : "",
    // 文件类型图标：ReFileIcon 是带 props 的组件，用函数组件把名字绑进去
    icon: () => h(ReFileIcon, { name: tab.label, size: 15 }),
  })),
);

/** 页签所在目录（取路径里文件名前一段；无路径返回空串） */
function tabFolder(tab: ReLayoutTab): string {
  if (!tab.path) return "";
  const parts = tab.path.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 1) return "";
  return parts[parts.length - 2] ?? "";
}

/** 在溢出列表条目上右键 = 对该页签弹完整页签菜单 */
function onOverflowContextmenu(command: string, event: MouseEvent): void {
  const tab = props.tabs.find((item) => item.id === command);
  if (!tab) return;
  overflowOpen.value = false;
  overflowMenuRef.value?.close();
  nextTick(() => openMenu(event, tab));
}

function openOverflow(event: MouseEvent): void {
  const target = event.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  overflowOpen.value = true;
  nextTick(() => overflowMenuRef.value?.open(rect.right, rect.bottom + 4));
}

function onOverflowPick(command: string): void {
  overflowOpen.value = false;
  select(command);
}

const activeId = computed(() => props.modelValue || props.tabs[0]?.id || "");

function select(id: string): void {
  if (id !== activeId.value) emit("update:modelValue", id);
}

/* ---------- 同名页签的目录后缀（Winc tab_folder 口径） ---------- */

const nameCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const tab of props.tabs) counts.set(tab.label, (counts.get(tab.label) ?? 0) + 1);
  return counts;
});

/** 同名时取 path 的上级目录段（最多两段，如 src/main），无 path 不显示 */
function folderSuffix(tab: ReLayoutTab): string {
  if (!tab.path || (nameCounts.value.get(tab.label) ?? 0) <= 1) return "";
  const parts = tab.path.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 1) return "";
  parts.pop();
  return parts.slice(-2).join("/");
}

/* ---------- 关闭后宽度锁定（Winc TabBar::width_lock） ---------- */

const scrollEl = ref<HTMLElement | null>(null);
const scrollState = ref({ left: 0, max: 0 });

function onTabScroll(): void {
  const el = scrollEl.value;
  if (!el) return;
  scrollState.value = { left: el.scrollLeft, max: Math.max(0, el.scrollWidth - el.clientWidth) };
}
const widthLocks = ref(new Map<string, number>());
const tabWidths = ref(new Map<string, number>());

function measureLockedWidths(): void {
  if (!scrollEl.value) return;
  const el = scrollEl.value;
  const max = Math.max(0, el.scrollWidth - el.clientWidth);
  if (max !== scrollState.value.max || el.scrollLeft !== scrollState.value.left) {
    scrollState.value = { left: el.scrollLeft, max };
  }
  let changed = false;
  const next = new Map(tabWidths.value);
  scrollEl.value.querySelectorAll<HTMLElement>("[data-tab-id]").forEach((el) => {
    const id = el.dataset.tabId;
    if (!id) return;
    const w = el.offsetWidth;
    if (next.get(id) !== w) {
      next.set(id, w);
      changed = true;
    }
  });
  if (changed) tabWidths.value = next;
}

onMounted(measureLockedWidths);
onUpdated(measureLockedWidths);

function closeTab(id: string): void {
  const index = props.tabs.findIndex((tab) => tab.id === id);
  const nextId = props.tabs[index + 1]?.id ?? props.tabs[index - 1]?.id;
  if (nextId) {
    const w = tabWidths.value.get(id);
    if (w) {
      const locks = new Map(widthLocks.value);
      locks.set(nextId, w);
      widthLocks.value = locks;
    }
  }
  emit("close", id);
}

/* ---------- 右键菜单 ---------- */

const menuVisible = ref(false);
const menuX = ref(0);
const menuY = ref(0);
const menuTab = ref<ReLayoutTab | null>(null);

const menuIndex = computed(() => (menuTab.value ? props.tabs.findIndex((tab) => tab.id === menuTab.value!.id) : -1));

const menuItems = computed<ReContextMenuItem[]>(() => {
  const index = menuIndex.value;
  const total = props.tabs.length;
  const hasLeft = index > 0;
  const hasRight = index >= 0 && index < total - 1;
  return [
    { label: "关闭", command: "close", shortcut: "Ctrl+F4" },
    { label: "关闭其他标签页", command: "close-others", disabled: total <= 1 },
    { label: "关闭左侧标签页", command: "close-left", disabled: !hasLeft },
    { label: "关闭右侧标签页", command: "close-right", disabled: !hasRight },
    { label: "关闭已保存的标签页", command: "close-saved" },
    { label: "关闭所有标签页", command: "close-all" },
    { separator: true },
    { label: "向右拆分", command: "split-right" },
    { label: "向下拆分", command: "split-down" },
    { label: "移到右侧新窗格", command: "move-right" },
    { label: "移到下方新窗格", command: "move-down" },
    { separator: true },
    { label: "复制路径", command: "copy-path", shortcut: "Ctrl+Shift+C" },
    { label: "复制相对路径", command: "copy-relative-path" },
    { separator: true },
    { label: "在文件资源管理器中显示", command: "reveal-explorer" },
    { label: "在文件树中显示", command: "reveal-tree" },
    { separator: true },
    { label: "设为只读", command: "toggle-readonly" },
    ...props.extraMenu,
  ];
});

const contextMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);

function openMenu(event: MouseEvent, tab: ReLayoutTab): void {
  if (!props.menu) return;
  event.preventDefault();
  event.stopPropagation();
  menuTab.value = tab;
  menuX.value = event.clientX;
  menuY.value = event.clientY;
  // 直接走 ref open：声明式 visible 同步在 contextmenu 当拍会被外部 contextmenu 关闭抑制吞掉，
  // 程序化打开不依赖下一帧的 v-model 回写时序。
  contextMenuRef.value?.open(event.clientX, event.clientY);
}

function onMenuCommand(command: string): void {
  const tab = menuTab.value;
  if (!tab) return;
  const index = menuIndex.value;
  const ids = props.tabs.map((item) => item.id);
  switch (command) {
    case "close":
      emit("close", tab.id);
      break;
    case "close-others":
      emit("close-many", ids.filter((id) => id !== tab.id));
      break;
    case "close-left":
      emit("close-many", ids.slice(0, Math.max(0, index)));
      break;
    case "close-right":
      emit("close-many", ids.slice(index + 1));
      break;
    case "close-saved":
      emit("close-many", props.tabs.filter((item) => !item.dirty).map((item) => item.id));
      break;
    case "close-all":
      emit("close-many", ids);
      break;
    default:
      emit("command", { command, tabId: tab.id });
  }
  emit("menu-command", { command, tabId: tab.id });
}
</script>

<template>
  <div
    v-bind="$attrs"
    class="re-layout-tabs"
    role="tablist"
    aria-label="工作区页签"
    :style="{ '--re-layout-tab-max-width': `${maxWidth}px`, '--re-layout-tab-min-width': `${minWidth}px` }"
  >
    <div ref="scrollEl" class="re-layout-tabs__scroll" :class="{ 'is-fade-left': scrollState.left > 0, 'is-fade-right': scrollState.left < scrollState.max }" @scroll="onTabScroll">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="re-layout-tabs__tab"
        :class="{ 'is-active': tab.id === activeId, 'is-dirty': tab.dirty, 'is-preview': tab.preview, 'has-subtitle': !!tab.subtitle, 'is-drag-over': dragOverIndex === tabs.indexOf(tab) && dragIndex >= 0 && dragIndex !== tabs.indexOf(tab), 'is-dragging': dragIndex === tabs.indexOf(tab) }"
        :data-tab-id="tab.id"
        :style="fitWidth ? { width: `${widthLocks.get(tab.id) ?? ''}` } : undefined"
        role="tab"
        :aria-selected="tab.id === activeId"
        :title="tab.label"
        draggable="true"
        @dragstart="onDragStart($event, tabs.indexOf(tab))"
        @dragover="onDragOver($event, tabs.indexOf(tab))"
        @drop="onDrop($event, tabs.indexOf(tab))"
        @dragend="onDragEnd"
        @click="select(tab.id)"
        @mousedown.middle.prevent="tab.closable !== false ? closeTab(tab.id) : undefined"
        @contextmenu="openMenu($event, tab)"
      >
        <ReFileIcon :name="tab.label" :size="15" class="re-layout-tabs__icon" />
        <span class="re-layout-tabs__text">
          <span class="re-layout-tabs__label">{{ tab.label }}</span>
          <span v-if="tab.subtitle" class="re-layout-tabs__subtitle" :title="tab.subtitle">{{ tab.subtitle }}</span>
        </span>
        <span v-if="folderSuffix(tab)" class="re-layout-tabs__folder" :title="tab.path">{{ folderSuffix(tab) }}</span>
        <span class="re-layout-tabs__dirty" aria-hidden="true" />
        <span
          v-if="tab.closable !== false"
          class="re-layout-tabs__close"
          role="button"
          tabindex="-1"
          title="关闭"
          aria-label="关闭"
          @click.stop="closeTab(tab.id)"
        >
          <ReLayoutStrokeIcon name="close" :size="11" />
        </span>
      </button>
    </div>

    <button v-if="scrollState.max > 0" type="button" class="re-layout-tabs__overflow" title="全部页签" aria-label="全部页签" @click="openOverflow">
      <ReLayoutStrokeIcon name="chevron-down" :width="10" :height="12" />
    </button>
    <button v-if="addable" type="button" class="re-layout-tabs__add" title="新建页签" aria-label="新建页签" @click="emit('add')">
      <ReLayoutStrokeIcon name="plus" :size="13" />
    </button>
    <div class="re-layout-tabs__spacer" />
    <slot name="actions" />

    <ReContextMenu
      ref="contextMenuRef"
      :visible="menuVisible"
      :x="menuX"
      :y="menuY"
      :items="menuItems"
      @update:visible="(value: boolean) => (menuVisible = value)"
      @select="onMenuCommand"
    />
    <!-- 溢出下拉：页签放不下时列全部页签 -->
    <ReContextMenu
      ref="overflowMenuRef"
      :visible="overflowOpen"
      :x="0"
      :y="0"
      :items="overflowItems"
      @update:visible="(value: boolean) => (overflowOpen = value)"
      @select="onOverflowPick"
      @item-contextmenu="onOverflowContextmenu"
    />
  </div>
</template>

<style scoped>
.re-layout-tabs {
  position: relative;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  gap: 4px;
  height: 40px;
  padding: 0 8px;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 0;
}

.re-layout-tabs__scroll {
  position: relative;
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  gap: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  /* 默认先给容器兜底渐隐，由类控制强度（Winc TAB_FADE=24 线性） */
  --tab-fade-left: 0;
  --tab-fade-right: 0;
  -webkit-mask-image: linear-gradient(to right, transparent 0, currentColor calc(var(--tab-fade-left) * 1px), currentColor calc(100% - var(--tab-fade-right) * 1px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, currentColor calc(var(--tab-fade-left) * 1px), currentColor calc(100% - var(--tab-fade-right) * 1px), transparent 100%);
}

.re-layout-tabs__scroll.is-fade-left {
  --tab-fade-left: 24;
}

.re-layout-tabs__scroll.is-fade-right {
  --tab-fade-right: 24;
}

.re-layout-tabs__scroll::-webkit-scrollbar {
  display: none;
}

.re-layout-tabs__tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 0;
  box-sizing: border-box;
  max-width: var(--re-layout-tab-max-width, 180px);
  min-width: var(--re-layout-tab-min-width, 80px);
  height: 26px;
  padding: 0 22px 0 10px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 13px;
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}

.re-layout-tabs__tab:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__tab.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-tab-fill, var(--bg-container));
}

.re-layout-tabs__icon {
  flex: none;
  margin-right: 7px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.re-layout-tabs__tab.is-active .re-layout-tabs__icon {
  color: var(--ws-text, var(--text-primary));
}

.re-layout-tabs__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout-tabs__tab.is-preview .re-layout-tabs__label {
  font-style: italic;
}

/* 两行页签（文件名 + 模块副标题）：高度加到 40，文字区变列 */
.re-layout-tabs__tab.has-subtitle {
  height: 40px;
  padding-top: 3px;
  padding-bottom: 3px;
  border-radius: 10px;
}

.re-layout-tabs__text {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  min-width: 0;
  line-height: 1.15;
}

.re-layout-tabs__subtitle {
  overflow: hidden;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 10.5px;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 拖拽排序：拖动中的页签半透明，落到目标位置显示插入线 */
.re-layout-tabs__tab.is-dragging {
  opacity: 0.5;
}

.re-layout-tabs__tab.is-drag-over::after {
  content: "";
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: -2px;
  width: 2px;
  background: var(--ws-accent, var(--brand-500));
  border-radius: 1px;
}

/* 溢出下拉按钮 */
.re-layout-tabs__overflow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 24px;
  margin-left: 2px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-tabs__overflow:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__folder {
  flex: none;
  max-width: 72px;
  margin-left: 6px;
  overflow: hidden;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout-tabs__dirty {
  display: none;
  position: absolute;
  right: 11px;
  top: 50%;
  width: 6px;
  height: 6px;
  transform: translateY(-50%);
  background: var(--ws-text, var(--brand-500));
  border-radius: 50%;
}

.re-layout-tabs__tab.is-dirty .re-layout-tabs__dirty {
  display: inline-block;
}

.re-layout-tabs__close {
  position: absolute;
  right: 6px;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  transform: translateY(-50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  border-radius: 50%;
  opacity: 0;
}

.re-layout-tabs__tab:hover .re-layout-tabs__close,
.re-layout-tabs__tab.is-active .re-layout-tabs__close,
.re-layout-tabs__close:focus-visible {
  opacity: 1;
}

.re-layout-tabs__tab.is-dirty:not(:hover) .re-layout-tabs__close {
  opacity: 0 !important;
}

.re-layout-tabs__tab.is-dirty:hover .re-layout-tabs__dirty {
  display: none;
}

.re-layout-tabs__close:hover {
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  align-self: center;
  width: 28px;
  height: 28px;
  margin-left: 2px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-tabs__add:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout-tabs__spacer {
  flex: 1;
  min-width: 0;
}
</style>
