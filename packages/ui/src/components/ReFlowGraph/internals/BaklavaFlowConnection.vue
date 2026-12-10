<script setup lang="ts">
/**
 * BaklavaJS 的 ReFlowGraph 连线视图。
 *
 * <p>不复用 Baklava 原生 ConnectionWrapper 的路径：它的贝塞尔控制点固定写成
 * {@code C x1+dx y1, x2-dx y2}（dx = 0.3|Δx|），末段切线恒为 +x。于是只有当目标端口
 * 恰好在目标节点左侧时才朝向正确；目标接 top / bottom / right 端口、或两个节点靠得
 * 很近时，{@code orient="auto"} 的箭头会跟着切线一起翻转，看起来就是「箭头反了」。</p>
 *
 * <p>这里自己算路径，控制点严格沿两端端口的法向伸出。末段切线因此恒为
 * {@code -targetDir}，箭头永远指向目标端口内部，与距离和方位无关。</p>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { BaklavaFlowEdge, BaklavaFlowEdgeFields } from "./baklava-shared";

const props = defineProps<{
  connection: BaklavaFlowEdge;
  visual?: Partial<BaklavaFlowEdgeFields>;
  /** 宿主在节点移动/缩放后递增，用于重算端口坐标（位移不触发 ResizeObserver）。 */
  epoch?: number;
}>();

/** 第三方连线对象不响应式，视觉字段优先取宿主维护的镜像。 */
const view = computed(() => ({ ...props.connection, ...props.visual }) as BaklavaFlowEdge);

const emit = defineEmits<{
  (e: "click", ev: MouseEvent): void;
  (e: "contextmenu", ev: MouseEvent): void;
}>();

const root = ref<SVGGElement | null>(null);
const pathD = ref("");
const labelPos = ref({ x: 0, y: 0 });

/** 一次中断后放弃接管：坐标拿不到时保持空路径，不画错线。 */
let observers: ResizeObserver[] = [];
let svgEl: SVGSVGElement | null = null;
let frame = 0;

type Point = { x: number; y: number };
type Dir = { x: number; y: number };

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 把元素视口坐标映射进连线 svg 的用户坐标系。
 *
 * <p>连线 {@code <path>} 的 {@code d} 活在 svg 的用户坐标系里，而缩放/平移发生在
 * 节点容器与 svg 之间的 transform 上。用 {@code getScreenCTM().inverse()} 把视口
 * 像素换算回用户坐标，任何缩放级别都自洽，不用手算 panning/scaling。</p>
 */
function toUserPoint(el: Element): Point | null {
  const svg = svgEl;
  if (!svg) return null;
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const r = el.getBoundingClientRect();
  const screen = new DOMPoint(r.left + r.width / 2, r.top + r.height / 2);
  const point = screen.matrixTransform(ctm.inverse());
  return { x: point.x, y: point.y };
}

/** 节点中心与端口中心在用户坐标系里的位置，用于判定端口朝向 */
function nodeAndPortPoint(nodeId: string, interfaceId: string): { node: Point; port: Point } | null {
  const nodeEl = document.getElementById(nodeId);
  const portEl = document.getElementById(interfaceId)?.querySelector<HTMLElement>(".__port");
  if (!nodeEl || !portEl) return null;
  const node = toUserPoint(nodeEl);
  const port = toUserPoint(portEl);
  if (!node || !port) return null;
  return { node, port };
}

/**
 * 端口出线方向：按端口中心落在节点矩形的哪条边判定（均在用户坐标系）。
 *
 * <p>用几何而不是端口名，是因为方向本来就由 CSS 定位决定，几何判定与真实渲染
 * 天然一致；端口名只在本组件内部的 {@code in_*}/{@code out_*} 约定里成立。</p>
 */
function portDir(node: Point, port: Point): Dir {
  const relX = port.x - node.x;
  const relY = port.y - node.y;
  // 节点宽高由用户坐标系度量不到，退化为按相对位移的主轴判定：
  if (Math.abs(relX) >= Math.abs(relY)) return { x: relX >= 0 ? 1 : -1, y: 0 };
  return { x: 0, y: relY >= 0 ? 1 : -1 };
}

/** 三次贝塞尔在 t=0.5 处的取值，用于让标签贴合曲线中点。 */
function bezierMid(p1: Point, c1: Point, c2: Point, p2: Point): Point {
  return {
    x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8,
    y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8,
  };
}

function buildPath(): void {
  const from = props.connection.from;
  const to = props.connection.to;
  const s = nodeAndPortPoint(from.nodeId, from.id);
  const t = nodeAndPortPoint(to.nodeId, to.id);
  if (!s || !t) {
    pathD.value = "";
    return;
  }
  const p1 = s.port;
  const p2 = t.port;
  const v1 = portDir(s.node, s.port);
  const v2 = portDir(t.node, t.port);
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  // 控制点长度取实际距离的一半，保证近距不过冲（不过冲 => 切线方向不翻转）；
  // 远距封顶，避免长连线被甩出一个大弧。
  const k = Math.min(Math.max(dist * 0.5, 2), 120);
  const c1 = { x: p1.x + v1.x * k, y: p1.y + v1.y * k };
  const c2 = { x: p2.x + v2.x * k, y: p2.y + v2.y * k };
  pathD.value = [
    `M ${round(p1.x)} ${round(p1.y)}`,
    `C ${round(c1.x)} ${round(c1.y)},`,
    `${round(c2.x)} ${round(c2.y)},`,
    `${round(p2.x)} ${round(p2.y)}`,
  ].join(" ");
  const mid = bezierMid(p1, c1, c2, p2);
  labelPos.value = { x: round(mid.x), y: round(mid.y - 7) };
}

