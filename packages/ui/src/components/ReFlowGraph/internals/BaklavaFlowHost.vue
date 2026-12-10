<script setup lang="ts">
/**
 * BaklavaJS 的 Vue 宿主。
 *
 * `useBaklava()` 依赖 Vue setup 作用域，因此 ReFlowGraph 的命令式引擎适配器
 * 通过 createApp 挂载本组件，再由 onReady 拿到 view model 驱动图操作。
 */
import { computed, reactive, ref, watch } from "vue";
import { BaklavaEditor, useBaklava } from "@baklavajs/renderer-vue";
import type { Editor, IBaklavaViewModel } from "baklavajs";
import "@baklavajs/themes/dist/classic.css";
import BaklavaFlowNode from "./BaklavaFlowNode.vue";
import BaklavaFlowConnection from "./BaklavaFlowConnection.vue";
import type {
  BaklavaFlowEdge,
  BaklavaFlowEdgeFields,
  BaklavaFlowNode as BaklavaFlowNodeType,
  BaklavaFlowNodeFields,
} from "./baklava-shared";

const props = withDefaults(
  defineProps<{
    editor: Editor;
    state?: { readonly: boolean; grid: boolean; nodeDraggable: boolean };
    onReady?: (
      viewModel: IBaklavaViewModel,
      api: {
        setNodeVisual: (id: string, visual: Partial<BaklavaFlowNodeFields>) => void;
        setEdgeVisual: (id: string, visual: Partial<BaklavaFlowEdgeFields>) => void;
      },
    ) => void;
    onSelectionChange?: () => void;
    onScaleChange?: (scale: number) => void;
    onViewChange?: () => void;
    onPositionsChange?: () => void;
  }>(),
  { state: () => ({ readonly: false, grid: true, nodeDraggable: true }) },
);

const vm = useBaklava(props.editor);
const readonly = computed(() => props.state?.readonly ?? false);
const grid = computed(() => props.state?.grid ?? true);
const nodeDraggable = computed(() => !readonly.value && (props.state?.nodeDraggable ?? true));

// Baklava 的第三方节点/连线对象不是 Vue 响应式；视觉字段靠这层镜像驱动重绘。
const nodeVisuals = reactive<Record<string, Partial<BaklavaFlowNodeFields>>>({});
const edgeVisuals = reactive<Record<string, Partial<BaklavaFlowEdgeFields>>>({});
const setNodeVisual = (id: string, visual: Partial<BaklavaFlowNodeFields>) => {
  nodeVisuals[id] = { ...nodeVisuals[id], ...visual };
};
const setEdgeVisual = (id: string, visual: Partial<BaklavaFlowEdgeFields>) => {
  edgeVisuals[id] = { ...edgeVisuals[id], ...visual };
};

// ReFlowGraph 自己已有工具条/调色板/属性面板/右键菜单，Baklava 内置 UI 全部关闭。
vm.settings.toolbar.enabled = false;
vm.settings.palette.enabled = false;
vm.settings.sidebar.enabled = false;
vm.settings.contextMenu.enabled = false;
vm.settings.enableMinimap = false;
vm.settings.nodes.resizable = false;
vm.settings.nodes.defaultWidth = 216;
vm.settings.nodes.minWidth = 216;
vm.settings.nodes.maxWidth = 216;
vm.settings.useStraightConnections = false;
vm.settings.background.gridSize = 20;
vm.settings.background.gridDivision = 5;
vm.settings.panZoom.minScale = 0.05;
vm.settings.panZoom.maxScale = 10;

// 连线靠 getBoundingClientRect + getScreenCTM 重算路径：节点位移与画布缩放/平移都会
// 改变端口在 svg 用户坐标系里的位置，但都不触发节点自身的 ResizeObserver。用一个单调
// 递增的 epoch 通知每条连线重算。
const positionEpoch = ref(0);

watch(
  () => vm.displayedGraph.selectedNodes.map((node) => node.id).join("|"),
  () => props.onSelectionChange?.(),
  { flush: "post" },
);
watch(
  () => [vm.displayedGraph.scaling, vm.displayedGraph.panning.x, vm.displayedGraph.panning.y],
  ([scale]) => {
    positionEpoch.value += 1;
    props.onScaleChange?.(scale);
    props.onViewChange?.();
  },
  { flush: "post" },
);
let positionTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => vm.displayedGraph.nodes.map((node) => `${node.id}:${node.position?.x ?? 0}:${node.position?.y ?? 0}`).join("|"),
  () => {
    positionEpoch.value += 1;
    if (positionTimer) clearTimeout(positionTimer);
    positionTimer = setTimeout(() => {
      positionTimer = null;
      props.onPositionsChange?.();
    }, 180);
  },
  { flush: "post" },
);

