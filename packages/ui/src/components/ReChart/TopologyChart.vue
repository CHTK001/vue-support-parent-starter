<template>
  <div
    ref="rootRef"
    class="re-chart-topology"
    :class="{ 'is-dark': theme === 'dark', 'is-paused': paused || motion?.enabled === false }"
    :style="{ height }"
  >
    <slot name="header" :data="data" />
    <div v-if="!data" class="re-chart-topology__empty">
      <slot name="empty">
      <span class="re-chart-topology__empty-title">暂无可展示的链路数据</span>
      <span class="re-chart-topology__empty-desc">
        数据结构须为 { nodes, edges }；来源形状不同请传入 transform 归一
      </span>
      </slot>
    </div>

    <template v-else>
      <div ref="stageRef" class="re-chart-topology__stage">
        <!-- 节点层：DOM 卡片，连线坐标全部从这里实测，故改字号/换行也不会错位 -->
        <div ref="columnsRef" class="re-chart-topology__columns">
          <section v-for="col in columns" :key="col.key" class="re-chart-topology__col">
            <div class="re-chart-topology__col-title"><slot name="column-title" :column="col">{{ col.label }}</slot></div>
            <div class="re-chart-topology__col-body">
              <div
                v-for="node in col.nodes"
                :key="node.id"
                :ref="setNodeRef(node.id)"
                :style="{ '--topology-node-color': nodeColor(node) }"
                class="re-chart-topology__node"
                :class="[`is-${node.status || 'idle'}`, { 'has-children': !!node.children?.length }]"
              >
                <slot name="node" :node="node" :collapsed="isCollapsed(node)" :toggle="() => toggleNode(node)">
                <button v-if="node.children?.length" type="button" class="re-chart-topology__group-toggle"
                  :aria-expanded="!isCollapsed(node)" :aria-label="`${isCollapsed(node) ? '展开' : '收起'}${node.label}`"
                  @click="toggleNode(node)">
                  <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
                  <span class="re-chart-topology__node-label">{{ node.label }}</span>
                  <span v-if="node.detail" class="re-chart-topology__group-detail">{{ node.detail }}</span>
                  <span v-if="node.badge" class="re-chart-topology__chip">{{ node.badge }}</span>
                  <span class="re-chart-topology__chevron" :class="{ 'is-open': !isCollapsed(node) }">⌄</span>
                </button>
                <template v-else>
                  <div class="re-chart-topology__node-head">
                    <span class="re-chart-topology__icon"><slot name="node-icon" :node="node"><span class="re-chart-topology__node-dot" /></slot></span>
                    <span class="re-chart-topology__node-label">{{ node.label }}</span>
                  </div>
                  <div v-if="node.detail" class="re-chart-topology__node-detail" :title="node.detail">{{ node.detail }}</div>
                  <div v-if="node.meta?.length || node.badge" class="re-chart-topology__node-meta">
                    <span v-if="node.badge" class="re-chart-topology__chip">{{ node.badge }}</span>
                    <span v-for="m in node.meta?.slice(0, 2)" :key="m" class="re-chart-topology__chip">{{ m }}</span>
                  </div>
                </template>
                </slot>
                <div v-if="node.statusText" class="re-chart-topology__status">{{ node.statusText }}</div>
                <div v-if="node.children?.length && !isCollapsed(node)" class="re-chart-topology__children">
                  <div v-for="child in node.children" :key="child.id" class="re-chart-topology__child" :class="`is-${child.status || 'idle'}`" :title="child.meta?.join(' · ')">
                    <slot name="child" :node="child" :parent="node">
                    <span class="re-chart-topology__node-dot" />
                    <span class="re-chart-topology__icon"><slot name="node-icon" :node="child" /></span>
                    <span class="re-chart-topology__node-label">{{ child.label }}</span>
                    <code v-if="child.detail" :title="child.detail">{{ child.detail }}</code>
                    <span v-if="child.meta?.length" class="re-chart-topology__child-meta">{{ child.meta.slice(0, 2).join(' · ') }}</span>
                    <span class="re-chart-topology__child-state">{{ child.statusText }}</span>
                    </slot>
                  </div>
                </div>
                <slot name="node-footer" :node="node" />
              </div>
            </div>
          </section>
        </div>

        <!-- 连线层与节点坐标 1:1，搬运形象不随容器拉伸。 -->
        <svg
          ref="svgRef"
          class="re-chart-topology__wires"
          :width="size.w"
          :height="size.h"
          :viewBox="`0 0 ${size.w} ${size.h}`"
          aria-hidden="true"
        >
          <g v-for="wire in wires" :key="wire.id">
            <slot name="edge" :wire="wire" :edge="wire.edge" :source="wire.source" :target="wire.target">
            <path
              class="re-chart-topology__wire"
              :style="{ '--topology-wire-color': nodeColor(wire.source) }"
              :class="[`is-${wire.status}`, { 'is-active': wire.active }]"
              :d="wire.d"
            />
            </slot>
            <path
              v-if="wire.active"
              class="re-chart-topology__wire-glow"
              :style="{ '--topology-wire-color': nodeColor(wire.source) }"
              :d="wire.d"
            />
            <text
              v-if="wire.label"
              class="re-chart-topology__wire-label"
              :x="wire.mx"
              :y="wire.my - 7"
              text-anchor="middle"
            >
              <slot name="edge-label" :wire="wire" :edge="wire.edge">{{ wire.label }}</slot>
            </text>

            <TopologyCourier v-if="wire.active && motion?.enabled !== false" :path="wire.d" :duration="duration" :begin="wire.begin" :facing="wire.facing" :source="wire.source" :target="wire.target" :edge="wire.edge" :source-color="nodeColor(wire.source)" :target-color="nodeColor(wire.target)">
              <template v-if="$slots.courier" #courier="scope"><slot name="courier" v-bind="scope" /></template>
              <template v-if="$slots.packet" #packet="scope"><slot name="packet" v-bind="scope" /></template>
            </TopologyCourier>
          </g>
        </svg>
      </div>

      <div class="re-chart-topology__legend">
        <slot name="legend" :data="data">
        <span class="re-chart-topology__legend-item">
          <span class="re-chart-topology__legend-line is-active" />在用线路
        </span>
        <span class="re-chart-topology__legend-item">
          <span class="re-chart-topology__legend-line is-idle" />备用线路
        </span>
        <span class="re-chart-topology__legend-item">
          <span class="re-chart-topology__legend-line is-limited" />受限
        </span>
        <span class="re-chart-topology__legend-item">
          <span class="re-chart-topology__legend-bird" />松鼠往返 · 数据包跟随来源色
        </span>
        </slot>
      </div>
    </template>
    <slot name="footer" :data="data" />
  </div>
