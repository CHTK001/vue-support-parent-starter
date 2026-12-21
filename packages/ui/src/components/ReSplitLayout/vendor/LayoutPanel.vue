<script setup lang="ts">
/**
 * 面板（内联自 reactive-layout，MIT；2026-12-19 按 IDE 工作台截图重绘）。
 *
 * <p>页签栏 + 内容区。内容由上层注入的 `layoutPanelContent` 组件渲染，
 * 再把 `activeTab` 透传出去（本项目用它桥接页面的 `#panel` 作用域插槽）。</p>
 *
 * <p>视觉对齐 Winc / VS Code 工作区：页签是 26px 圆角胶囊（激活浅蓝底 `--ws-tab-fill`），
 * 左侧可配文件图标 / 状态圆点 / 关闭 ×，右侧可放 `+` 新建与面板动作；
 * 内容区右侧可挂缩略图（minimap）列。样式全部取 `--ws-*` 令牌，明暗主题自动跟随。</p>
 *
 * <p>同时支持把页签拖到别的面板（合并 / 拆分），因此页签栏与内容区都要接
 * dragover / drop：内容区按落点位置决定上下左右拆分成新面板。</p>
 *
 * <p>另外支持把<b>整个面板</b>拖动重排序：页签栏左侧有拖拽手柄，拖到另一块区域
 * 就按左/右/上/下换顺序（不是拆分新面板），即 `A | B | C` 把 B 拖到 A 左侧
 * → `B | A | C`。</p>
 */
import { ref, computed, inject, unref, type Component, type ComputedRef } from 'vue';
import type { PanelNode, PanelTab } from './useLayout';
import ReIcon from '../../ReIcon';
import ReFileIcon from '../../ReFileIcon/ReFileIcon.vue';

const props = defineProps<{
  panel: PanelNode;
}>();

const moveTab = inject<(tabId: string, from: string, to: string, idx?: number) => void>('moveTab')!;
const closeTab = inject<(tabId: string) => void>('closeTab')!;
const splitPanel = inject<
  (panelId: string, dir: 'horizontal' | 'vertical', tabId: string, pos: 'before' | 'after') => void
>('splitPanel')!;
const movePanel = inject<
  (sourceId: string, targetId: string, position: 'before' | 'after') => void
>('movePanel', () => {});  // 独立使用 SplitLayout 时退化为无操作
const panelContent = inject<Component>('layoutPanelContent', null as any);
const tabIconComponent = inject<Component>('layoutTabIcon', null as any);
const tabActionsComponent = inject<Component>('layoutTabActions', null as any);
const minimapComponent = inject<Component>('layoutMinimap', null as any);
const tabAdd = inject<((panelId: string) => void) | null>('layoutTabAdd', null);
const minimapWidth = inject<ComputedRef<number>>('split-layout-minimap-width', null as any);
const showTabs = inject<ComputedRef<boolean>>('split-layout-show-tabs');
const tabsVisible = computed(() => unref(showTabs) ?? true);

const activeTab = computed(() => {
  return props.panel.tabs.find((t) => t.id === props.panel.activeTabId) ?? props.panel.tabs[0];
});

function setActiveTab(tabId: string) {
  props.panel.activeTabId = tabId;
}

/** 是否按文件解析图标：带 fileIcon 标记，或标题形如文件名（含扩展名 / 路径） */
function useFileIcon(tab: PanelTab): boolean {
  if (tab.fileIcon) return true;
  if (tab.icon || tabIconComponent) return false;
  return /\.[a-z0-9]{1,8}$/i.test(tab.label) || !!tab.path;
}

function fileIconName(tab: PanelTab): string | undefined {
  return typeof tab.fileIcon === 'string' ? tab.fileIcon : undefined;
}

// --- 内容区落点：决定是否拆分成新面板 ---
type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center' | null;
const dropZone = ref<DropZone>(null);
const stageEl = ref<HTMLElement | null>(null);

function getDropZone(e: DragEvent): DropZone {
  const el = stageEl.value;
  if (!el) return 'center';
  const rect = el.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;

  if (x < 0.25) return 'left';
  if (x > 0.75) return 'right';
  if (y < 0.25) return 'top';
  if (y > 0.75) return 'bottom';
  return 'center';
}

// --- 页签栏落点：插到两个页签之间 ---
const tabDropIndex = ref<number | null>(null);
const tabBarEl = ref<HTMLElement | null>(null);

function getTabDropIndex(e: DragEvent): number {
  if (!tabBarEl.value) return props.panel.tabs.length;
  const tabEls = tabBarEl.value.querySelectorAll<HTMLElement>('.panel-tab');
  for (let i = 0; i < tabEls.length; i++) {
    const rect = tabEls[i].getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    if (e.clientX < midX) return i;
  }
  return tabEls.length;
}

