<script setup lang="ts">
/**
 * ReSplitLayout —— IDE 工作台版分栏布局（2026-12-19 重绘，对齐 Winc / VS Code 浅色工作区截图）。
 *
 * <p>基于内联布局内核（reactive-layout，MIT）的多面板工作台：</p>
 * <ul>
 *   <li>默认布局由 `defaultLayout` 决定；`initialLayout` 用于挂载后灌入服务端保存的布局；</li>
 *   <li>拖拽分隔条、拖动页签（拆分成新列 / 合并到别的面板）、拖整块面板调序后通过
 *       `change` 事件抛出最新布局树，由业务侧决定存哪里；</li>
 *   <li>面板内容用 `#panel="{ activeTab, panel }"` 作用域插槽渲染；页签图标用
 *       `#tab-icon="{ tab }"`（可选；缺省按 `tab.icon` 走 ReIcon、文件名走 ReFileIcon）；</li>
 *   <li><b>可选工作台外壳（均有则显示，无则退化为纯分栏区）</b>：
 *       <ul>
 *         <li>`#titlebar` —— 顶部标题栏（36px，底部 1px 分隔线）；</li>
 *         <li>`#explorer` —— 左侧资源管理器（宽度可拖拽、可持久化）；</li>
 *         <li>`#tab-actions="{ panel, activeTab }"` —— 页签条右侧动作区；</li>
 *         <li>`#minimap="{ panel, activeTab }"` —— 面板内容右侧缩略图列；</li>
 *         <li>`#statusbar` —— 底部状态栏（26px，`--ws-frame` 灰底）。</li>
 *       </ul>
 *   </li>
 *   <li>`tabAddable` 时页签条出现「+」按钮，点击抛出 `tab-add(panelId)`，业务侧用暴露的
 *       `addTabToPanel(panelId, tab)` 追加页签。</li>
 * </ul>
 *
 * <p><b>视觉</b>：整块工作台是一张连续的浅色画布（`--ws-card`，实测 #fbfbfc），区域之间只用
 * 1px 分隔线（`--ws-separator`）划界、不做圆角卡片与投影；激活页签是 26px 圆角胶囊
 * （`--ws-tab-fill`，实测 #e6ecf8）；状态栏 `--ws-frame`（实测 #e9ebef）。明暗主题自动跟随
 * koi 令牌（同名 `--ws-*` 在暗色下由 tokens.css 覆盖）。</p>
 *
 * <p>之所以不直接用 reactive-layout 的 `storageKey`：它只写 localStorage，
 * 满足不了「布局跟着项目走、换机器仍一致」的要求，所以持久化交给业务侧。</p>
 */
import {
  computed,
  defineComponent,
  provide,
  ref,
  useSlots,
  watch,
  type Component,
  type PropType,
} from 'vue';
import { SplitLayout, ResizeHandle, useLayout, type PanelNode, type PanelTab, type SplitNode } from './vendor';
import { userLocalStorage } from "../shared/userScopedStorage";

defineOptions({ name: 'ReSplitLayout', inheritAttrs: true });

/**
 * 分隔条（handler）形态：
 * - `ghost`（默认）：IDE 发丝线——5px 命中区内常态只画 1px `--ws-separator` 分隔线，悬停 / 拖拽变主题强调色；
 * - `bar`：实条小棍（`--border-subtle` 底色 5px 条，悬停 / 拖拽变品牌色），兼容旧版外观。
 */
type SplitLayoutHandler = 'ghost' | 'bar';

