<script setup lang="ts">
/**
 * 策略变更回放图：把审计流水（新→旧）按时间序拼成 ReFlowGraph 事件链。
 *
 * 节点 = 一次变更（模块 + 键 + 动作），边 = 时间相邻。最新一条在最右，
 * 点节点即定位到对应审计行（父组件据此高亮）。图只读，不写回任何配置。
 */
import { computed } from "vue";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import type { FlowGraphData, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import type { PolicyCenterAuditEntry } from "../../../../api/systemApi";

const props = defineProps<{
  /** 审计条目（新→旧，与后端 /audit 返回同序） */
  entries: PolicyCenterAuditEntry[];
  /** 当前回放步（0 = 最新；负数往更旧走） */
  step: number;
}>();

const emit = defineEmits<{ (e: "select", at: string): void }>();

/** 回放图节点类型目录（ReFlowGraph 只渲染登记过的 type） */
export const replayNodeTypes: FlowNodeTypeDef[] = [
  { type: "change", label: "变更" },
  { type: "latest", label: "当前步" },
];

const COLUMN_GAP = 280;
const ROW_GAP = 110;

/** 时间序（旧→新）后的图数据：最旧在左、最新在右 */
const graph = computed<FlowGraphData>(() => {
  const ordered = [...props.entries].reverse();
  const nodes = ordered.map((entry, index) => ({
    id: `audit-${index}`,
    type: index === ordered.length - 1 ? "latest" : "change",
    label: `${entry.module}.${entry.configKey} · ${entry.action}`,
    x: index * COLUMN_GAP,
    y: 0,
  }));
  const edges = ordered.slice(1).map((_, index) => ({
    id: `edge-${index}`,
    source: `audit-${index}`,
    target: `audit-${index + 1}`,
  }));
  return { nodes, edges };
});

/** 当前步的边（回放高亮：从当前步指向下一步） */
const activeEdgeIds = computed(() => {
  const orderedLength = props.entries.length;
  const idx = orderedLength - 1 + props.step;
  if (idx < 0 || idx >= orderedLength - 1) return [];
  return [`edge-${idx}`];
});

function handleNodeClick(node: { id?: string }) {
  const id = String(node?.id ?? "");
  const match = /^audit-(\d+)$/.exec(id);
  if (!match) return;
  const ordered = [...props.entries].reverse();
  const entry = ordered[Number(match[1])];
  if (entry) emit("select", entry.at);
}
</script>

<template>
  <div class="preplay">
    <ReFlowGraph
      :data="graph"
      :node-types="replayNodeTypes"
      :active-edge-ids="activeEdgeIds"
      engine="svg"
      height="180px"
      @node-click="handleNodeClick"
    />
  </div>
</template>

<style scoped lang="scss">
.preplay {
  width: 100%;
}
</style>