function onTabBarDragOver(e: DragEvent) {
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dropZone.value = null;
  tabDropIndex.value = getTabDropIndex(e);
}

function onContentDragOver(e: DragEvent) {
  if (!tabsVisible.value) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  tabDropIndex.value = null;
  dropZone.value = getDropZone(e);
}

function onDragLeave(e: DragEvent) {
  const related = e.relatedTarget as HTMLElement | null;
  const panelEl = (e.currentTarget as HTMLElement)?.closest('.layout-panel');
  if (panelEl && related && panelEl.contains(related)) return;
  dropZone.value = null;
  tabDropIndex.value = null;
}

// --- 面板级拖拽：把整块区域拖动重排，不是拆页签 ---
const panelDragId = ref<string | null>(null);
let panelDragGhost: HTMLElement | null = null;

/** 面板拖拽开始：告诉 drop 目标「我拖的是一块完整的区域」 */
function onPanelDragStart(e: DragEvent): void {
  if (!e.dataTransfer) return;
  const sourcePanelId = props.panel.id;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('application/json', JSON.stringify({ type: 'panel', panelId: sourcePanelId }));
  panelDragId.value = sourcePanelId;

  const handle = e.currentTarget as HTMLElement;
  const ghost = document.createElement('div');
  ghost.className = 'panel-drag-ghost';
  ghost.textContent =
    (handle.closest('.panel-tab-bar') as HTMLElement)?.querySelector('.panel-tab.active')?.textContent?.trim() ??
    props.panel.tabs[0]?.label ??
    '';
  panelDragGhost = ghost;
  // 藏到屏幕外，浏览器只把它采样成拖拽影像
  ghost.style.cssText = 'position:fixed;top:-9999px;left:-9999px;pointer-events:none;';
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 0, 0);
  e.stopPropagation();
  void ghost.getBoundingClientRect();
}

/** 面板拖拽结束：回收拖拽影像 */
function onPanelDragEnd() {
  panelDragId.value = null;
  if (panelDragGhost) {
    panelDragGhost.remove();
    panelDragGhost = null;
  }
}

function onDrop(e: DragEvent) {
  if (!tabsVisible.value) return;
  e.preventDefault();
  const data = e.dataTransfer?.getData('application/json');
  const currentDropZone = dropZone.value;
  const currentTabDropIndex = tabDropIndex.value;
  dropZone.value = null;
  tabDropIndex.value = null;

  if (!data) return;

  try {
    const parsed: Record<string, unknown> = JSON.parse(data);
    const type = parsed.type as string | undefined;

    // 整块区域拖拽：落在左/右/上/下半区就在这边插前/插后，落在标签栏就插到正前方
    if (type === 'panel') {
      const { panelId } = parsed as { panelId: string };
      if (panelId === props.panel.id) return;  // 拖回到自己头上，忽略
      const positionMap: Record<'left' | 'right' | 'top' | 'bottom' | 'center', 'before' | 'after'> = {
        left: 'before',
        right: 'after',
        top: 'before',
        bottom: 'after',
        center: 'before',
      };
      movePanel(panelId, props.panel.id, currentDropZone ? positionMap[currentDropZone] : 'before');
      return;
    }

    const { tabId, sourcePanelId } = parsed as { tabId: string; sourcePanelId: string };

    if (currentTabDropIndex !== null) {
      moveTab(tabId, sourcePanelId, props.panel.id, currentTabDropIndex);
      return;
    }

    if (!currentDropZone) return;

    if (currentDropZone === 'center') {
      moveTab(tabId, sourcePanelId, props.panel.id);
    } else {
      const directionMap: Record<string, 'horizontal' | 'vertical'> = {
        left: 'horizontal',
        right: 'horizontal',
        top: 'vertical',
        bottom: 'vertical',
      };
      const positionMap: Record<string, 'before' | 'after'> = {
        left: 'before',
        right: 'after',
        top: 'before',
        bottom: 'after',
      };
      splitPanel(props.panel.id, directionMap[currentDropZone], tabId, positionMap[currentDropZone]);
    }
  } catch {
    // 非本组件的拖拽数据，忽略
  }
}

