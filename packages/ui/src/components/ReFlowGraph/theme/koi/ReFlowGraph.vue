<script setup lang="ts">
/**
 * ReFlowGraph koi 主题 —— 设计器的视图形态
 *
 * 默认（未传 `layouts`）：把 editable 翻译成 readonly / showPalette，事件与实例方法透传给 default 外壳。
 * 视图模式（传入 `layouts`，如数据湖服务编排）：右上角渲染统一的布局切换器（**含 ReFlowGraph 原生
 * `flow` 内核视图** + 星轨 / 蓝图 / 水闸 舞台布局），切换器属于组件属性，宿主 `v-model:layout` 即可。
 */
import { computed, ref } from "vue";
import type { Component } from "vue";
import FlowShell from "../default/ReFlowGraph.vue";
import FlowStageView from "../../internals/stage/FlowStageView.vue";
import type { FlowStageItem, FlowStageLayoutOption, FlowStageMeta, FlowStageModel, FlowStageNodeStates } from "../../internals/stage/types";
import type { FlowGraphLayout } from "../../internals/stage/types";
import { buildStageFromGraph } from "../../internals/stage/types";
import type { FlowGraphEngine, FlowGraphEngineKind } from "../../internals/engine-types";
import type {
  FlowEdge,
  FlowGraphData,
  FlowMenuItem,
  FlowNode,
  FlowNodeTypeDef,
  FlowSelection,
  FlowStructureIssue,
  FlowToolbarPosition,
  FlowToolbarVisibility,
} from "../../internals/types";

defineOptions({ name: "ReFlowGraph" });

const KNOWN_LAYOUTS: FlowGraphLayout[] = ["flow", "orbit", "blueprint", "sluice"];

const props = withDefaults(
  defineProps<{
    /** 渲染内核；运行时切换会保留当前 FlowGraphData。缺省 `baklava`。 */
    engine?: FlowGraphEngineKind;
    data?: FlowGraphData;
    nodeTypes?: FlowNodeTypeDef[];
    height?: string | number;
    width?: string | number;
    /** 按实际容器收起属性栏，X6 首载与画布缩小时适配视图；默认关闭。 */
    responsive?: boolean;
    /** 需要现场编排时打开，默认只读 */
    editable?: boolean;
    showToolbar?: boolean;
    /** 缺省随 editable：编辑常显，只读悬停显示。 */
    toolbarVisibility?: FlowToolbarVisibility;
    /** 缺省随 editable：编辑顶部，只读底部悬浮。 */
    toolbarPosition?: FlowToolbarPosition;
    startType?: string;
    endType?: string;
    propertiesTitle?: string;
    showMinimap?: boolean;
    panning?: boolean;
    zoom?: boolean;
    wheelZoomRequiresModifier?: boolean;
    nodeDraggable?: boolean;
    activeEdgeIds?: string[];
    squirrelAnimation?: boolean;
    menuItems?: FlowMenuItem[];
    nodeComponent?: Component | null;
    traceOnSelect?: boolean;
    canConnect?: (ctx: { from: FlowNode; to: FlowNode; fromPort?: string; toPort?: string }) => boolean;
    /**
     * 画布布局模式：`flow`（ReFlowGraph 原生内核视图）/ `orbit` 星轨 / `blueprint` 蓝图 / `sluice` 水闸。
     * 未知值回落 `flow`。仅在视图模式（传了 `layouts`）下参与切换。
     */
    layout?: FlowGraphLayout;
    /** 舞台布局模型（可选：传入则跳过 data→model 推导） */
    stage?: FlowStageModel | null;
    /** 舞台宿主态（data→model 推导用） */
    stageMeta?: FlowStageMeta;
    /** 舞台节点实时进度状态 */
    stageStates?: FlowStageNodeStates;
    /** 当前选中节点 id */
    stagePicked?: string | null;
    /** 可切换布局清单（含 `flow` 原生）；传入即进入视图模式并渲染统一切换器 */
    layouts?: FlowStageLayoutOption[];
    /** 是否显示布局切换器 */
    showLayoutSwitch?: boolean;
  }>(),
  {
    data: () => ({ nodes: [], edges: [] }),
    engine: "baklava",
    nodeTypes: () => [],
    height: "100%",
    width: "100%",
    responsive: false,
    editable: false,
    showToolbar: true,
    startType: "start",
    endType: "end",
    propertiesTitle: "属性",
    showMinimap: false,
    panning: true,
    zoom: true,
    wheelZoomRequiresModifier: true,
    nodeDraggable: true,
    activeEdgeIds: () => [],
    squirrelAnimation: false,
    traceOnSelect: false,
    layout: "flow",
    stage: null,
    stageMeta: () => ({}),
    stageStates: () => ({}),
    stagePicked: null,
    layouts: () => [],
    showLayoutSwitch: true,
  },
);