props.onReady?.(vm, { setNodeVisual, setEdgeVisual });
</script>

<template>
  <div class="re-flow-baklava-host">
    <svg class="re-flow-baklava-host__markers" aria-hidden="true">
      <defs>
        <marker id="re-flow-baklava-arrow-normal" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="8" markerHeight="6" orient="auto">
          <path d="M0 0L8 3L0 6z" fill="var(--status-success)" />
        </marker>
        <marker id="re-flow-baklava-arrow-exception" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="8" markerHeight="6" orient="auto">
          <path d="M0 0L8 3L0 6z" fill="var(--status-error)" />
        </marker>
        <marker id="re-flow-baklava-arrow-condition" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="8" markerHeight="6" orient="auto">
          <path d="M0 0L8 3L0 6z" fill="var(--brand-500)" />
        </marker>
        <marker id="re-flow-baklava-arrow-else" viewBox="0 0 8 6" refX="7" refY="3" markerWidth="8" markerHeight="6" orient="auto">
          <path d="M0 0L8 3L0 6z" fill="var(--text-tertiary)" />
        </marker>
      </defs>
    </svg>
    <BaklavaEditor :view-model="vm">
      <template #background>
        <div v-if="grid" class="re-flow-baklava-host__grid" />
      </template>
      <template #node="{ node, selected, dragging, onSelect, onStartDrag }">
        <BaklavaFlowNode
          :node="node as BaklavaFlowNodeType"
          :selected="selected"
          :dragging="dragging"
          :draggable="nodeDraggable"
          :visual="nodeVisuals[(node as BaklavaFlowNodeType).flowId]"
          @select="onSelect($event)"
          @start-drag="onStartDrag"
        />
      </template>
      <template #connection="{ connection }">
        <BaklavaFlowConnection
          :connection="connection as BaklavaFlowEdge"
          :visual="edgeVisuals[(connection as BaklavaFlowEdge).flowId]"
          :epoch="positionEpoch"
        />
      </template>
    </BaklavaEditor>
  </div>
</template>

<style>
.re-flow-baklava-host {
  --baklava-control-color-primary: var(--brand-500);
  --baklava-control-color-error: var(--status-error);
  --baklava-control-color-background: var(--bg-fill);
  --baklava-control-color-foreground: var(--text-primary);
  --baklava-control-color-hover: var(--bg-hover);
  --baklava-control-color-active: var(--bg-active);
  --baklava-control-color-disabled-foreground: var(--text-tertiary);
  --baklava-control-border-radius: var(--radius-sm);
  --baklava-node-color-background: var(--bg-container);
  --baklava-node-color-foreground: var(--text-primary);
  --baklava-node-color-hover: color-mix(in srgb, var(--brand-500) 12%, transparent);
  --baklava-node-color-selected: var(--brand-500);
  --baklava-node-title-color-background: var(--bg-container);
  --baklava-node-title-color-foreground: var(--text-primary);
  --baklava-node-border-radius: var(--radius-lg);
  --baklava-node-interface-port-color: var(--brand-500);
  --baklava-color-connection-default: var(--status-success);
  --baklava-color-connection-allowed: var(--status-success);
  --baklava-color-connection-forbidden: var(--status-error);
  --baklava-editor-background-pattern-default: var(--bg-page);
  --baklava-editor-background-pattern-line: var(--border-subtle);
  --baklava-editor-background-pattern-black: color-mix(in srgb, var(--border-subtle) 55%, transparent);
  --baklava-context-menu-background: var(--bg-container);
  --baklava-context-menu-shadow: var(--shadow-md);
  --baklava-toolbar-background: var(--bg-container);
  --baklava-toolbar-foreground: var(--text-primary);
  --baklava-node-palette-background: var(--bg-container);
  --baklava-node-palette-foreground: var(--text-primary);
  --baklava-selectionbox-color-border: var(--brand-500);
  --baklava-selectionbox-color-background: color-mix(in srgb, var(--brand-500) 12%, transparent);
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: var(--text-primary);
}
.re-flow-baklava-host__markers {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
}
.re-flow-baklava-host__grid {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(circle, var(--border-subtle) 1px, transparent 1px);
  background-size: 20px 20px;
}
.re-flow-baklava-host .baklava-editor {
  background: var(--bg-page);
}
</style>
