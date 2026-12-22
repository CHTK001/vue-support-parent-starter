<script setup lang="ts">
/**
 * ReLayout —— VS Code 式控制台工作区。
 *
 * <p>把「资源管理器 + 可拖拽分栏 + 页签 + 编辑器区 + 状态栏」收成一个组件，
 * 数据控制台（JDBC / Redis / MongoDB / …）共用同一套版式，不再各写一份
 * 手搓的 flex + mousedown 拖拽：</p>
 *
 * <pre>
 *   &lt;ReLayout
 *     title="默认主数据源"
 *     icon="Coin"
 *     storage-key="redis.explorer.width.v1"
 *     :tabs="tabs"
 *     v-model="activeTab"
 *   &gt;
 *     &lt;template #explorer-actions&gt;…&lt;/template&gt;
 *     &lt;template #sidebar&gt;…树 / 键列表…&lt;/template&gt;
 *     &lt;template #panel-actions&gt;…面板头部动作…&lt;/template&gt;
 *     &lt;template #panel&gt;…大纲 / 结构树…&lt;/template&gt;
 *     &lt;template #default&gt;…编辑器区…&lt;/template&gt;
 *     &lt;template #status-left&gt;…&lt;/template&gt;
 *     &lt;template #status-right&gt;…&lt;/template&gt;
 *   &lt;/ReLayout&gt;
 * </pre>
 *
 * <p>侧边栏底部可再挂一块可折叠面板（VS Code / Winc 的「大纲」位）：提供 #panel 插槽
 * 即出现，头部自带展开/收起箭头，`v-model:panel-collapsed` 控制折叠、`v-model:panel-height`
 * 记录高度（localStorage 按 `storage-key` 记忆），`#panel-actions` 放头部右侧动作。</p>
 *
 * <p>分栏手柄复用 {@link ReRailSplit} 的 `line` 形态：1px 发丝线，悬停 / 拖拽才
 * 显品牌色，与 VS Code 的 sash 一致；宽度按 localStorage 记忆，双击复位。</p>
 *
 * <p>只需要「左树 | 内容」两块、页面自己已有页签和状态栏时（如 JDBC 控制台），
 * 关掉 `show-tabs` / `show-statusbar` / `show-explorer-head` 即可当纯分栏宿主。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ReIcon from '../ReIcon';
import ReRailSplit from '../ReRailSplit/ReRailSplit.vue';
import { readRailWidth } from '../ReRailSplit/readRailWidth';
import type { ReLayoutMenu, ReLayoutTab } from './types';
import { userLocalStorage } from "../shared/userScopedStorage";

const props = withDefaults(
  defineProps<{
    /** 资源管理器标题（数据源名 / 连接名） */
    title?: string;
    /** 资源管理器标题图标（ReIcon name） */
    icon?: string;
    /** 页签集合 */
    tabs?: ReLayoutTab[];
    /** 当前页签 id（v-model） */
    modelValue?: string;
    /** 是否显示页签条 */
    showTabs?: boolean;
    /** 页签条右侧是否常驻「新建」按钮 */
    tabAddable?: boolean;
    /** 页签最大宽度（px）；内置页签条生效，不传默认 180 与 Winc TAB_WIDTH_MAX 同口径 */
    tabMaxWidth?: number;
    /** 页签最小宽度（px）；内置页签条生效，不传默认 80 与 Winc TAB_WIDTH_MIN 同口径 */
    tabMinWidth?: number;
    /** 是否显示左侧资源管理器 */
    showSidebar?: boolean;
    /** 资源管理器宽度（px，v-model:sidebar-width） */
    sidebarWidth?: number;
    /** 资源管理器最小宽度 */
    minWidth?: number;
    /** 资源管理器最大宽度 */
    maxWidth?: number;
    /** 宽度偏好的 localStorage 键；为空则只在本次会话生效 */
    storageKey?: string;
    /** 是否显示顶部资源管理器标题行 */
    showExplorerHead?: boolean;
    /** 是否显示底部状态栏 */
    showStatusbar?: boolean;
    /** 右栏至少保留的宽度，用来算拖拽上限 */
    rightMin?: number;
    /** 排布方向：horizontal=左右分栏（默认），vertical=上下分屏 */
    orientation?: 'horizontal' | 'vertical';
    /** 顶部菜单栏（下拉菜单） */
    menus?: ReLayoutMenu[];
    /** 底部面板页签（终端 / 输出 / 问题） */
    bottomTabs?: ReLayoutTab[];
    /** 底部面板当前页签（v-model:bottom-active） */
    bottomActive?: string;
    /** 底部面板是否展开（v-model:show-bottom-panel） */
    showBottomPanel?: boolean;
    /** 底部面板高度（px） */
    bottomPanelHeight?: number;
    bottomPanelMin?: number;
    bottomPanelMax?: number;
    /** 侧边栏底部折叠面板的标题（提供 #panel 插槽时生效） */
    panelTitle?: string;
    /** 折叠面板标题图标（ReIcon name） */
    panelIcon?: string;
    /** 折叠面板是否收起（v-model:panel-collapsed） */
    panelCollapsed?: boolean;
    /** 折叠面板展开时的高度（px，v-model:panel-height） */
    panelHeight?: number;
    /** 折叠面板最小高度 */
    panelMin?: number;
    /** 折叠面板最大高度 */
    panelMax?: number;
    /** 折叠面板是否可拖拽调整高度（默认 true） */
    panelResizable?: boolean;
    /** 是否显示折叠面板的标题行（默认 true；关闭后只剩内容） */
    showPanelHead?: boolean;
  }>(),
  {
    title: '',
    icon: 'Files',
    tabs: () => [],
    modelValue: '',
    showTabs: true,
    tabAddable: false,
    tabMaxWidth: 180,
    tabMinWidth: 80,
    showSidebar: true,
    sidebarWidth: 300,
    minWidth: 240,
    maxWidth: 560,
    storageKey: '',
    showExplorerHead: true,
    showStatusbar: true,
    rightMin: 420,
    orientation: 'horizontal',
    menus: () => [],
    bottomTabs: () => [],
    bottomActive: '',
    showBottomPanel: false,
    bottomPanelHeight: 240,
    bottomPanelMin: 120,
    bottomPanelMax: 520,
    panelTitle: '大纲',
    panelIcon: '',
    panelCollapsed: false,
    panelHeight: 220,
    panelMin: 120,
    panelMax: 480,
    panelResizable: true,
    showPanelHead: true,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'update:showSidebar', value: boolean): void;
  (e: 'update:sidebarWidth', value: number): void;
  /** 左右/上下排布切换（v-model:orientation） */
  (e: 'update:orientation', value: 'horizontal' | 'vertical'): void;
  /** 菜单项点击 */
  (e: 'menu-select', payload: { menuId: string; itemId: string }): void;
  /** 底部面板页签切换（v-model:bottom-active） */
  (e: 'update:bottomActive', value: string): void;
  /** 底部面板展开/收起（v-model:show-bottom-panel） */
  (e: 'update:showBottomPanel', value: boolean): void;
  /** 底部面板高度变化（v-model:bottom-panel-height） */
  (e: 'update:bottomPanelHeight', value: number): void;
  /** 折叠面板展开/收起（v-model:panel-collapsed） */
  (e: 'update:panelCollapsed', value: boolean): void;
  /** 折叠面板高度变化（v-model:panel-height） */
  (e: 'update:panelHeight', value: number): void;
  /** 面板收起 / 展开（点击标题行或键盘触发） */
  (e: 'panel-toggle', collapsed: boolean): void;
  /** 关闭页签（只抛事件，由业务决定是否真的移除） */
  (e: 'close', tabId: string): void;
  /** 点击页签条右侧「新建」 */
  (e: 'add'): void;
}>();