/** 视图模式：宿主传了 layouts → 统一外壳 + 切换器（原生 / 舞台共用一套） */
const viewMode = computed<boolean>(() => (props.layouts?.length ?? 0) > 0);
/** 归一化布局，未知值回落 flow */
const resolvedLayout = computed<FlowGraphLayout>(() => (KNOWN_LAYOUTS.includes(props.layout) ? props.layout : "flow"));
/** 切换器项 */
const switchOptions = computed<FlowStageLayoutOption[]>(() => props.layouts ?? []);
const showSwitch = computed<boolean>(() => props.showLayoutSwitch && switchOptions.value.length > 1);

/** 视图模式下统一派生的舞台模型（flow 视图的节点点击据此映射回 FlowStageItem） */
const stageModel = computed<FlowStageModel>(() => props.stage ?? buildStageFromGraph(props.data, props.nodeTypes, props.stageMeta));

const emit = defineEmits<{
  (e: "ready", engine: FlowGraphEngine): void;
  (e: "engine-error", engine: FlowGraphEngineKind, error: unknown): void;
  (e: "change", data: FlowGraphData): void;
  (e: "select", selection: FlowSelection): void;
  (e: "node-click", node: FlowNode, ev: MouseEvent): void;
  (e: "node-dblclick", node: FlowNode, ev: MouseEvent): void;
  (e: "edge-click", edge: FlowEdge, ev: MouseEvent): void;
  (e: "edge-connected", edge: FlowEdge): void;
  (e: "update:layout", layout: FlowGraphLayout): void;
  (e: "stage-node-click", item: FlowStageItem): void;
  (e: "stage-add", stage?: string): void;
}>();

const shell = ref<InstanceType<typeof FlowShell> | null>(null);
const shellData = computed(() => props.data);

/** 视图模式下 flow 原生内核视图：节点点击同时抛原生 node-click 与舞台 stage-node-click（宿主统一开抽屉） */
function onFlowNode(node: FlowNode, ev: MouseEvent): void {
  emit("node-click", node, ev);
  const item = stageModel.value.all.find((it) => it.id === node.id);
  if (item) emit("stage-node-click", item);
}

defineExpose({
  get engine(): FlowGraphEngine | null {
    return shell.value?.engine ?? null;
  },
  addNode: (type: string) => shell.value?.addNode(type) ?? null,
  check: (): FlowStructureIssue[] => shell.value?.check() ?? [],
  getData: (): FlowGraphData => shell.value?.getData() ?? { nodes: [], edges: [] },
  exportPNG: (name?: string) => shell.value?.exportPNG(name),
  focus: (id: string) => shell.value?.focus(id),
  fit: () => shell.value?.fit(),
  tidy: () => shell.value?.tidy(),
});
</script>

