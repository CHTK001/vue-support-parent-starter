<script setup lang="ts">
/**
 * 数据湖编排画布壳：把 ReFlowGraph 原生契约（data + nodeTypes + meta）接给组件的 `layout` 舞台模式。
 *
 * 星轨 / 蓝图 / 水闸 三种布局、内置布局切换器、实时进度着色、节点点击与添加，全部由
 * ReFlowGraph 的 koi 视图主题承载；本壳只做宿主数据到 ReFlowGraph 原生属性的薄接线，
 * 保持对 ServiceStudioView 的既有接口（data / nodeTypes / meta / layout / states / pickedId + 事件）。
 */
import type { FlowGraphData, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import { STAGE_LAYOUTS } from "../../utils/flowStage";
import type { StageItem, StageLayout, StageMeta, StageNodeStates } from "../../utils/flowStage";

const props = withDefaults(
  defineProps<{
    /** ReFlowGraph 原生图数据 */
    data: FlowGraphData;
    /** ReFlowGraph 原生节点类型目录 */
    nodeTypes: FlowNodeTypeDef[];
    /** 舞台宿主态（运行 / 标识 / 水位 / 注册与启用） */
    meta: StageMeta;
    layout?: StageLayout;
    states?: StageNodeStates;
    pickedId?: string | null;
    showLayoutSwitch?: boolean;
  }>(),
  { layout: "orbit", states: () => ({}), pickedId: null, showLayoutSwitch: false },
);
const emit = defineEmits<{
  (e: "node-click", item: StageItem): void;
  (e: "add", stage?: string): void;
  (e: "update:layout", layout: StageLayout): void;
}>();
</script>

<template>
  <div class="dl-reflow-layout" :class="`is-${layout}`" :data-layout="layout">
    <ReFlowGraph
      :layout="layout"
      :data="data"
      :node-types="nodeTypes"
      :stage-meta="meta"
      :stage-states="states"
      :stage-picked="pickedId"
      :layouts="STAGE_LAYOUTS"
      :show-layout-switch="showLayoutSwitch"
      engine="svg"
      :editable="false"
      :show-toolbar="false"
      :show-minimap="false"
      @update:layout="(k: StageLayout) => emit('update:layout', k)"
      @stage-node-click="(item: StageItem) => emit('node-click', item)"
      @stage-add="(stage?: string) => emit('add', stage)"
    />
  </div>
</template>

<style scoped>
.dl-reflow-layout { position: absolute; inset: 0; overflow: hidden; border-radius: var(--radius-xl); }
</style>