/** 首帧排版未完成时 rect 可能全为 0，重试到拿到真实坐标为止。 */
function scheduleBuild(retry = 6): void {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    buildPath();
    if (retry > 0 && !pathD.value) scheduleBuild(retry - 1);
  });
}

function observeNodes(): void {
  observers.forEach((item) => item.disconnect());
  observers = [];
  if (typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() => scheduleBuild());
  [props.connection.from.nodeId, props.connection.to.nodeId].forEach((nodeId) => {
    const el = document.getElementById(nodeId);
    if (el) observer.observe(el);
  });
  observers.push(observer);
}

function refresh(): void {
  observeNodes();
  scheduleBuild();
}

/** resize 事件带 Event 参数，包一层再喂给 scheduleBuild。 */
function onResize(): void {
  scheduleBuild();
}

onMounted(async () => {
  svgEl = root.value?.ownerSVGElement ?? null;
  await nextTick();
  refresh();
  window.addEventListener("resize", onResize);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observers.forEach((item) => item.disconnect());
  observers = [];
  window.removeEventListener("resize", onResize);
});

watch(
  () => [props.connection.id, props.connection.from?.nodeId, props.connection.to?.nodeId, props.epoch],
  async () => {
    await nextTick();
    refresh();
  },
);

watch(() => view.value.flowLabel, () => scheduleBuild());
</script>

<template>
  <g
    ref="root"
    class="re-flow-baklava__edge"
    :class="[
      `is-${view.flowKind || 'normal'}`,
      {
        'is-active': view.flowActive,
        'is-dashed': view.flowTransfer === false,
        'is-muted': view.flowTrace === 'muted',
        'is-upstream': view.flowTrace === 'upstream',
        'is-downstream': view.flowTrace === 'downstream',
      },
    ]"
    :data-edge-id="view.flowId"
    @click="emit('click', $event)"
    @contextmenu="emit('contextmenu', $event)"
  >
    <path class="re-flow-baklava__edge-path" :d="pathD" />
    <text
      v-if="view.flowLabel"
      class="re-flow-baklava__edge-label"
      :x="labelPos.x"
      :y="labelPos.y"
      text-anchor="middle"
    >{{ view.flowLabel }}</text>
  </g>
</template>

<style scoped>
.re-flow-baklava__edge {
  --re-flow-edge-color: var(--status-success);
  cursor: pointer;
}
.re-flow-baklava__edge.is-exception { --re-flow-edge-color: var(--status-error); }
.re-flow-baklava__edge.is-condition { --re-flow-edge-color: var(--brand-500); }
.re-flow-baklava__edge.is-else { --re-flow-edge-color: var(--text-tertiary); }
.re-flow-baklava__edge-path {
  fill: none;
  stroke: var(--re-flow-edge-color);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: stroke;
  transition: opacity 0.2s var(--ease-out), stroke-width 0.2s var(--ease-out);
  marker-end: url(#re-flow-baklava-arrow-normal);
}
.re-flow-baklava__edge.is-exception .re-flow-baklava__edge-path { marker-end: url(#re-flow-baklava-arrow-exception); }
.re-flow-baklava__edge.is-condition .re-flow-baklava__edge-path { marker-end: url(#re-flow-baklava-arrow-condition); }
.re-flow-baklava__edge.is-else .re-flow-baklava__edge-path { marker-end: url(#re-flow-baklava-arrow-else); }
.re-flow-baklava__edge.is-dashed .re-flow-baklava__edge-path { stroke-dasharray: 6 4; }
.re-flow-baklava__edge.is-active .re-flow-baklava__edge-path {
  stroke-width: 2.2;
  stroke-dasharray: 2 6;
  animation: re-flow-baklava-edge-flow 0.9s linear infinite;
}
.re-flow-baklava__edge.is-upstream .re-flow-baklava__edge-path { stroke: var(--brand-500); opacity: 1; }
.re-flow-baklava__edge.is-downstream .re-flow-baklava__edge-path { stroke: var(--status-success); opacity: 1; }
.re-flow-baklava__edge.is-muted { opacity: 0.18; }
.re-flow-baklava__edge-label {
  fill: var(--text-secondary);
  paint-order: stroke;
  stroke: var(--bg-container);
  stroke-width: 3px;
  stroke-linejoin: round;
  font-size: 10px;
  pointer-events: none;
}
@keyframes re-flow-baklava-edge-flow { to { stroke-dashoffset: -28; } }
@media (prefers-reduced-motion: reduce) {
  .re-flow-baklava__edge.is-active .re-flow-baklava__edge-path { animation: none; }
}
</style>