const props = withDefaults(
  defineProps<{
    /** 首次进入且服务端没有已保存布局时使用的默认布局 */
    defaultLayout: SplitNode;
    /** 服务端已保存的布局；加载完成后灌入 */
    initialLayout?: SplitNode | null;
    /** 可选：同时写入 localStorage 的键（离线兜底），不传则只用业务侧持久化 */
    storageKey?: string;
    /** 分隔条形态：ghost=IDE 1px 分隔线（默认），bar=实条小棍（兼容旧版） */
    handler?: SplitLayoutHandler;
    showTabs?: boolean;
    hiddenPanelIds?: string[];
    /** 资源管理器初始宽度（px）；提供 #explorer 插槽时生效 */
    explorerWidth?: number;
    explorerMin?: number;
    explorerMax?: number;
    /** 资源管理器宽度持久化键（localStorage），不传则只在本次会话生效 */
    explorerStorageKey?: string;
    /** 缩略图列宽度（px）；提供 #minimap 插槽时生效 */
    minimapWidth?: number;
    /** 页签条是否显示「+」新建按钮（点击抛 tab-add） */
    tabAddable?: boolean;
  }>(),
  {
    initialLayout: null,
    storageKey: undefined,
    handler: 'ghost',
    showTabs: true,
    hiddenPanelIds: () => [],
    explorerWidth: 248,
    explorerMin: 168,
    explorerMax: 420,
    explorerStorageKey: undefined,
    minimapWidth: 72,
    tabAddable: false,
  },
);

const emit = defineEmits<{
  /** 布局树变化（拖拽分隔条 / 移动页签 / 拆分面板） */
  (e: 'change', layout: SplitNode): void;
  /** 页签条「+」按钮点击，参数是所在面板 id */
  (e: 'tab-add', panelId: string): void;
}>();

const slots = useSlots();

/**
 * 面板内容宿主：把 reactive-layout 注入的 `activeTab` 转交给父组件的作用域插槽。
 */
const PanelHost = defineComponent({
  name: 'ReSplitLayoutPanelHost',
  props: {
    activeTab: { type: Object as PropType<PanelTab>, required: true },
    panel: { type: Object as PropType<PanelNode>, required: true },
  },
  setup(hostProps) {
    return () => {
      const slot = (slots as Record<string, unknown>).panel as
        | ((arg: { activeTab: PanelTab; panel: unknown }) => unknown)
        | undefined;
      return slot ? slot({ activeTab: hostProps.activeTab, panel: hostProps.panel }) : null;
    };
  },
});

/** 页签图标宿主（#tab-icon="{ tab }"）；不提供该插槽时不注入，LayoutPanel 走内置图标回退 */
const TabIconHost: Component | null = slots['tab-icon']
  ? defineComponent({
      name: 'ReSplitLayoutTabIconHost',
      props: { tab: { type: Object as PropType<PanelTab>, required: true } },
      setup(hostProps) {
        return () => {
          const slot = slots['tab-icon'] as ((arg: { tab: PanelTab }) => unknown) | undefined;
          return slot ? slot({ tab: hostProps.tab }) : null;
        };
      },
    })
  : null;

/** 页签条右侧动作宿主（#tab-actions="{ panel, activeTab }"） */
const TabActionsHost: Component | null = slots['tab-actions']
  ? defineComponent({
      name: 'ReSplitLayoutTabActionsHost',
      props: {
        panel: { type: Object as PropType<PanelNode>, required: true },
        activeTab: { type: Object as PropType<PanelTab | undefined>, default: undefined },
      },
      setup(hostProps) {
        return () => {
          const slot = slots['tab-actions'] as
            | ((arg: { panel: PanelNode; activeTab: PanelTab | undefined }) => unknown)
            | undefined;
          return slot ? slot({ panel: hostProps.panel, activeTab: hostProps.activeTab }) : null;
        };
      },
    })
  : null;

/** 缩略图宿主（#minimap="{ panel, activeTab }"） */
const MinimapHost: Component | null = slots.minimap
  ? defineComponent({
      name: 'ReSplitLayoutMinimapHost',
      props: {
        panel: { type: Object as PropType<PanelNode>, required: true },
        activeTab: { type: Object as PropType<PanelTab | undefined>, default: undefined },
      },
      setup(hostProps) {
        return () => {
          const slot = slots.minimap as
            | ((arg: { panel: PanelNode; activeTab: PanelTab | undefined }) => unknown)
            | undefined;
          return slot ? slot({ panel: hostProps.panel, activeTab: hostProps.activeTab }) : null;
        };
      },
    })
  : null;

/**
 * 深拷贝布局树（useLayout 会原地改 `split.sizes`，必须与调用方传进来的默认布局隔离）。
 */
