<script setup lang="ts">
/**
 * ReFlowGraph 舞台布局调度器 + 内置布局切换器
 *
 * 吃 ReFlowGraph 原生契约：`data: FlowGraphData` + `nodeTypes: FlowNodeTypeDef[]`（+ `meta` 宿主态），
 * 内部派生出与布局无关的 FlowStageModel；也允许宿主直接传预算好的 `stage`（避免二次推导）。
 * 渲染对应舞台布局，并在右上角渲染由 `layouts` 驱动的切换器（`v-model:layout`）。
 */
import { computed } from "vue";
import type { FlowGraphData, FlowNodeTypeDef } from "../types";
import type { FlowGraphLayout, FlowStageItem, FlowStageLayoutOption, FlowStageMeta, FlowStageModel, FlowStageNodeStates } from "./types";
import { buildStageFromGraph } from "./types";
import StageOrbit from "./StageOrbit.vue";
import StageBlueprint from "./StageBlueprint.vue";
import StageSluice from "./StageSluice.vue";

const props = withDefaults(
  defineProps<{
    /** 原生图数据（节点 + 连线） */
    data?: FlowGraphData | null;
    /** 原生节点类型目录（提供类型标签 / 配色 / 字形） */
    nodeTypes?: FlowNodeTypeDef[];
    /** 宿主态：运行 / 服务标识 / 水位 / Sink 注册与订阅启用 */
    meta?: FlowStageMeta;
    /** 预算好的舞台模型（传入则跳过 data→model 推导） */
    stage?: FlowStageModel | null;
    layout: FlowGraphLayout;
    states?: FlowStageNodeStates;
    pickedId?: string | null;
    /** 可切换布局清单（渲染右上角切换器；单项或空则不显示切换器） */
    layouts?: FlowStageLayoutOption[];
    /** 是否显示内置布局切换器 */
    showLayoutSwitch?: boolean;
  }>(),
  { data: null, nodeTypes: () => [], meta: () => ({}), stage: null, states: () => ({}), pickedId: null, layouts: () => [], showLayoutSwitch: true },
);
const emit = defineEmits<{
  (e: "update:layout", layout: FlowGraphLayout): void;
  (e: "node-click", item: FlowStageItem): void;
  (e: "add", stage?: string): void;
}>();

const COMPONENTS = { orbit: StageOrbit, blueprint: StageBlueprint, sluice: StageSluice } as const;
const current = computed(() => (props.layout === "blueprint" ? StageBlueprint : props.layout === "sluice" ? StageSluice : StageOrbit));
const model = computed<FlowStageModel>(() => props.stage ?? buildStageFromGraph(props.data ?? { nodes: [], edges: [] }, props.nodeTypes, props.meta));
const switchOptions = computed(() => (props.layouts ?? []).filter((o) => o.key !== "flow"));
const showSwitch = computed(() => props.showLayoutSwitch && switchOptions.value.length > 1);
</script>

<template>
  <div class="re-flow-stage" :class="`is-${layout}`" :data-layout="layout">
    <component
      :is="current"
      :model="model"
      :states="states"
      :picked-id="pickedId"
      @node-click="(item: FlowStageItem) => emit('node-click', item)"
      @add="(stage?: string) => emit('add', stage)"
    />

    <div v-if="showSwitch" class="rf-switch" role="tablist" aria-label="ReFlowGraph 布局方式">
      <button
        v-for="item in switchOptions"
        :key="item.key"
        type="button"
        role="tab"
        class="rf-switch__btn"
        :class="{ 'is-on': layout === item.key }"
        :aria-selected="layout === item.key"
        :title="`${item.label}${item.en ? ' · ' + item.en : ''} — ${item.hint || ''}`"
        @click="emit('update:layout', item.key)"
      >
        <b>{{ item.label }}</b><em v-if="item.en">{{ item.en }}</em>
      </button>
    </div>
  </div>
</template>

<style scoped>
.re-flow-stage { position: absolute; inset: 0; overflow: hidden; }
/* 内置布局切换器：胶囊分段，右上角（与只读视图操作条同侧） */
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