/** 上下分屏时资源管理器的默认/最小/最大高度 */
const STACKED_DEFAULT = 220;
const STACKED_MIN = 160;
const STACKED_MAX = 460;

/** 初始排布：优先读 localStorage，其次用调用方传入的 orientation */
function readOrientation(): 'horizontal' | 'vertical' {
  if (!props.storageKey) return props.orientation;
  try {
    const raw = userLocalStorage.getItem(`${props.storageKey}.orientation`);
    if (raw === 'horizontal' || raw === 'vertical') return raw;
  } catch {
    /* 隐私模式 / 配额满：只影响记忆，不影响本次排布 */
  }
  return props.orientation;
}

const orientation = ref<'horizontal' | 'vertical'>(readOrientation());

/** 上下分屏单独用一份尺寸偏好，避免把左右分栏的宽度当成高度 */
const stackedStorageKey = computed(() => (props.storageKey ? `${props.storageKey}.stacked` : ''));

/** 左边栏宽度（px）：同步读一次 localStorage，避免先按默认值渲染再跳到记忆值 */
const horizontalSize = ref(
  props.storageKey
    ? readRailWidth(props.storageKey, props.sidebarWidth, props.minWidth, props.maxWidth)
    : props.sidebarWidth,
);

/** 上下分屏时资源管理器高度（px） */
const verticalSize = ref(
  props.storageKey
    ? readRailWidth(stackedStorageKey.value, STACKED_DEFAULT, STACKED_MIN, STACKED_MAX)
    : STACKED_DEFAULT,
);