function cloneLayout(node: SplitNode): SplitNode {
  return JSON.parse(JSON.stringify(node)) as SplitNode;
}

/** 出厂默认布局的独立快照：保证「重置布局」永远回到组件声明时的默认值 */
const pristineDefaultLayout = cloneLayout(props.defaultLayout);

const {
  layout,
  moveTab,
  removeTab,
  addTab,
  addTabToPanel,
  splitPanel,
  movePanel,
  updateSizesForSplit,
  findPanelById,
} = useLayout({
  defaultLayout: cloneLayout(props.initialLayout || props.defaultLayout),
  storageKey: props.storageKey,
});

/** 灌入服务端布局期间不向外抛 change，避免把刚读到的布局又原样存一遍 */
let hydrating = false;

/** 恢复到「出厂默认」布局 */
function resetLayout() {
  layout.value = cloneLayout(pristineDefaultLayout);
}

/* ---------- 资源管理器宽度（可拖拽 + localStorage 记忆） ---------- */
function clampExplorer(value: number): number {
  return Math.min(props.explorerMax, Math.max(props.explorerMin, Math.round(value)));
}

function readExplorerWidth(): number {
  if (typeof window !== 'undefined' && props.explorerStorageKey) {
    try {
      const raw = Number(userLocalStorage.getItem(props.explorerStorageKey));
      if (Number.isFinite(raw) && raw > 0) return clampExplorer(raw);
    } catch {
      // 隐私模式 / 存储被禁用：回落默认宽度
    }
  }
  return clampExplorer(props.explorerWidth);
}

const explorerSize = ref<number>(readExplorerWidth());

function onExplorerResize(delta: number) {
  explorerSize.value = clampExplorer(explorerSize.value + delta);
}

function persistExplorerSize() {
  if (typeof window === 'undefined' || !props.explorerStorageKey) return;
  try {
    userLocalStorage.setItem(props.explorerStorageKey, String(explorerSize.value));
  } catch {
    // 忽略存储失败
  }
}

const hasExplorer = computed(() => !!slots.explorer);

provide('moveTab', moveTab);
provide('closeTab', (tabId: string) => removeTab(tabId));
provide('splitPanel', splitPanel);
provide('movePanel', movePanel);
provide('updateSizesForSplit', updateSizesForSplit);
provide('layoutPanelContent', PanelHost);
if (TabIconHost) provide('layoutTabIcon', TabIconHost);
if (TabActionsHost) provide('layoutTabActions', TabActionsHost);
if (MinimapHost) provide('layoutMinimap', MinimapHost);
if (props.tabAddable) {
  provide('layoutTabAdd', (panelId: string) => emit('tab-add', panelId));
}
/** 分隔条形态下发给递归 SplitLayout → ResizeHandle */
provide('split-layout-handler', computed(() => props.handler));
provide('split-layout-show-tabs', computed(() => props.showTabs));
provide('split-layout-hidden-panels', computed(() => props.hiddenPanelIds));
provide('split-layout-minimap-width', computed(() => props.minimapWidth));

// 服务端布局是异步拿到的：到货后整体替换；只在结构合法时采纳，避免坏数据把页面打空
watch(
  () => props.initialLayout,
  (next) => {
    if (next && next.type === 'split' && Array.isArray(next.children) && next.children.length > 0) {
      hydrating = true;
      layout.value = cloneLayout(next);
      Promise.resolve().then(() => { hydrating = false; });
    }
  },
);

watch(
  layout,
  (next) => {
    if (!hydrating && next && next.type === 'split') {
      emit('change', next);
    }
  },
  { deep: true },
);

defineExpose({
  /** 当前布局树（只读使用） */
  layout,
  /** 直接替换整棵布局树（首次拿到上下文主机、需要从空布局铺成单会话时用） */
  setLayout(next: SplitNode) {
    layout.value = cloneLayout(next);
  },
  /** 恢复到默认布局 */
  resetLayout,
  /** 在指定页签所在面板追加页签 */
  addTab,
  /** 在指定面板末尾追加页签（不要求面板里已有页签） */
  addTabToPanel,
  /** 移除页签 */
  removeTab,
  /** 把页签拆到目标面板的左侧 / 右侧 / 上方 / 下方（VS Code 式分屏） */
  splitPanel,
  /** 按 id 查找面板 */
  findPanelById,
});
</script>