function onTabDragStart(e: DragEvent, tabId: string) {
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('application/json', JSON.stringify({ tabId, sourcePanelId: props.panel.id }));

  const target = e.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  const ghost = target.cloneNode(true) as HTMLElement;
  ghost.style.position = 'absolute';
  ghost.style.top = '-9999px';
  ghost.style.left = '-9999px';
  ghost.style.width = rect.width + 'px';
  ghost.style.height = rect.height + 'px';
  ghost.style.opacity = '0.9';
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 0, 0);
  requestAnimationFrame(() => ghost.remove());
}

const dropIndicatorStyle = computed(() => {
  if (!dropZone.value) return null;
  const base = {
    position: 'absolute' as const,
    background: 'color-mix(in srgb, var(--ws-accent, var(--brand-500)) 12%, transparent)',
    border: '1px dashed var(--ws-accent, var(--brand-500))',
    pointerEvents: 'none' as const,
    zIndex: 100,
    boxSizing: 'border-box' as const,
  };
  switch (dropZone.value) {
    case 'left':
      return { ...base, top: '0', left: '0', width: '50%', height: '100%' };
    case 'right':
      return { ...base, top: '0', right: '0', width: '50%', height: '100%' };
    case 'top':
      return { ...base, top: '0', left: '0', width: '100%', height: '50%' };
    case 'bottom':
      return { ...base, bottom: '0', left: '0', width: '100%', height: '50%' };
    case 'center':
      return { ...base, top: '0', left: '0', width: '100%', height: '100%' };
    default:
      return null;
  }
});

const tabInsertLineStyle = computed(() => {
  if (tabDropIndex.value === null || !tabBarEl.value) return null;
  const tabEls = tabBarEl.value.querySelectorAll<HTMLElement>('.panel-tab');
  let xPos: number;
  const barRect = tabBarEl.value.getBoundingClientRect();

  if (tabEls.length === 0) {
    xPos = 8;
  } else if (tabDropIndex.value >= tabEls.length) {
    const lastRect = tabEls[tabEls.length - 1].getBoundingClientRect();
    xPos = lastRect.right - barRect.left;
  } else {
    const targetRect = tabEls[tabDropIndex.value].getBoundingClientRect();
    xPos = targetRect.left - barRect.left;
  }

  return {
    position: 'absolute' as const,
    left: xPos + 'px',
    top: '6px',
    bottom: '6px',
    width: '2px',
    borderRadius: '1px',
    background: 'var(--ws-accent, var(--brand-500))',
    pointerEvents: 'none' as const,
    zIndex: 100,
  };
});

const showMinimap = computed(() => !!minimapComponent);
</script>

<template>
  <div class="layout-panel" :data-panel-id="panel.id">
    <div
      v-if="tabsVisible"
      ref="tabBarEl"
      class="panel-tab-bar"
      role="tablist"
      aria-label="面板页签"
      @dragover="onTabBarDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <!-- 面板拖拽手柄：按住整块区域重排序（A | B | C 把 B 拖到 A 前 → B | A | C） -->
      <div
        class="panel-drag-handle"
        draggable="true"
        title="拖拽此面板重排序"
        aria-label="拖拽此面板重排序"
        @dragstart="onPanelDragStart"
        @dragend="onPanelDragEnd"
      >
        <span class="panel-drag-handle__grip" aria-hidden="true">
          <span class="panel-drag-handle__bar" />
          <span class="panel-drag-handle__bar" />
          <span class="panel-drag-handle__bar" />
        </span>
      </div>
      <div class="panel-tabs-scroll">
        <div
          v-for="(tab, i) in panel.tabs"
          :key="tab.id"
          class="panel-tab"
          :data-tab-id="tab.id"
          :data-testid="tab.testId"
          :class="{
            active: tab.id === panel.activeTabId,
            'before-active': panel.tabs[i + 1]?.id === panel.activeTabId,
            'has-subtitle': !!tab.subtitle,
            'is-closable': !!tab.closable,
          }"
          role="tab"
          :aria-selected="tab.id === panel.activeTabId"
          :title="tab.label"
          draggable="true"
          @click="setActiveTab(tab.id)"
          @dragstart="(e: DragEvent) => onTabDragStart(e, tab.id)"
        >
          <component v-if="tabIconComponent" :is="tabIconComponent" :tab="tab" />
          <ReIcon v-else-if="tab.icon" :name="tab.icon" :size="14" class="panel-tab__icon" />
          <ReFileIcon
            v-else-if="useFileIcon(tab)"
            :name="tab.label"
            :icon="fileIconName(tab)"
            :size="15"
            class="panel-tab__file-icon"
          />
          <span class="panel-tab__text">
            <span class="panel-tab__label">{{ tab.label }}</span>
            <span v-if="tab.subtitle" class="panel-tab__subtitle">{{ tab.subtitle }}</span>
          </span>
          <span v-if="tab.dirty" class="panel-tab__dirty" aria-label="未保存" />
          <button
            v-if="tab.closable"
            type="button"
            class="tab-close"
            title="关闭"
            aria-label="关闭页签"
            @click.stop="closeTab(tab.id)"
          >
            <ReIcon name="Close" :size="11" />
          </button>
        </div>
        <button
          v-if="tabAdd"
          type="button"
          class="panel-tab-add"
          title="新建页签"
          aria-label="新建页签"
          @click="tabAdd(panel.id)"
        >
          <ReIcon name="Plus" :size="13" />
        </button>
        <div class="tab-bar-spacer" />
      </div>
      <div v-if="tabActionsComponent" class="panel-tab-actions">
        <component :is="tabActionsComponent" :panel="panel" :active-tab="activeTab" />
      </div>
      <div v-if="tabInsertLineStyle" :style="tabInsertLineStyle" />
    </div>

    <div class="panel-content" :class="{ 'has-minimap': showMinimap }">
      <div
        ref="stageEl"
        class="panel-stage"
        @dragover="onContentDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div v-if="dropIndicatorStyle" :style="dropIndicatorStyle" />
        <component v-if="activeTab && panelContent" :is="panelContent" :active-tab="activeTab" :panel="panel" />
      </div>
      <aside
        v-if="showMinimap"
        class="panel-minimap"
        :style="minimapWidth ? { width: `${minimapWidth}px` } : undefined"
        aria-label="缩略图"
      >
        <component :is="minimapComponent" :panel="panel" :active-tab="activeTab" />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.layout-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 页签条（IDE 风：扁平、圆角胶囊页签、1px 底分隔线） ---------- */