/** 当前方向下的尺寸：左右=宽，上下=高 */
const size = computed({
  get: () => (orientation.value === 'horizontal' ? horizontalSize.value : verticalSize.value),
  set: (next: number) => {
    if (orientation.value === 'horizontal') horizontalSize.value = next;
    else verticalSize.value = next;
  },
});

/* ---------- 顶部菜单栏 ---------- */
const openMenuId = ref('');

function toggleMenu(id: string): void {
  openMenuId.value = openMenuId.value === id ? '' : id;
}

function hoverMenu(id: string): void {
  if (openMenuId.value) openMenuId.value = id;
}

function selectMenu(menu: ReLayoutMenu, item: ReLayoutMenu['items'][number]): void {
  if (item.disabled || item.divider) return;
  openMenuId.value = '';
  emit('menu-select', { menuId: menu.id, itemId: item.id });
}

function closeMenus(): void {
  openMenuId.value = '';
}

function onDocumentPointer(event: PointerEvent): void {
  const target = event.target as Element | null;
  if (!target?.closest?.('.re-layout__menubar')) closeMenus();
}

function onDocumentKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenus();
}

/* ---------- 编辑区底部面板（终端 / 输出 / 问题） ---------- */
const bottomStorageKey = computed(() => (props.storageKey ? `${props.storageKey}.bottom` : ''));

const bottomSize = ref(
  props.storageKey
    ? readRailWidth(bottomStorageKey.value, props.bottomPanelHeight, props.bottomPanelMin, props.bottomPanelMax)
    : props.bottomPanelHeight,
);

const bottomActiveTab = computed(
  () => props.bottomTabs.find((tab) => tab.id === props.bottomActive) ?? props.bottomTabs[0],
);

watch(
  () => props.bottomPanelHeight,
  (next) => {
    if (typeof next === 'number' && next > 0 && next !== bottomSize.value) bottomSize.value = next;
  },
);

watch(bottomSize, (next) => emit('update:bottomPanelHeight', next));

function selectBottomTab(tab: ReLayoutTab): void {
  if (tab.id !== props.bottomActive) emit('update:bottomActive', tab.id);
}

function toggleBottomPanel(): void {
  emit('update:showBottomPanel', !props.showBottomPanel);
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointer);
  document.addEventListener('keydown', onDocumentKey);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointer);
  document.removeEventListener('keydown', onDocumentKey);
});

/* ---------- 侧边栏底部折叠面板（大纲 / 结构树） ---------- */

/** 面板高度偏好的 localStorage 键（与侧边栏宽度分开记） */
const panelStorageKey = computed(() => (props.storageKey ? `${props.storageKey}.panel` : ''));

/** 折叠状态偏好键：侧边栏宽度记忆存在时一起记 */
function readPanelCollapsed(): boolean {
  if (!props.storageKey) return props.panelCollapsed;
  try {
    const raw = userLocalStorage.getItem(`${props.storageKey}.panel.collapsed`);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    /* 隐私模式 / 配额满：只影响记忆，不影响本次折叠 */
  }
  return props.panelCollapsed;
}

const panelCollapsedState = ref(readPanelCollapsed());

/** 面板展开高度（px） */
const panelSize = ref(
  props.storageKey
    ? readRailWidth(panelStorageKey.value, props.panelHeight, props.panelMin, props.panelMax)
    : props.panelHeight,
);

watch(
  () => props.panelCollapsed,
  (next) => {
    if (typeof next === 'boolean' && next !== panelCollapsedState.value) panelCollapsedState.value = next;
  },
);

watch(panelCollapsedState, (next) => {
  if (props.storageKey) {
    try {
      userLocalStorage.setItem(`${props.storageKey}.panel.collapsed`, next ? '1' : '0');
    } catch {
      /* 记忆失败不影响当前折叠 */
    }
  }
  emit('update:panelCollapsed', next);
});