</template>

<script setup lang="ts">
/**
 * 链路拓扑（ReChart type="topology"）。
 *
 * 三件事是本图的存在意义：
 *  1. **连线有动画**：在用线路是流动虚线，另有一条发光描边；
 *  2. **标出当前在用的线路**：`edges[].active` 为真即高亮，其余压暗；
 *  3. **松鼠往返搬运**：沿实测路径往返，来源色去程、目标色回程，端点停靠吐出。
 *
 * 坐标全部取「节点 DOM 实测矩形 − 容器矩形」，所以 SVG 与容器 1:1，
 * 不需要 `preserveAspectRatio="none"` 拉伸。
 * 容器尺寸变化、数据变化都会重测：ResizeObserver + 深 watch + nextTick。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import type { ReChartTopologyData, TopologyNode, TopologyEdge } from "./types";
import TopologyCourier from './topology/TopologyCourier.vue';

const props = withDefaults(
  defineProps<{
    /** 拓扑数据；null 时渲染空态 */
    data: ReChartTopologyData | null;
    /** 容器高度 */
    height?: string;
    /** 主题 */
    theme?: "light" | "dark";
    motion?: { enabled?: boolean; duration?: number };
  }>(),
  { height: "100%", theme: "light" },
);
const duration = computed(() => Math.min(30, Math.max(4, props.motion?.duration ?? 7)));
const KIND_COLORS: Record<string, string> = { client: 'var(--chart-context-tool)', app: 'var(--chart-context-tool)', router: 'var(--brand-500)', gateway: 'var(--brand-500)', provider: 'var(--chart-context-file)', model: 'var(--chart-context-skill)' };
const nodeColor = (node: TopologyNode) => {
  const palette = ['var(--chart-context-tool)', 'var(--chart-context-memory)', 'var(--chart-context-file)', 'var(--chart-context-skill)'];
  const kinds = [...new Set(props.data?.nodes.map(item => item.kind || '') ?? [])];
  const peers = props.data?.nodes.filter(item => item.kind === node.kind) ?? [];
  const peerIndex = peers.findIndex(item => item.id === node.id);
  if (!node.color && peerIndex > 0) return palette[(Math.max(0, kinds.indexOf(node.kind || '')) + peerIndex) % palette.length];
  return node.color || KIND_COLORS[node.kind || ''] || palette[Math.max(0, kinds.indexOf(node.kind || '')) % palette.length];
};

