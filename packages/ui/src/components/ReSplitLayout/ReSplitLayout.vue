<script setup lang="ts">
/**
 * ReSplitLayout —— 基于内联布局内核（reactive-layout，MIT）的可拖拽 / 可持久化分栏布局。
 *
 * <p>把 `useLayout` + `SplitLayout` 包装成项目内统一组件：</p>
 * <ul>
 *   <li>默认布局由 `defaultLayout` 决定；</li>
 *   <li>`initialLayout` 用于挂载后灌入服务端保存的布局（例如发布管理把布局存进
 *       `ms_server_config`，换浏览器 / 换设备也能恢复）；</li>
 *   <li>拖拽分隔条、拖动页签（拆分成新列）后通过 `change` 事件抛出最新布局树，
 *       由业务侧决定存哪里；</li>
 *   <li>面板内容用 `#panel="{ activeTab, panel }"` 作用域插槽渲染，页签图标用
 *       `#tab-icon="{ tab }"`（可选）。`panel` 是所在面板节点，用于把该面板的
 *       全部页签都渲染出来（配合 `v-show` 保活，切页签不销毁连接）。</li>
 * </ul>
 *
 * <p>之所以不直接用 reactive-layout 的 `storageKey`：它只写 localStorage，
 * 满足不了「布局跟着项目走、换机器仍一致」的要求，所以持久化交给业务侧。</p>
 */
import { computed, defineComponent, provide, useSlots, watch, type PropType } from 'vue';
import { SplitLayout, useLayout, type PanelNode, type PanelTab, type SplitNode } from './vendor';

defineOptions({ name: 'ReSplitLayout', inheritAttrs: true });

/**
 * 分隔条（handler）形态：
 * - `ghost`（默认）：无中间小棍——缝隙完全透明，仍可拖拽；悬停 / 拖拽时显 1px 品牌色发丝线提示；
 * - `bar`：现状的实条小棍（`--border-subtle` 底色 5px 条，悬停 / 拖拽变品牌色）。
 * 公共类型见本目录 index.ts 的 `SplitLayoutHandler`。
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
    /** 分隔条形态：ghost=无中间小棍（透明缝隙 + 悬停发丝线，默认），bar=实条小棍（现状视觉） */
    handler?: SplitLayoutHandler;
    showTabs?: boolean;
    hiddenPanelIds?: string[];
  }>(),
  {
    initialLayout: null,
    storageKey: undefined,
    handler: 'ghost',
    showTabs: true,
    hiddenPanelIds: () => [],
  },
);

const emit = defineEmits<{
  /** 布局树变化（拖拽分隔条 / 移动页签 / 拆分面板） */
  (e: 'change', layout: SplitNode): void;
}>();

const slots = useSlots();

/**
 * 面板内容宿主：把 reactive-layout 注入的 `activeTab` 转交给父组件的作用域插槽。
 *
 * <p>reactive-layout 只接受「组件」作为面板渲染器，拿不到调用方的插槽；
 * 这里用一层极薄的宿主组件桥接，页面就不用把整块模板搬进单独组件。</p>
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

/**
 * 深拷贝布局树。
 *
 * <p>必须拷贝：useLayout 会把传入的 defaultLayout 直接当成响应式状态，
 * 拖拽分隔条时 `split.sizes = newSizes` 是**原地修改**。若直接传
 * `props.defaultLayout`，用户拖过一次之后默认布局就被改成了拖完的样子，
 * 点「重置布局」只会回到上次拖完的位置（看起来像按钮没生效）。</p>
 */
function cloneLayout(node: SplitNode): SplitNode {
  return JSON.parse(JSON.stringify(node)) as SplitNode;
}

/**
 * 出厂默认布局的独立快照。
 *
 * <p>即便 useLayout 拿到的是拷贝，也再留一份不受任何拖拽影响的原件，
 * 保证「重置布局」永远回到组件声明时的默认值。</p>
 */
const pristineDefaultLayout = cloneLayout(props.defaultLayout);

const { layout, moveTab, removeTab, addTab, splitPanel, movePanel, updateSizesForSplit, findPanelById } =
  useLayout({
    defaultLayout: cloneLayout(props.initialLayout || props.defaultLayout),
    storageKey: props.storageKey,
  });

/** 灌入服务端布局期间不向外抛 change，避免把刚读到的布局又原样存一遍 */
let hydrating = false;

/**
 * 恢复到「出厂默认」布局。
 *
 * <p>不能用 useLayout 自带的 resetLayout：它内部记的是首次挂载时的布局
 * （可能是服务端已保存的那份），点「重置布局」会回到上次保存的样子，
 * 用户会以为按钮没生效。这里直接回到 props.defaultLayout。</p>
 */
function resetLayout() {
  layout.value = cloneLayout(pristineDefaultLayout);
}

provide('moveTab', moveTab);
provide('closeTab', (tabId: string) => removeTab(tabId));
provide('splitPanel', splitPanel);
provide('movePanel', movePanel);
provide('updateSizesForSplit', updateSizesForSplit);
provide('layoutPanelContent', PanelHost);
/** 分隔条形态下发给递归 SplitLayout → ResizeHandle */
provide('split-layout-handler', computed(() => props.handler));
provide('split-layout-show-tabs', computed(() => props.showTabs));
provide('split-layout-hidden-panels', computed(() => props.hiddenPanelIds));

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
    <SplitLayout :node="layout" />
  </div>
</template>

<style scoped>
.re-split-layout {
  /* 把 reactive-layout 的深色默认变量对接到项目主题 */
  --bg: var(--bg-container, #1e1e1e);
  --bg3: var(--bg-fill, #252526);
  --border: var(--border-subtle, #333);
  --fg: var(--text-primary, #fff);
  --fg2: var(--text-primary, #ccc);
  display: flex;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  border: 0;
  background: var(--bg-fill);
}

.re-split-layout :deep(.layout-panel) {
  border-radius: 10px;
  background: var(--bg-container);
}

.re-split-layout :deep(.panel-tab-bar) {
  height: 34px;
  padding: 4px 6px;
  box-sizing: border-box;
  background: var(--bg-container);
  border-top: none;
  border-bottom: 0;
}

.re-split-layout :deep(.panel-tab) {
  background: transparent;
  border-right: none;
  border-bottom: 1px solid transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  gap: 6px;
  padding: 0 10px;
  border-radius: 6px;
}

.re-split-layout :deep(.panel-tab.active) {
  background: color-mix(in srgb, var(--brand-500) 10%, var(--bg-container));
  color: var(--text-primary);
  border-top: none;
  border-bottom: 1px solid transparent;
  box-shadow: none;
  font-weight: 500;
}

.re-split-layout :deep(.panel-content) {
  background: var(--bg-container);
}

.re-split-layout :deep(.resize-handle.vertical) {
  height: 6px;
}

.re-split-layout :deep(.resize-handle.horizontal) {
  width: 6px;
}

/* bar 形态：悬停 / 拖拽整条变品牌色；ghost 形态的悬停提示是 1px 发丝线（ResizeHandle 内联样式） */
.re-split-layout--handler-bar :deep(.resize-handle:hover),
.re-split-layout--handler-bar :deep(.resize-handle.active) {
  background: var(--brand-500, #007acc);
}
</style>