.panel-tab-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 38px;
  padding: 0 8px 0 4px;
  box-sizing: border-box;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
  flex-shrink: 0;
  position: relative;
}

.panel-tabs-scroll {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.panel-tabs-scroll::-webkit-scrollbar {
  display: none;
}

.panel-tab {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 7px;
  height: 26px;
  max-width: 220px;
  padding: 0 10px;
  box-sizing: border-box;
  font-size: 13px;
  line-height: 1;
  font-weight: 400;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}
.panel-tab:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}
.panel-tab.active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-tab-fill, var(--brand-50));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ws-tab-edge, var(--border-default)) 55%, transparent);
  font-weight: 400;
}
.panel-tab.is-closable {
  padding-right: 6px;
}
.panel-tab.has-subtitle {
  height: 32px;
  padding-block: 2px;
}

.panel-tab__icon {
  flex: none;
  color: var(--ws-file-package, var(--brand-500));
}
.panel-tab.active .panel-tab__icon {
  color: var(--ws-accent, var(--brand-500));
}
.panel-tab__file-icon {
  flex: none;
}
.panel-tab__text {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  min-width: 0;
  line-height: 1.15;
}
.panel-tab__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.panel-tab__subtitle {
  overflow: hidden;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.panel-tab__dirty {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ws-git-modified, var(--brand-500));
}

.tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  margin-right: -3px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
  opacity: 0.75;
}
.tab-close:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-current-file, rgba(0, 0, 0, 0.07));
  opacity: 1;
}

.panel-tab-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}
.panel-tab-add:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.panel-tab-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
  margin-left: 6px;
}

.tab-bar-spacer {
  flex: 0 0 4px;
}

/* 面板拖拽手柄：整块区域重排序（拖动到另一块区域左侧/上方即插前，右/下即插后） */
.panel-drag-handle {
  flex-shrink: 0;
  width: 16px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ws-text-dim, var(--text-tertiary));
  cursor: grab;
  user-select: none;
  opacity: 0.45;
  transition: opacity 0.12s ease, color 0.12s ease;
}
.panel-drag-handle:hover {
  opacity: 1;
  color: var(--ws-text, var(--text-primary));
}
.panel-drag-handle:active {
  cursor: grabbing;
  color: var(--ws-accent, var(--brand-500));
}
.panel-drag-handle__grip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
}
.panel-drag-handle__bar {
  display: block;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.panel-tab[draggable='true'] {
  cursor: pointer;
}

.panel-tab:active {
  cursor: grabbing;
}

/* 面板拖拽时跟随鼠标的浮牌 */
.panel-drag-ghost {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border-radius: 8px;
  background: var(--ws-tab-fill, var(--brand-50));
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
}

/* ---------- 内容区 ---------- */
.panel-content {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
}
.panel-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.panel-minimap {
  flex: none;
  width: 72px;
  min-height: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border-left: 1px solid var(--ws-separator, var(--border-subtle));
}
</style>