watch(
  () => props.panelHeight,
  (next) => {
    if (typeof next === 'number' && next > 0 && next !== panelSize.value) panelSize.value = next;
  },
);

watch(panelSize, (next) => emit('update:panelHeight', next));

/** 标题行点击：展开 / 收起面板 */
function togglePanel(): void {
  panelCollapsedState.value = !panelCollapsedState.value;
  emit('panel-toggle', panelCollapsedState.value);
}

watch(
  () => props.sidebarWidth,
  (next) => {
    if (typeof next === 'number' && next > 0 && next !== horizontalSize.value) horizontalSize.value = next;
  },
);

watch(
  () => props.orientation,
  (next) => {
    if (next && next !== orientation.value) orientation.value = next;
  },
);

watch(orientation, (next) => {
  if (props.storageKey) {
    try {
      userLocalStorage.setItem(`${props.storageKey}.orientation`, next);
    } catch {
      /* 记忆失败不影响当前排布 */
    }
  }
  emit('update:orientation', next);
});

onMounted(() => {
  // 组件从 localStorage 恢复了「上下」，但调用方的 v-model 还是默认「左右」时，回写一次
  if (orientation.value !== props.orientation) emit('update:orientation', orientation.value);
});

watch(
  () => size.value,
  (next) => {
    // 只有左右分栏的宽度才是 sidebarWidth；上下分屏的高度不能回写成宽度，
    // 否则绑定 v-model:sidebar-width 的调用方会把高度当成宽度再灌回来。
    if (orientation.value === 'horizontal') emit('update:sidebarWidth', next);
  },
);

const activeTab = computed(() => props.tabs.find((tab) => tab.id === props.modelValue) ?? props.tabs[0]);

function selectTab(tab: ReLayoutTab): void {
  if (tab.id !== props.modelValue) emit('update:modelValue', tab.id);
}

function closeTab(tab: ReLayoutTab): void {
  emit('close', tab.id);
}
</script>