<template>
  <div class="re-split-layout" :class="`re-split-layout--handler-${handler}`">
    <!-- 顶部标题栏（IDE 式：与工作区同底色，仅一条 1px 分隔线） -->
    <header v-if="$slots.titlebar" class="re-split-layout__titlebar">
      <slot name="titlebar" />
    </header>

    <div class="re-split-layout__body">
      <!-- 左侧资源管理器（可选）：宽度可拖拽，1px 分隔线 -->
      <aside
        v-if="hasExplorer"
        class="re-split-layout__explorer"
        :style="{ width: `${explorerSize}px` }"
      >
        <slot name="explorer" />
      </aside>
      <ResizeHandle
        v-if="hasExplorer"
        direction="horizontal"
        variant="ghost"
        class="re-split-layout__explorer-sash"
        @resize="onExplorerResize"
        @resize-end="persistExplorerSize"
      />

      <!-- 多面板分栏区 -->
      <div class="re-split-layout__workbench">
        <SplitLayout :node="layout" />
      </div>
    </div>

    <!-- 底部状态栏（IDE 式：与画布同用 el-card 底色，仅以 1px 分隔线划界，不再灰底） -->
    <footer v-if="$slots.statusbar" class="re-split-layout__statusbar">
      <slot name="statusbar" />
    </footer>
  </div>
</template>

<style scoped>
.re-split-layout {
  /* 颜色全部取全局 --ws-* 工作区令牌（tokens.css：--ws-card #fbfbfc / --ws-frame #e9ebef /
     --ws-tab-fill #e6ecf8 / --ws-separator …，暗色主题有同名覆盖）；此处只在令牌缺失时
     用 var() 第二参数回落 koi 中性色，不重新声明令牌本身。 */
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  /* 2026-12-21 九轮：分栏布局根统一按 koi 圆角收口（底部状态栏底角由 overflow:hidden 裁圆） */
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  color: var(--ws-text, var(--text-primary));
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 顶栏 ---------- */
.re-split-layout__titlebar {
  display: flex;
  align-items: center;
  flex: none;
  gap: 8px;
  height: 36px;
  min-width: 0;
  padding: 0 8px 0 12px;
  box-sizing: border-box;
  background: var(--el-card-bg-color, var(--ws-card));
  border-bottom: 1px solid var(--ws-border);
}

/* ---------- 主体：资源管理器 | 分栏区 ---------- */
.re-split-layout__body {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.re-split-layout__explorer {
  display: flex;
  flex-direction: column;
  flex: none;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-split-layout__explorer-sash {
  align-self: stretch;
}

.re-split-layout__workbench {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 状态栏 ---------- */
.re-split-layout__statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 12px;
  height: 26px;
  min-width: 0;
  padding: 0 12px;
  box-sizing: border-box;
  overflow: hidden;
  color: var(--ws-text-muted);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  /* 2026-12-21：状态栏改与画布同用 el-card 底色（--el-card-bg-color），不再用 --ws-frame 灰底；顶部 1px 分隔线划界 */
  border-top: 1px solid var(--ws-separator, var(--border-default));
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 面板与页签的最终外观（LayoutPanel 内部样式之上只做统一微调） ---------- */
.re-split-layout :deep(.layout-panel) {
  border-radius: 0;
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-split-layout :deep(.panel-content) {
  background: var(--el-card-bg-color, var(--ws-card));
}

.re-split-layout :deep(.resize-handle.vertical) {
  height: 5px;
}

.re-split-layout :deep(.resize-handle.horizontal) {
  width: 5px;
}

/* bar 形态（兼容旧版）：悬停 / 拖拽整条变品牌色；ghost 形态的分隔线在 ResizeHandle 内联样式里 */
.re-split-layout--handler-bar :deep(.resize-handle:hover),
.re-split-layout--handler-bar :deep(.resize-handle.active) {
  background: var(--ws-accent, var(--brand-500));
}
</style>