/** kind → 列标题（未命中时直接用 kind 原文） */
const COLUMN_TITLE: Record<string, string> = {
  client: "调用方",
  app: "调用方",
  gateway: "网关",
  router: "路由分组",
  proxy: "网关",
  upstream: "上游",
  provider: "供应商",
  model: "模型",
  storage: "存储",
};

interface Column {
  key: string;
  label: string;
  nodes: TopologyNode[];
}

/** 节点分列：按 kind 首次出现顺序，保证同一份数据每次渲染列序稳定 */
const columns = computed<Column[]>(() => {
  const list = props.data?.nodes ?? [];
  const buckets = new Map<string, TopologyNode[]>();
  for (const node of list) {
    const key = node.kind || "default";
    const bucket = buckets.get(key);
    if (bucket) bucket.push(node);
    else buckets.set(key, [node]);
  }
  return [...buckets.entries()].map(([key, nodes]) => ({
    key,
    label: COLUMN_TITLE[key] ?? (key === "default" ? "节点" : key),
    nodes,
  }));
});

const collapsed = reactive(new Map<string, boolean>());
const isCollapsed = (node: TopologyNode) => collapsed.get(node.id) ?? node.collapsed ?? false;
function toggleNode(node: TopologyNode) {
  collapsed.set(node.id, !isCollapsed(node));
  void measure();
}

/* ==================== 连线坐标实测 ==================== */

interface NodeBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  cx: number;
  cy: number;
}

interface Wire {
  id: string;
  d: string;
  mx: number;
  my: number;
  label?: string;
  active: boolean;
  status: string;
  dur: string;
  begin: string;
  source: TopologyNode;
  target: TopologyNode;
  edge: TopologyEdge;
  facing: number;
}

const rootRef = ref<HTMLElement | null>(null);
const svgRef = ref<SVGSVGElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const columnsRef = ref<HTMLElement | null>(null);
/** 非响应式：函数 ref 写入它不会触发重渲染，避免自激 */
const nodeEls = new Map<string, HTMLElement>();

function setNodeRef(id: string) {
  return (el: unknown) => {
    if (el instanceof HTMLElement) nodeEls.set(id, el);
    else nodeEls.delete(id);
  };
}

const size = reactive({ w: 0, h: 0 });
const wires = ref<Wire[]>([]);

