<script setup lang="ts">
/**
 * 服务实时脉搏（ReFlowGraph）：驾驶舱、服务管理卡片、服务配置三处共用。
 *
 * 图结构：采集器 → 管线处理段（逐处理器子进程 / 直通）→ Sink → 订阅客户端；
 * `active` 为真（服务计数较上一帧增长）时点亮最多 3 条下游连线，由 ReFlowGraph
 * 的 active-edge 流动动画表达「正在出湖」。紧凑模式每列只展示最活跃的 3 个节点。
 */
import { computed } from "vue";
import type { FlowNode } from "@repo/ui/re-flow-graph";
import DlFlowGraph from "./DlFlowGraph.vue";
import { buildServiceGraph, dlNodeTypes, topActiveEdgeIds } from "../utils/serviceGraph";
import type { DatalakeSink, DlService, DlSubscription } from "../types/datalake";

const props = withDefaults(defineProps<{
  service: DlService;
  dsl?: string;
  subscribers?: DlSubscription[];
  sinks?: DatalakeSink[];
  /** 计数较上一帧增长：点亮活动连线动画 */
  active?: boolean;
  height?: string;
  compact?: boolean;
  fit?: boolean;
  maxPerColumn?: number;
}>(), {
  subscribers: () => [],
  sinks: () => [],
  active: false,
  height: "190px",
  compact: true,
  fit: true,
  maxPerColumn: 3,
});

const emit = defineEmits<{ (e: "node-click", node: FlowNode, ev: MouseEvent): void }>();

const built = computed(() => buildServiceGraph(props.service, props.dsl, props.subscribers, props.sinks, {
  compact: props.compact,
  maxPerColumn: props.maxPerColumn,
}));
const activeEdges = computed(() => (props.active ? topActiveEdgeIds(built.value.data, 3) : []));
</script>

<template>
  <div class="dl-pulse" :data-hidden="built.hidden">
    <DlFlowGraph
      :data="built.data"
      :node-types="dlNodeTypes"
      :height="height"
      :active-edge-ids="activeEdges"
      :fit="fit"
      @node-click="(node: FlowNode, ev: MouseEvent) => emit('node-click', node, ev)"
    />
  </div>
</template>

<style scoped>
.dl-pulse { min-width: 0; }
</style>
