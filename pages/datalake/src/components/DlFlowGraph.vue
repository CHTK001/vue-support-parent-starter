<script setup lang="ts">
/**
 * 数据湖图外壳：只读展示（总览卡片 / 编排展开 / 服务配置）。
 *
 * 坐标已在 `serviceGraph` 里按列手排好间距，问题出在 ReFlowGraph 自己的 fit：
 * 它按内容包围盒同比缩放并封顶 1.2，长链（8 列）在 1200px 宽容器里只剩约
 * 0.33 倍率，连线横段被箭头和端口圆吞掉，节点间距越大反而越小。
 *
 * 这里的收敛顺序是：
 *   1) 先让引擎 `fit()` 看全图，读一次实际缩放；
 *   2) 若缩放低于 0.6（标签会糊），按 0.6 反推需要横向滚动的宽度并放大外壳；
 *   3) 再次 `resetZoom()` 以 1:1 居中(first node x=0 锚到左边)，让用户横向滚动查看。
 *
 * 没有改 ReFlowGraph 本体：fit 语义是给通用画布的，那里改会波及所有宿主。
 * 本外壳只吃它公开的 `ready` 事件拿到的引擎句柄。
 */
import { computed, nextTick, ref, watch } from "vue";
import type { FlowGraphEngine, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import ReFlowGraph from "@repo/ui/re-flow-graph";

const props = withDefaults(defineProps<{
  data: FlowGraphData;
  nodeTypes: FlowNodeTypeDef[];
  height?: string;
  activeEdgeIds?: string[];
  embedded?: boolean;
  /** 紧凑模式：直接 fit 到容器宽度，不按 0.6 倍率撑出横向滚动条（卡片脉搏用） */
  fit?: boolean;
}>(), { height: "230px", activeEdgeIds: () => [], embedded: false, fit: false });

const emit = defineEmits<{ (e: "node-click", node: FlowNode, ev: MouseEvent): void }>();

const MIN_READABLE_SCALE = 0.6;
const refEl = ref<HTMLElement | null>(null);
const engine = ref<FlowGraphEngine | null>(null);
const wrapWidth = ref<number | undefined>(undefined);
/** 引擎出图前（@ready 未到）的骨架显隐：避免异步主题 chunk 水合期留下裸空框 */
const graphReady = ref(false);

/** 按 1440 视口估算的内容宽：fit 后的缩放反推；拿不到引擎时回落到节点坐标直接算。 */
function requiredWidth(): number {
  const nodes = props.data.nodes;
  if (!nodes.length) return 0;
  const maxX = Math.max(...nodes.map((n) => n.x));
  const minX = Math.min(...nodes.map((n) => n.x));
  const span = maxX - minX;
  const nodeW = 216;
  return Math.ceil(span + nodeW);
}

function applyView(): void {
  const eng = engine.value;
  const host = refEl.value;
  if (!eng || !host) return;
  // 紧凑脉搏：只让引擎按容器宽度铺满，不额外撑宽外壳
  if (props.fit) {
    wrapWidth.value = undefined;
    eng.fitCenter();
    return;
  }
  // 先看全图一次，量出 fit 实际给的倍率。
  eng.fitCenter();
  const scale = eng.getScale();
  if (scale >= MIN_READABLE_SCALE) {
    wrapWidth.value = undefined;
    return;
  }
  const containerW = host.clientWidth;
  const contentW = requiredWidth();
  if (!containerW || !contentW) return;
  // 按最小可读缩放反推：需要多宽的容器才能让节点以 0.6 倍率不重叠。
  // 关键是同步改宽并等下一帧量宽结果回来后立刻 resetZoom，否则会沿用
  // fit 的 0.33 倍率（resetZoom 把 scale 锁回 1， пан 锚在中心，视口左侧即节点原点）。
  wrapWidth.value = Math.ceil(contentW * MIN_READABLE_SCALE + 96);
  eng.resetZoom();
}

/**
 * 只在拓扑（节点 id/类型/坐标、连线端点）变化时重排视角：
 * SSE 每 2 秒一帧只改节点 label 文案（计数），若跟着 refit，
 * 用户横滚到长链末端会被下一帧打回左侧。
 */
const viewSignature = computed(() => {
  const data = props.data;
  const nodes = data.nodes.map((node) => `${node.id}:${node.type}:${node.x},${node.y}`).join(";");
  const edges = data.edges.map((edge) => `${edge.from}>${edge.to}`).join(";");
  return `${nodes}|${edges}`;
});

watch(viewSignature, () => { applyView(); });

const ready = (eng: FlowGraphEngine) => {
  engine.value = eng;
  graphReady.value = true;
  applyView();
};
</script>

<template>
  <div ref="refEl" class="dl-flow-wrap" :style="wrapWidth ? { width: `${wrapWidth}px` } : undefined">
    <!-- 引擎未出图前同盒骨架：异步 chunk 水合期不留裸空框（颜色走 koi 令牌，禁硬编码） -->
    <div v-if="!graphReady" class="dl-flow-skel" role="status" aria-busy="true" aria-label="编排图加载中">
      <div class="dl-flow-skel-row"><span class="dl-flow-skel-node"></span><span class="dl-flow-skel-line"></span><span class="dl-flow-skel-node"></span><span class="dl-flow-skel-line"></span><span class="dl-flow-skel-node"></span></div>
    </div>
    <ReFlowGraph
      engine="svg"
      :data="data"
      :node-types="nodeTypes"
      :active-edge-ids="activeEdgeIds"
      :editable="false"
      :show-toolbar="false"
      :show-minimap="false"
      :zoom="false"
      :height="height"
      @ready="ready"
      @node-click="(node: FlowNode, ev: MouseEvent) => emit('node-click', node, ev)"
    />
  </div>
</template>

<style scoped>
.dl-flow-wrap {
  min-width: 100%;
}
.dl-flow-skel {
  display: flex; align-items: center; min-height: 230px; padding: var(--dl-space-4, var(--space-4));
}
.dl-flow-skel-row {
  display: flex; align-items: center; gap: var(--dl-space-3, var(--space-3)); width: 100%;
}
.dl-flow-skel-node {
  width: 216px; height: 64px; flex: 0 0 auto; border-radius: var(--radius-md); background: var(--bg-fill);
  animation: dl-flow-pulse 1.1s ease-in-out infinite;
}
.dl-flow-skel-line {
  flex: 1 1 auto; height: 1px; background: var(--border-subtle);
}
@keyframes dl-flow-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dl-flow-skel-node { animation: none; } }
</style>