async function measure() {
  await nextTick();
  const root = stageRef.value;
  if (!root) return;
  if (columnsRef.value) observer?.observe(columnsRef.value);
  const box = root.getBoundingClientRect();
  size.w = Math.max(root.clientWidth, columnsRef.value?.scrollWidth ?? 0);
  size.h = Math.max(root.clientHeight, (columnsRef.value?.scrollHeight ?? 0) + 18);

  const data = props.data;
  if (!data) {
    wires.value = [];
    return;
  }

  const posOf = (id: string): NodeBox | null => {
    const el = nodeEls.get(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const left = r.left - box.left + root.scrollLeft;
    const top = r.top - box.top + root.scrollTop;
    return {
      left,
      right: left + r.width,
      top,
      bottom: top + r.height,
      cx: left + r.width / 2,
      cy: top + r.height / 2,
    };
  };

  const portY = (id: string, direction: 'from' | 'to', edgeIndex: number, box: NodeBox) => {
    const siblings = data.edges.map((edge, index) => ({ edge, index })).filter(item => item.edge[direction] === id);
    const position = siblings.findIndex(item => item.index === edgeIndex);
    return box.cy + (position - (siblings.length - 1) / 2) * Math.min(14, Math.max(0, box.bottom - box.top - 24) / Math.max(1, siblings.length - 1));
  };
  wires.value = data.edges
    .map((edge, index): Wire | null => {
      const a = posOf(edge.from);
      const b = posOf(edge.to);
      if (!a || !b) return null;

      // 三段式走线：正向 → 左右直连；反向 → 左侧绕回；同列/重叠 → 右侧外抛
      let x0: number, y0: number, x1: number, y1: number, c1x: number, c1y: number, c2x: number, c2y: number;
      if (b.left > a.right + 4) {
        const dx = Math.max(48, (b.left - a.right) * 0.45);
        x0 = a.right; y0 = a.cy; x1 = b.left; y1 = b.cy;
        c1x = x0 + dx; c1y = y0; c2x = x1 - dx; c2y = y1;
      } else if (a.left > b.right + 4) {
        const dx = Math.max(48, (a.left - b.right) * 0.45);
        x0 = a.left; y0 = a.cy; x1 = b.right; y1 = b.cy;
        c1x = x0 - dx; c1y = y0; c2x = x1 + dx; c2y = y1;
      } else {
        const dx = 64;
        x0 = a.right; y0 = a.cy; x1 = b.right; y1 = b.cy;
        c1x = x0 + dx; c1y = y0; c2x = x1 + dx; c2y = y1;
      }
      // 多入口/出口各自使用独立端口，汇入网关时不叠成一条线。
      const startShift = portY(edge.from, 'from', index, a) - a.cy;
      const endShift = portY(edge.to, 'to', index, b) - b.cy;
      y0 += startShift; c1y += startShift;
      y1 += endShift; c2y += endShift;

      const active = edge.active === true;
      // 分散往返相位，避免多条线路同时发车。
      const dur = duration.value;
      return {
        id: `${edge.from}->${edge.to}`,
        d: `M ${round(x0)} ${round(y0)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(x1)} ${round(y1)}`,
        // 三次贝塞尔 t=0.5 的解析解，用于放线标签
        mx: round((x0 + 3 * c1x + 3 * c2x + x1) / 8),
        my: round((y0 + 3 * c1y + 3 * c2y + y1) / 8),
        label: edge.label,
        active,
        source: data.nodes.find(node => node.id === edge.from)!,
        target: data.nodes.find(node => node.id === edge.to)!,
        edge,
        facing: x1 >= x0 ? 1 : -1,
        status: edge.status ?? (active ? "active" : "idle"),
        dur: `${dur}s`,
        // 相位差只影响装饰动画，不表达后端请求时序。
        begin: `${-Number(((index * 1.1) % dur).toFixed(2))}s`,
      } satisfies Wire;
    })
    .filter((w): w is Wire => w !== null);
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}

/* ==================== 重测时机 ==================== */

let observer: ResizeObserver | null = null;
let intersection: IntersectionObserver | null = null;
let inView = true;
const paused = ref(false);
const syncPlayback = () => {
  paused.value = document.hidden || !inView;
  if (document.hidden || !inView) svgRef.value?.pauseAnimations();
  else svgRef.value?.unpauseAnimations();
};

onMounted(() => {
  void measure();
  if (typeof ResizeObserver !== "undefined" && rootRef.value) {
    observer = new ResizeObserver(() => {
      void measure();
    });
    observer.observe(rootRef.value);
    if (columnsRef.value) observer.observe(columnsRef.value);
  }
  window.addEventListener("resize", onWindowResize);
  document.addEventListener('visibilitychange', syncPlayback);
  if (typeof IntersectionObserver !== 'undefined' && rootRef.value) {
    intersection = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; syncPlayback(); });
    intersection.observe(rootRef.value);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
  window.removeEventListener("resize", onWindowResize);
  nodeEls.clear();
  intersection?.disconnect();
  document.removeEventListener('visibilitychange', syncPlayback);
});