<template>
  <div
    class="re-layout"
    :style="{ '--re-layout-tab-max-width': `${tabMaxWidth}px`, '--re-layout-tab-min-width': `${tabMinWidth}px` }"
  >
    <!-- 顶部菜单栏（Winc / VS Code 式下拉）：提供 menus 即出现 -->
    <div v-if="menus.length" class="re-layout__menubar" role="menubar">
      <div v-for="menu in menus" :key="menu.id" class="re-layout__menu">
        <button
          type="button"
          class="re-layout__menu-trigger"
          :class="{ 'is-open': openMenuId === menu.id }"
          :aria-expanded="openMenuId === menu.id"
          @click.stop="toggleMenu(menu.id)"
          @mouseenter="hoverMenu(menu.id)"
        >{{ menu.label }}</button>
        <div v-if="openMenuId === menu.id" class="re-layout__menu-pop" role="menu">
          <template v-for="item in menu.items" :key="item.id">
            <div v-if="item.divider" class="re-layout__menu-sep" role="separator" />
            <button
              v-else
              type="button"
              class="re-layout__menu-item"
              :class="{ 'is-danger': item.danger }"
              :disabled="item.disabled"
              role="menuitem"
              @click.stop="selectMenu(menu, item)"
            >
              <ReIcon v-if="item.icon" :name="item.icon" :size="13" class="re-layout__menu-icon" />
              <span class="re-layout__menu-label">{{ item.label }}</span>
              <kbd v-if="item.shortcut" class="re-layout__menu-shortcut">{{ item.shortcut }}</kbd>
            </button>
          </template>
        </div>
      </div>
    </div>

    <!-- 页面级工具条（数据源切换 / 连接动作）仍由业务插槽提供 -->
    <div v-if="$slots.toolbar" class="re-layout__toolbar">
      <slot name="toolbar" />
    </div>

    <div class="re-layout__body" :class="`re-layout__body--${orientation}`">
      <aside
        v-show="showSidebar"
        class="re-layout__sidebar"
        :style="orientation === 'horizontal' ? { width: `${size}px` } : { height: `${size}px` }"
      >
        <!-- 侧栏自带顶行（折叠按钮 + 视图胶囊）：与资源管理器同处一张卡片，不再单独占一行 -->
        <div v-if="$slots['sidebar-head']" class="re-layout__sidebar-head">
          <slot name="sidebar-head" />
        </div>
        <div v-if="showExplorerHead" class="re-layout__explorer-head">
          <ReIcon v-if="icon" :name="icon" :size="15" class="re-layout__explorer-icon" />
          <span class="re-layout__explorer-title" :title="title">{{ title }}</span>
          <div class="re-layout__explorer-actions">
            <slot name="explorer-actions" />
          </div>
        </div>
        <div v-if="$slots.search" class="re-layout__search">
          <slot name="search" />
        </div>
        <div class="re-layout__sidebar-body">
          <slot name="sidebar" />
        </div>

        <!-- 底部折叠面板（大纲 / 结构树）：提供 #panel 插槽即出现 -->
        <template v-if="$slots.panel">
          <ReRailSplit
            v-if="!panelCollapsedState && panelResizable && showPanelHead"
            v-model:width="panelSize"
            class="re-layout__sash re-layout__sash--panel"
            variant="line"
            orientation="horizontal"
            reverse
            :min="panelMin"
            :max="panelMax"
            :default-width="panelHeight"
            :storage-key="panelStorageKey"
            :right-min="120"
            label="拖拽调整面板高度"
            title="拖拽调整面板高度（双击复位）"
          />
          <section
            class="re-layout__panel"
            :class="{ 'is-collapsed': panelCollapsedState }"
            :aria-label="panelTitle"
          >
            <button
              v-if="showPanelHead"
              type="button"
              class="re-layout__panel-head"
              :aria-expanded="!panelCollapsedState"
              :title="panelCollapsedState ? '展开面板' : '收起面板'"
              @click="togglePanel"
            >
              <ReIcon
                :name="panelCollapsedState ? 'ArrowRight' : 'ArrowDown'"
                :size="10"
                class="re-layout__panel-chevron"
              />
              <ReIcon v-if="panelIcon" :name="panelIcon" :size="13" class="re-layout__panel-icon" />
              <span class="re-layout__panel-title">{{ panelTitle }}</span>
              <span class="re-layout__panel-actions" @click.stop>
                <slot name="panel-actions" />
              </span>
            </button>
            <div
              v-show="!panelCollapsedState"
              class="re-layout__panel-body"
              :style="panelCollapsedState ? undefined : { height: `${panelSize}px` }"
            >
              <slot name="panel" />
            </div>
          </section>
        </template>
      </aside>

      <ReRailSplit
        v-show="showSidebar"
        v-model:width="size"
        class="re-layout__sash"
        variant="line"
        :orientation="orientation === 'vertical' ? 'horizontal' : 'vertical'"
        :min="orientation === 'horizontal' ? minWidth : STACKED_MIN"
        :max="orientation === 'horizontal' ? maxWidth : STACKED_MAX"
        :default-width="orientation === 'horizontal' ? sidebarWidth : STACKED_DEFAULT"
        :storage-key="orientation === 'horizontal' ? storageKey : stackedStorageKey"
        :right-min="orientation === 'horizontal' ? rightMin : 240"
        :label="orientation === 'horizontal' ? '拖拽调整资源管理器宽度' : '拖拽调整资源管理器高度'"
        :title="orientation === 'horizontal' ? '拖拽调整资源管理器宽度（双击复位）' : '拖拽调整资源管理器高度（双击复位）'"
      />

      <section class="re-layout__main">
        <div v-if="showTabs" class="re-layout__tabs" :class="{ 'has-slot': !!$slots.tabs }" role="tablist" aria-label="工作区页签">
          <slot name="tabs" :tabs="tabs" :active="activeTab">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              class="re-layout__tab"
              :class="{ 'is-active': tab.id === modelValue }"
              role="tab"
              :aria-selected="tab.id === modelValue"
              :data-testid="tab.testId"
              @click="selectTab(tab)"
            >
              <ReIcon v-if="tab.icon" :name="tab.icon" :size="13" class="re-layout__tab-icon" />
              <span class="re-layout__tab-label" :title="tab.label">{{ tab.label }}</span>
              <span v-if="tab.dirty" class="re-layout__tab-dirty" aria-label="未保存" />
              <span
                v-if="tab.closable"
                class="re-layout__tab-close"
                role="button"
                tabindex="0"
                title="关闭"
                aria-label="关闭"
                @click.stop="closeTab(tab)"
                @keydown.enter.stop="closeTab(tab)"
              >
                <ReIcon name="Close" :size="11" />
              </span>
            </button>
            <button
              v-if="tabAddable"
              type="button"
              class="re-layout__tab-add"
              title="新建页签"
              aria-label="新建页签"
              @click="emit('add')"
            >
              <ReIcon name="Plus" :size="13" />
            </button>
          </slot>
          <div v-if="$slots['tab-actions'] || $slots['bottom-panel']" class="re-layout__tab-actions">
            <button
              v-if="$slots['bottom-panel']"
              type="button"
              class="re-layout__icon-btn"
              :class="{ 'is-active': showBottomPanel }"
              :title="showBottomPanel ? '收起底部面板' : '显示底部面板'"
              aria-label="切换底部面板"
              @click="toggleBottomPanel"
            >
              <ReIcon name="Terminal" :size="13" />
            </button>
            <slot name="tab-actions" />
          </div>
        </div>

        <div class="re-layout__content">
          <slot :active-tab="activeTab" />
        </div>

        <!-- 编辑区底部面板（终端 / 输出 / 问题）：提供 #bottom-panel 插槽即出现 -->
        <template v-if="$slots['bottom-panel']">
          <ReRailSplit
            v-if="showBottomPanel"
            v-model:width="bottomSize"
            class="re-layout__sash re-layout__sash--bottom"
            variant="line"
            orientation="horizontal"
            reverse
            :min="bottomPanelMin"
            :max="bottomPanelMax"
            :default-width="bottomPanelHeight"
            :storage-key="bottomStorageKey"
            :right-min="160"
            label="拖拽调整面板高度"
            title="拖拽调整面板高度（双击复位）"
          />
          <section
            v-show="showBottomPanel"
            class="re-layout__bottom-panel"
            :style="{ height: `${bottomSize}px` }"
            aria-label="底部面板"
          >
            <div class="re-layout__bottom-head">
              <div class="re-layout__bottom-tabs" role="tablist" aria-label="底部面板页签">
                <button
                  v-for="tab in bottomTabs"
                  :key="tab.id"
                  type="button"
                  class="re-layout__bottom-tab"
                  :class="{ 'is-active': tab.id === bottomActiveTab?.id }"
                  role="tab"
                  :aria-selected="tab.id === bottomActiveTab?.id"
                  @click="selectBottomTab(tab)"
                >
                  <ReIcon v-if="tab.icon" :name="tab.icon" :size="13" />
                  <span>{{ tab.label }}</span>
                </button>
              </div>
              <div class="re-layout__bottom-actions">
                <slot name="bottom-actions" />
                <button type="button" class="re-layout__icon-btn" title="收起面板" aria-label="收起面板" @click="toggleBottomPanel">
                  <ReIcon name="Close" :size="12" />
                </button>
              </div>
            </div>
            <div class="re-layout__bottom-body">
              <slot name="bottom-panel" :active-tab="bottomActiveTab" />
            </div>
          </section>
        </template>
      </section>
    </div>

    <footer v-if="showStatusbar" class="re-layout__statusbar">
      <div class="re-layout__status-group">
        <slot name="status-left" />
      </div>
      <div class="re-layout__status-group re-layout__status-group--right">
        <slot name="status-right" />
      </div>
    </footer>
  </div>