<template>
  <!-- 视图模式：统一外壳 + 布局切换器（含 ReFlowGraph 原生 flow 内核视图 + 星轨/蓝图/水闸） -->
  <div v-if="viewMode" class="re-flow-graph re-flow-graph--view" :class="`is-${resolvedLayout}`" :data-layout="resolvedLayout">
    <FlowShell
      v-if="resolvedLayout === 'flow'"
      ref="shell"
      :engine="engine"
      :data="shellData"
      :node-types="nodeTypes"
      :height="height"
      :width="width"
      :responsive="responsive"
      :show-toolbar="showToolbar"
      :toolbar-visibility="toolbarVisibility"
      :toolbar-position="toolbarPosition"
      :show-palette="editable"
      :show-properties="editable"
      :readonly="!editable"
      :start-type="startType"
      :end-type="endType"
      :properties-title="propertiesTitle"
      :show-minimap="showMinimap"
      :panning="panning"
      :zoom="zoom"
      :wheel-zoom-requires-modifier="wheelZoomRequiresModifier"
      :node-draggable="nodeDraggable"
      :active-edge-ids="activeEdgeIds"
      :squirrel-animation="squirrelAnimation"
      :trace-on-select="traceOnSelect"
      :can-connect="canConnect"
      :menu-items="menuItems"
      :node-component="nodeComponent"
      @ready="(e: FlowGraphEngine) => emit('ready', e)"
      @engine-error="(kind: FlowGraphEngineKind, error: unknown) => emit('engine-error', kind, error)"
      @change="(d: FlowGraphData) => emit('change', d)"
      @select="(s: FlowSelection) => emit('select', s)"
      @node-click="onFlowNode"
      @node-dblclick="(n: FlowNode, ev: MouseEvent) => emit('node-dblclick', n, ev)"
      @edge-click="(e: FlowEdge, ev: MouseEvent) => emit('edge-click', e, ev)"
      @edge-connected="(e: FlowEdge) => emit('edge-connected', e)"
    >
      <template #properties="slotProps"><slot name="properties" v-bind="slotProps" /></template>
      <template #toolbar="slotProps"><slot name="toolbar" v-bind="slotProps" /></template>
      <template #properties-footer="slotProps"><slot name="properties-footer" v-bind="slotProps" /></template>
    </FlowShell>
    <FlowStageView
      v-else
      :data="data"
      :node-types="nodeTypes"
      :meta="stageMeta"
      :stage="stage"
      :layout="resolvedLayout"
      :states="stageStates"
      :picked-id="stagePicked"
      :show-layout-switch="false"
      @node-click="(item: FlowStageItem) => emit('stage-node-click', item)"
      @add="(s?: string) => emit('stage-add', s)"
    />
    <div v-if="showSwitch" class="rf-switch" role="tablist" aria-label="ReFlowGraph 布局方式">
      <button
        v-for="item in switchOptions"
        :key="item.key"
        type="button"
        role="tab"
        class="rf-switch__btn"
        :class="{ 'is-on': resolvedLayout === item.key }"
        :aria-selected="resolvedLayout === item.key"
        :title="`${item.label}${item.en ? ' · ' + item.en : ''} — ${item.hint || ''}`"
        @click="emit('update:layout', item.key)"
      >
        <b>{{ item.label }}</b><em v-if="item.en">{{ item.en }}</em>
      </button>
    </div>
  </div>

  <!-- 默认设计器模式（未传 layouts）：与改动前完全一致 -->
  <FlowShell
    v-else
    ref="shell"
    :engine="engine"
    :data="shellData"
    :node-types="nodeTypes"
    :height="height"
    :width="width"
    :responsive="responsive"
    :show-toolbar="showToolbar"
    :toolbar-visibility="toolbarVisibility"
    :toolbar-position="toolbarPosition"
    :show-palette="editable"
    :show-properties="editable"
    :readonly="!editable"
    :start-type="startType"
    :end-type="endType"
    :properties-title="propertiesTitle"
    :show-minimap="showMinimap"
    :panning="panning"
    :zoom="zoom"
    :wheel-zoom-requires-modifier="wheelZoomRequiresModifier"
    :node-draggable="nodeDraggable"
    :active-edge-ids="activeEdgeIds"
    :squirrel-animation="squirrelAnimation"
    :trace-on-select="traceOnSelect"
    :can-connect="canConnect"
    :menu-items="menuItems"
    :node-component="nodeComponent"
    @ready="(e: FlowGraphEngine) => emit('ready', e)"
    @engine-error="(kind: FlowGraphEngineKind, error: unknown) => emit('engine-error', kind, error)"
    @change="(d: FlowGraphData) => emit('change', d)"
    @select="(s: FlowSelection) => emit('select', s)"
    @node-click="(n: FlowNode, ev: MouseEvent) => emit('node-click', n, ev)"
    @node-dblclick="(n: FlowNode, ev: MouseEvent) => emit('node-dblclick', n, ev)"
    @edge-click="(e: FlowEdge, ev: MouseEvent) => emit('edge-click', e, ev)"
    @edge-connected="(e: FlowEdge) => emit('edge-connected', e)"
  >
    <template #properties="slotProps">
      <slot name="properties" v-bind="slotProps" />
    </template>
    <template #toolbar="slotProps">
      <slot name="toolbar" v-bind="slotProps" />
    </template>
    <!-- 面板底栏概览：外壳提供 properties-footer，这里必须跟着转发，
         否则 koi 主题下宿主传进来的概览内容会被丢弃、只剩外壳的兜底计数。 -->
    <template #properties-footer="slotProps">
      <slot name="properties-footer" v-bind="slotProps" />
    </template>
  </FlowShell>
</template>

<style scoped>
.re-flow-graph--view { position: relative; width: 100%; height: 100%; overflow: hidden; }
/* 统一布局切换器（视图模式，含原生 flow） */
.rf-switch {
  position: absolute; right: 10px; top: 10px; z-index: 5;
  display: inline-flex; align-items: center; gap: 2px; padding: 3px;
  border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-default);
  box-shadow: var(--shadow-md);
}
.rf-switch__btn {
  display: inline-flex; align-items: center; gap: 4px;
  height: 26px; padding: 0 10px; border: 0; border-radius: 999px;
  background: transparent; color: var(--text-secondary);
  font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap;
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.rf-switch__btn b { font-weight: 700; }
.rf-switch__btn em { font-style: normal; font-family: var(--font-family-mono); font-size: 9px; letter-spacing: 0.04em; opacity: 0.62; }
.rf-switch__btn:hover { background: var(--bg-hover); color: var(--text-primary); }
.rf-switch__btn.is-on { background: var(--brand-500); color: var(--text-inverse); box-shadow: var(--shadow-brand); }
.rf-switch__btn.is-on em { opacity: 0.85; }
@media (prefers-reduced-motion: reduce) { .rf-switch__btn { transition: none; } }
</style>