function onWindowResize() {
  void measure();
}

watch(
  () => [props.data, props.motion],
  () => {
    void measure();
  },
  { deep: true },
);
</script>

<style scoped>
.re-chart-topology {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 260px;
  min-width: 0;
  font-size: 13px;
  color: var(--text-primary);
}

/* ---- 舞台 ---- */
.re-chart-topology__stage {
  position: relative;
  flex: 1 1 auto;
  min-height: 220px;
  padding: 6px 4px 12px;
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  overflow: auto;
}
.re-chart-topology__columns {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 58px;
  align-items: center;
  min-height: 100%;
}
.re-chart-topology__col {
  flex: 0 0 140px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: auto;
}
.re-chart-topology__col:last-child { flex: 1 1 0; }
.re-chart-topology__col-title {
  display: block;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--text-secondary);
  padding-left: 2px;
}
.re-chart-topology__col-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  justify-content: center;
  flex: 1 1 auto;
  min-height: 0;
}

/* ---- 节点卡片 ---- */
.re-chart-topology__node {
  position: relative;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  box-shadow: var(--shadow-sm);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}
.re-chart-topology__node.is-active {
  border-color: color-mix(in srgb, var(--topology-node-color) 45%, var(--border-default));
  box-shadow: var(--shadow-sm);
}
.re-chart-topology__node.is-limited {
  border-color: var(--status-warning);
}
.re-chart-topology__node.is-offline {
  opacity: 0.6;
}
.re-chart-topology__node-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.re-chart-topology__node-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary);
}
.re-chart-topology__node.is-active .re-chart-topology__node-dot {
  background: var(--topology-node-color);
  box-shadow: none;
}
.re-chart-topology__node.is-limited .re-chart-topology__node-dot {
  background: var(--status-warning);
}
.re-chart-topology__node.is-offline .re-chart-topology__node-dot {
  background: var(--status-error);
}
.re-chart-topology__node-label {
  font-weight: 600;
  font-size: 13px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-chart-topology__node-detail {
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-chart-topology__node-meta {
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.re-chart-topology__chip {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 1.6;
  color: var(--text-secondary);
  background: var(--bg-fill);
}

/* ---- 连线 ---- */
.re-chart-topology__wires {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  overflow: visible;
}
.re-chart-topology__group-toggle {
  display: flex; align-items: center; gap: 7px; width: 100%; min-height: 28px;
  padding: 0; border: 0; color: inherit; background: transparent; text-align: left; cursor: pointer;
}
.re-chart-topology__group-detail { color: var(--text-secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-chart-topology__group-toggle .re-chart-topology__chip { margin-left: auto; flex-shrink: 0; }
.re-chart-topology__chevron { flex-shrink: 0; color: var(--text-tertiary); transform: rotate(-90deg); }
.re-chart-topology__chevron.is-open { transform: rotate(0); }
.re-chart-topology__icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.re-chart-topology__status { font-size: 11px; color: var(--text-secondary); text-align: right; }
.re-chart-topology__children { display: flex; flex-direction: column; gap: 7px; margin-top: 7px; border-left: 1px solid var(--border-default); padding-left: 10px; }
.re-chart-topology__child { display: flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 10px; border: 0; border-radius: var(--radius-md); background: var(--bg-container); min-width: 0; }
.re-chart-topology__child.is-active > .re-chart-topology__node-dot { background: var(--chart-context-memory); }
.re-chart-topology__child.is-idle > .re-chart-topology__node-dot { background: var(--text-tertiary); box-shadow: none; }
.re-chart-topology__child.is-limited > .re-chart-topology__node-dot { background: var(--status-warning); box-shadow: none; }
.re-chart-topology__child.is-offline { opacity: .6; }
.re-chart-topology__child code { color: var(--text-secondary); background: var(--bg-fill); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-chart-topology__child-state { margin-left: auto; flex-shrink: 0; font-size: 11px; color: var(--text-secondary); }
.re-chart-topology__child-meta { color: var(--text-tertiary); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-chart-topology__node.has-children { padding: 4px 10px 7px; background: var(--bg-elevated); }
.re-chart-topology__col:not(:last-child) .re-chart-topology__node-head { justify-content: center; }
.re-chart-topology__col:not(:last-child) .re-chart-topology__node-detail { text-align: center; }
.re-chart-topology__col:not(:last-child) .re-chart-topology__node-meta { justify-content: center; }
@media (max-width: 700px) {
  .re-chart-topology__columns { gap: 22px; min-width: 600px; }
  .re-chart-topology__col { flex-basis: 110px; }
  .re-chart-topology__stage { overflow-x: auto; }
}
.re-chart-topology__wire {
  fill: none;
  stroke: var(--border-default);
  stroke-width: 1.6;
  stroke-linecap: round;
  opacity: 0.75;
}
.re-chart-topology__wire.is-limited {
  stroke: var(--status-warning);
}
.re-chart-topology__wire.is-offline {
  stroke: var(--status-error);
  stroke-dasharray: 2 4;
}
.re-chart-topology__wire.is-active {
  stroke: var(--topology-wire-color, var(--chart-context-memory));
  stroke-width: 1.6;
  opacity: 1;
  stroke-dasharray: 2 6;
  animation: re-chart-topology-flow 0.9s linear infinite;
}
.re-chart-topology__wire-glow {
  fill: none;
  stroke: var(--topology-wire-color, var(--chart-context-memory));
  stroke-width: 7;
  stroke-linecap: round;
  opacity: 0.12;
}
@keyframes re-chart-topology-flow {
  to {
    stroke-dashoffset: -28;
  }
}
.re-chart-topology__wire-label {
  font-size: 10px;
  fill: var(--text-secondary);
  paint-order: stroke;
  stroke: var(--bg-container);
  stroke-width: 3px;
  stroke-linejoin: round;
}

.is-paused .re-chart-topology__wire.is-active { animation-play-state: paused; }
.is-paused :deep(.topology-courier__tail),
.is-paused :deep(.topology-courier__leg),
.is-paused :deep(.topology-courier__squirrel) { animation-play-state: paused; }

/* ---- 图例 ---- */
.re-chart-topology__legend {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 11px;
  color: var(--text-secondary);
}
.re-chart-topology__legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.re-chart-topology__legend-line {
  width: 22px;
  height: 0;
  border-top: 2px solid var(--border-default);
}
.re-chart-topology__legend-line.is-active {
  border-top-style: dashed;
  border-color: var(--chart-context-memory);
}
.re-chart-topology__legend-line.is-limited {
  border-color: var(--status-warning);
}
.re-chart-topology__legend-bird {
  width: 10px;
  height: 10px;
  border-radius: 50% 50% 50% 0;
  background: var(--critter-squirrel-fur);
  transform: rotate(-45deg);
}

/* ---- 空态 ---- */
.re-chart-topology__empty {
  flex: 1;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.re-chart-topology__empty-title {
  font-size: 13px;
  color: var(--text-secondary);
}
.re-chart-topology__empty-desc {
  font-size: 11px;
  color: var(--text-secondary);
}

/* 无障碍：系统开启「减少动态效果」时只保留静态高亮 */
@media (prefers-reduced-motion: reduce) {
  .re-chart-topology__wire.is-active {
    animation: none;
  }
}
</style>