</template>

<style scoped>
.re-layout {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  /* 2026-12-21 九轮：工作台根统一按 koi 圆角收口（描边走 ::after 覆盖层，避免被不透明子画布盖住） */
  position: relative;
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  color: var(--ws-text, var(--text-primary));
  /* 2026-12-19 扁平化（对齐截图）：整块工作台是一张连续的 --ws-card 画布（#fbfbfc），
     区域之间只用 1px 分隔线划界，不再用岛式灰框 + 两张圆角白卡 */
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-layout::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 6;
  border: 1px solid var(--ws-border, var(--border-default));
  border-radius: inherit;
  pointer-events: none;
}

.re-layout__toolbar {
  flex: none;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 1px solid var(--ws-border, var(--border-default));
}
.re-layout__toolbar:empty {
  display: none;
}

/* 侧栏顶行（折叠按钮 / 视图胶囊等）：贴卡片顶部、左按钮 + 右侧动作同一行 */
.re-layout__sidebar-head {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
  height: 34px;
  padding: 0 8px;
}

.re-layout__body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* 上下分屏：资源管理器在上、编辑区在下，分隔线改横向发丝线 */
.re-layout__body--vertical {
  flex-direction: column;
}
.re-layout__body--vertical .re-layout__sidebar {
  width: 100%;
  border-right: 0;
  border-bottom: 0;
}
.re-layout__body--vertical .re-layout__main {
  width: 100%;
}

/* ---------- 资源管理器（左） ---------- */
.re-layout__sidebar {
  display: flex;
  flex: none;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  margin: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border: 0;
  border-radius: 0;
}

.re-layout__explorer-head {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
  height: 32px;
  padding: 0 8px 0 8px;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
}

.re-layout__explorer-icon {
  flex: none;
  color: var(--ws-text-muted, var(--text-secondary));
}

.re-layout__explorer-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout__explorer-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--duration-fast, 0.15s) ease;
}

.re-layout__explorer-head:hover .re-layout__explorer-actions,
.re-layout__explorer-head:focus-within .re-layout__explorer-actions {
  opacity: 1;
}

.re-layout__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout__icon-btn:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout__search {
  flex: none;
  padding: 2px 12px 8px;
}

.re-layout__sidebar-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  scrollbar-width: none;
}

.re-layout__sidebar-body::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.re-layout__sidebar-body:hover {
  scrollbar-width: thin;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.re-layout__sidebar-body:hover::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

/* ---------- 侧边栏底部折叠面板（大纲 / 结构树） ---------- */
.re-layout__panel {
  display: flex;
  flex: none;
  flex-direction: column;
  min-height: 0;
  background: var(--el-card-bg-color, var(--ws-card));
  border-top: 1px solid var(--ws-separator, var(--border-default));
}

.re-layout__panel-head {
  position: relative;
  display: flex;
  align-items: center;
  flex: none;
  gap: 0;
  box-sizing: border-box;
  width: auto;
  height: 24px;
  min-width: 0;
  /* 与 Winc outline band 同一行：面板顶部留 4，band 左右各留 8，
     箭头中心距面板 8+10=18、标题距面板 8+20=28，与首层数据行箭头/图标列同一竖线。 */
  margin: 4px 8px 0;
  padding: 0;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  text-align: left;
  white-space: nowrap;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout__panel-head:hover {
  color: var(--ws-text, var(--text-primary));
  /* 大纲标题行是图标+文字，不是按钮：hover 只提亮文字，不铺按钮底色 */
  background: transparent;
}

.re-layout__panel-chevron,
.re-layout__panel-icon {
  flex: none;
}

.re-layout__panel-chevron {
  position: absolute;
  /* 箭头中心距面板左缘 18（行留白 8 + ARROW 10）；按钮左缘即面板+8，故 left 为 10 */
  left: 10px;
  top: 50%;
  width: 12px;
  height: 12px;
  transform: translate(-50%, -50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  pointer-events: none;
}

.re-layout__panel-title {
  /* 标题与数据同一行：不收缩、不换行，截断靠 ellipsis；
     起点与首行图标列对齐（行留白 8 + 箭头 13 + 间隔 5 + 图标 12 + 间隔 6 ≈ 44，量自数据行文字 x），
     箭头绝对定位不占位，标题内边距承担列位 */
  flex: 1 1 auto;
  min-width: 0;
  padding-left: 31px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout__panel-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--duration-fast, 0.15s) ease;
}

.re-layout__panel-head:hover .re-layout__panel-actions,
.re-layout__panel-head:focus-within .re-layout__panel-actions {
  opacity: 1;
}

.re-layout__panel-body {
  min-height: 0;
  overflow: auto;
  scrollbar-width: none;
}

.re-layout__panel-body::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.re-layout__panel-body:hover {
  scrollbar-width: thin;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.re-layout__panel-body:hover::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.re-layout__sash {
  align-self: stretch;
}

/* ---------- 编辑区（右） ---------- */
.re-layout__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  margin: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border-radius: 0;
}

.re-layout__tabs {
  display: flex;
  align-items: center;
  flex: none;
  height: 38px;
  padding: 0 8px;
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
  scrollbar-width: none;
}

.re-layout__tabs::-webkit-scrollbar {
  display: none;
}

/* 宿主用 #tabs 插槽自带页签条（ReLayoutTabs）时，外层不再叠 8px 内缩，避免双重缩进且让页签条吃满宽度 */
.re-layout__tabs.has-slot {
  padding: 0;
}

.re-layout__tab {
  position: relative;
  display: flex;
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

.re-layout__tab:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout__tab.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-tab-fill, var(--bg-elevated));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ws-tab-edge, var(--border-default)) 55%, transparent);
}

.re-layout__tab-icon {
  flex: none;
  margin-right: 7px;
}

.re-layout__tab-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-layout__tab-dirty {
  position: absolute;
  right: 11px;
  top: 50%;
  width: 6px;
  height: 6px;
  transform: translateY(-50%);
  border-radius: 50%;
  background: var(--ws-text, var(--brand-500));
}

.re-layout__tab {
  position: relative;
}

.re-layout__tab-close {
  position: absolute;
  right: 6px;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  transform: translateY(-50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  border-radius: 50%;
  opacity: 0;
}

.re-layout__tab:hover .re-layout__tab-close,
.re-layout__tab.is-active .re-layout__tab-close,
.re-layout__tab-close:focus-visible {
  opacity: 1;
}

.re-layout__tab:not(:hover) .re-layout__tab-dirty + .re-layout__tab-close {
  opacity: 0 !important;
}

.re-layout__tab:hover .re-layout__tab-dirty {
  display: none;
}

.re-layout__tab-close:hover {
  color: var(--ws-text-muted, var(--text-secondary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout__tab-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  color: var(--ws-text-muted, var(--text-secondary));
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout__tab-add:hover {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}

.re-layout__tab-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  padding: 0 8px;
}

.re-layout__content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* ---------- 状态栏 ---------- */
.re-layout__statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 12px;
  height: 26px;
  padding: 0 14px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  /* 2026-12-21 八轮：底部状态栏与画布同底（el-card 变量 --el-card-bg-color），不再用 --ws-frame 灰底；顶部 1px 分隔线划界 */
  background: var(--el-card-bg-color, var(--ws-card));
  border-top: 1px solid var(--ws-separator, var(--border-default));
}

.re-layout__status-group {
  display: flex;
  align-items: center;
  gap: 15px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.re-layout__status-group--right {
  justify-content: flex-end;
}

:deep(.re-layout__status-item) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.re-layout__status-item.is-warning) {
  color: var(--status-warning);
}

:deep(.re-layout__status-item.is-error) {
  color: var(--status-error);
}
/* ---------- 顶部菜单栏 ---------- */
.re-layout__menubar {
  display: flex;
  align-items: center;
  flex: none;
  height: 30px;
  padding: 0 6px;
  background: var(--ws-frame, var(--bg-fill));
  border-bottom: 0;
}
.re-layout__menu {
  position: relative;
}
.re-layout__menu-trigger {
  height: 24px;
  padding: 0 8px;
  color: var(--text-secondary);
  font-size: 12.5px;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
.re-layout__menu-trigger:hover,
.re-layout__menu-trigger.is-open {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-hover, var(--bg-hover));
}
.re-layout__menu-pop {
  position: absolute;
  top: 100%;
  left: 0;
  z-index: 40;
  min-width: 210px;
  padding: 4px;
  background: var(--ws-popup, var(--bg-container));
  border: 1px solid var(--ws-separator, var(--border-default));
  border-radius: 8px;
  box-shadow: var(--shadow-overlay, 0 8px 24px rgba(0, 0, 0, 0.18));
}
.re-layout__menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  color: var(--text-primary);
  font-size: 12.5px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
.re-layout__menu-item:hover:not(:disabled) {
  background: var(--ws-hover, var(--bg-hover));
}
.re-layout__menu-item:disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
}
.re-layout__menu-item.is-danger {
  color: var(--status-error);
}
.re-layout__menu-icon {
  flex: none;
}
.re-layout__menu-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-layout__menu-shortcut {
  color: var(--text-tertiary);
  font-size: 11px;
}
.re-layout__menu-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border-subtle);
}

/* ---------- 编辑区底部面板 ---------- */
.re-layout__sash--bottom {
  flex: none;
}
.re-layout__bottom-panel {
  display: flex;
  flex: none;
  flex-direction: column;
  min-height: 0;
  background: var(--el-card-bg-color, var(--ws-card));
  border-top: 1px solid var(--ws-separator, var(--border-default));
}
.re-layout__bottom-head {
  display: flex;
  align-items: center;
  flex: none;
  height: 32px;
  padding: 0 6px 0 8px;
  border-bottom: 1px solid var(--ws-separator, var(--border-subtle));
}
.re-layout__bottom-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
}
.re-layout__bottom-tab {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  color: var(--text-secondary);
  font-size: 12px;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}
.re-layout__bottom-tab:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}
.re-layout__bottom-tab.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-tab-fill, var(--bg-elevated));
  box-shadow: none;
}
.re-layout__bottom-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.re-layout__bottom-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.re-layout__icon-btn.is-active {
  color: var(--text-primary);
  background: var(--bg-hover);
}
</style>
