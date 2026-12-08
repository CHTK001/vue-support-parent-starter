<template>
  <div
    ref="rootRef"
    class="re-chart-topology"
    :class="{ 'is-dark': theme === 'dark', 'is-paused': paused || motion?.enabled === false }"
    :style="{ height }"
  >
    <slot name="header" :data="data" :expand-all="expandAll" :collapse-all="collapseAll" />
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
          <section v-for="col in columns" :key="col.key" class="re-chart-topology__col" :class="{ 'has-groups': col.nodes.some(node => node.children?.length) }">
            <div class="re-chart-topology__col-title"><slot name="column-title" :column="col">{{ col.label }}</slot></div>
            <div class="re-chart-topology__col-body">
              <TopologyNodeItem v-for="node in col.nodes" :key="node.id" :node="node" :is-collapsed="isCollapsed"
                :toggle="toggleNode" :node-color="nodeColor" :register="registerNode">
                <template v-for="name in nodeSlots" :key="name" #[name]="scope"><slot :name="name" v-bind="scope" /></template>
              </TopologyNodeItem>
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
          <g v-for="wire in wires" :key="wire.id" :data-edge-from="wire.edge.from" :data-edge-to="wire.edge.to" :data-visible-from="wire.visibleFrom" :data-visible-to="wire.visibleTo">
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

            <TopologyCourier v-if="wire.active && resolvedMotion.enabled" :path="wire.d" :duration="duration" :begin="wire.begin" :facing="wire.facing" :source="wire.source" :target="wire.target" :edge="wire.edge" :source-color="nodeColor(wire.source)" :target-color="nodeColor(wire.target)" :courier-scale="resolvedMotion.courierScale" :packet-scale="resolvedMotion.packetScale" :run-duration="resolvedMotion.runDuration">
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
    <slot name="footer" :data="data" :expand-all="expandAll" :collapse-all="collapseAll" />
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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useSlots, watch } from "vue";
import type { ReChartTopologyData, TopologyNode, TopologyEdge, TopologyLayout, TopologyMotionOptions } from "./types";
import TopologyCourier from './topology/TopologyCourier.vue';
import TopologyNodeItem from './topology/TopologyNodeItem.vue';
import { resolveTopologyMotion } from './topology/motion';

const props = withDefaults(
  defineProps<{
    /** 拓扑数据；null 时渲染空态 */
    data: ReChartTopologyData | null;
    /** 容器高度 */
    height?: string;
    /** 主题 */
    theme?: "light" | "dark";
    motion?: TopologyMotionOptions;
    /** 自定义列名和顺序，与业务领域无关。 */
    layout?: TopologyLayout;
    /** 可选受控折叠状态；省略时组件自行保留折叠状态。 */
    collapsedIds?: string[];
  }>(),
  { height: "100%", theme: "light" },
);
const emit = defineEmits<{
  'update:collapsedIds': [ids: string[]];
  'collapse-change': [change: { node: TopologyNode; collapsed: boolean }];
}>();
const slots = useSlots();
const nodeSlots = computed(() => ['node', 'child', 'node-icon', 'node-footer'].filter(name => slots[name]));
const nodeIndex = computed(() => {
  const map = new Map<string, { node: TopologyNode; parent?: string }>();
  const visit = (nodes: TopologyNode[], parent?: string) => nodes.forEach(node => {
    map.set(node.id, { node, parent });
    visit(node.children ?? [], node.id);
  });
  visit(props.data?.nodes ?? []);
  return map;
});
const resolvedMotion = computed(() => resolveTopologyMotion(props.motion));
const duration = computed(() => resolvedMotion.value.duration);
const KIND_COLORS: Record<string, string> = { client: 'var(--chart-context-tool)', app: 'var(--chart-context-tool)', router: 'var(--brand-500)', gateway: 'var(--brand-500)', provider: 'var(--chart-context-file)', model: 'var(--chart-context-skill)' };
const nodeColor = (node: TopologyNode): string => {
  const parentId = nodeIndex.value.get(node.id)?.parent;
  if (!node.color && parentId) return nodeColor(nodeIndex.value.get(parentId)!.node);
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
    label: props.layout?.columns?.find(col => col.key === key)?.label ?? COLUMN_TITLE[key] ?? (key === "default" ? "节点" : key),
    nodes,
  })).sort((a, b) => {
    const order = props.layout?.columns?.map(col => col.key) ?? [];
    const rank = (key: string) => order.includes(key) ? order.indexOf(key) : order.length;
    return rank(a.key) - rank(b.key);
  });
});

const collapsed = reactive(new Map<string, boolean>());
const isCollapsed = (node: TopologyNode) => props.collapsedIds ? props.collapsedIds.includes(node.id) : collapsed.get(node.id) ?? node.collapsed ?? false;
function setCollapsed(node: TopologyNode, value: boolean) {
  if (isCollapsed(node) === value) return;
  collapsed.set(node.id, value);
  const ids = [...nodeIndex.value.values()].filter(item => item.node.children?.length && (item.node.id === node.id ? value : isCollapsed(item.node))).map(item => item.node.id);
  emit('update:collapsedIds', ids);
  emit('collapse-change', { node, collapsed: value });
  void measure();
}
function toggleNode(node: TopologyNode) {
  setCollapsed(node, !isCollapsed(node));
}
function setAll(value: boolean) {
  const groups = [...nodeIndex.value.values()].map(item => item.node).filter(node => node.children?.length);
  groups.forEach(node => {
    if (isCollapsed(node) !== value) emit('collapse-change', { node, collapsed: value });
    collapsed.set(node.id, value);
  });
  emit('update:collapsedIds', value ? groups.map(node => node.id) : []);
  void measure();
}
const expandAll = () => setAll(false);
const collapseAll = () => setAll(true);
defineExpose({ expandAll, collapseAll, toggleNode });

/** 隐藏的端点逐层投影到可见祖先；组内边收起后隐藏，不画成自环。 */
function visibleId(id: string): string | undefined {
  let entry = nodeIndex.value.get(id);
  if (!entry) return;
  let result = id;
  while (entry?.parent) {
    entry = nodeIndex.value.get(entry.parent);
    if (entry && isCollapsed(entry.node)) result = entry.node.id;
  }
  return result;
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
  visibleFrom: string;
  visibleTo: string;
}

const rootRef = ref<HTMLElement | null>(null);
const svgRef = ref<SVGSVGElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const columnsRef = ref<HTMLElement | null>(null);
/** 非响应式：函数 ref 写入它不会触发重渲染，避免自激 */
const nodeEls = new Map<string, HTMLElement>();

function registerNode(id: string, el: unknown) {
  const previous = nodeEls.get(id);
  if (previous === el) return;
  if (previous) observer?.unobserve(previous);
  if (el instanceof HTMLElement) { nodeEls.set(id, el); observer?.observe(el); }
  else nodeEls.delete(id);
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
    const opposite = direction === 'from' ? 'to' : 'from';
    // 端口跟随对端的垂直顺序，避免接口 edges 顺序不同导致扇出交叉。
    const siblings = data.edges.map((edge, index) => ({ edge, index }))
      .filter(item => visibleId(item.edge[direction]) === id && visibleId(item.edge.from) !== visibleId(item.edge.to))
      .sort((a, b) => (posOf(visibleId(a.edge[opposite]) ?? '')?.cy ?? 0) - (posOf(visibleId(b.edge[opposite]) ?? '')?.cy ?? 0) || a.index - b.index);
    const position = siblings.findIndex(item => item.index === edgeIndex);
    return box.cy + (position - (siblings.length - 1) / 2) * Math.min(14, Math.max(0, box.bottom - box.top - 24) / Math.max(1, siblings.length - 1));
  };
  wires.value = data.edges
    .map((edge, index): Wire | null => {
      const visibleFrom = visibleId(edge.from);
      const visibleTo = visibleId(edge.to);
      if (!visibleFrom || !visibleTo || visibleFrom === visibleTo) return null;
      const a = posOf(visibleFrom);
      const b = posOf(visibleTo);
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
      const startShift = portY(visibleFrom, 'from', index, a) - a.cy;
      const endShift = portY(visibleTo, 'to', index, b) - b.cy;
      y0 += startShift; c1y += startShift;
      y1 += endShift; c2y += endShift;

      const path = `M ${round(x0)} ${round(y0)} C ${round(c1x)} ${round(c1y)}, ${round(c2x)} ${round(c2y)}, ${round(x1)} ${round(y1)}`;
      const mx = round((x0 + 3 * c1x + 3 * c2x + x1) / 8);
      const my = round((y0 + 3 * c1y + 3 * c2y + y1) / 8);

      const active = edge.active === true;
      // 分散往返相位，避免多条线路同时发车。
      const dur = duration.value;
      return {
        id: `${index}:${edge.from}->${edge.to}`,
        d: path,
        mx,
        my,
        label: edge.label,
        active,
        source: nodeIndex.value.get(edge.from)!.node,
        target: nodeIndex.value.get(edge.to)!.node,
        visibleFrom,
        visibleTo,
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
    nodeEls.forEach(el => observer?.observe(el));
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
  () => [props.data, props.motion, props.layout, props.collapsedIds],
  () => {
    void measure();
  },
  { deep: true },
);
watch(nodeIndex, index => {
  for (const id of collapsed.keys()) if (!index.has(id)) collapsed.delete(id);
});
</script>

<style>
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
  gap: 76px;
  align-items: center;
  justify-content: center;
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
.re-chart-topology__col:last-child { flex: 1 0 260px; max-width: 400px; }
.re-chart-topology__col.has-groups { flex: 1 0 300px; max-width: 400px; }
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
  gap: 24px;
  justify-content: center;
  flex: 1 1 auto;
  min-height: 0;
}

/* ---- 节点卡片 ---- */
.re-chart-topology__item { min-width: 0; display: grid; gap: 12px; align-content: start; }
.re-chart-topology__node {
  position: relative;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  box-shadow: var(--shadow-sm);
  min-width: 0;
  transition: border-color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out);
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
  /* Keep animated paths behind the DOM cards. The SVG still spans the full
   * measured stage, but it must never paint over a label or collapse button. */
  z-index: 0;
  pointer-events: none;
  overflow: visible;
}
.re-chart-topology__group-count {
  margin-left: 2px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
/* 整卡可点击：chevron 贴右侧，展开时旋转 180°，只走 currentColor（KOI 令牌色）。 */
.re-chart-topology__group-chevron {
  position: absolute;
  top: 50%;
  right: 10px;
  width: 16px;
  height: 16px;
  color: var(--text-tertiary);
  transform: translateY(-50%);
  transition: transform 0.2s var(--ease-out), color 0.2s var(--ease-out);
  pointer-events: none;
}
.re-chart-topology__group-chevron.is-expanded { transform: translateY(-50%) rotate(180deg); }
.re-chart-topology__node.is-toggleable { cursor: pointer; }
.re-chart-topology__node.is-toggleable:hover .re-chart-topology__group-chevron,
.re-chart-topology__node.is-toggleable:focus-visible .re-chart-topology__group-chevron { color: var(--brand-500); }
.re-chart-topology__icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.re-chart-topology__status { font-size: 11px; color: var(--text-secondary); text-align: right; }
.re-chart-topology__children {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 12px;
}
.re-chart-topology__children > .is-group { grid-column: 1 / -1; }
/* 服务分组本身也是可交互卡片；子节点以缩进卡片表达层级，避免把分组标题
 * 与普通文字混在连线和节点之间。 */
.re-chart-topology__node.is-group-head {
  border-color: color-mix(in srgb, var(--topology-node-color) 38%, var(--border-default));
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  padding: 12px 32px 12px 14px;
}
.re-chart-topology__node.is-group-head:hover {
  border-color: color-mix(in srgb, var(--topology-node-color) 60%, var(--border-default));
  box-shadow: var(--shadow-md, var(--shadow-sm));
}
.re-chart-topology__node.is-group-head:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
.re-chart-topology__item.is-group > .re-chart-topology__children {
  position: relative;
  margin-left: 18px;
  padding-left: 16px;
  border-left: 2px solid color-mix(in srgb, var(--topology-node-color) 28%, var(--border-default));
}
.re-chart-topology__item.is-group > .re-chart-topology__children > .re-chart-topology__item > .re-chart-topology__node {
  background: var(--bg-page);
  border-color: color-mix(in srgb, var(--topology-node-color) 20%, var(--border-default));
  box-shadow: var(--shadow-xs, var(--shadow-sm));
}
.re-chart-topology__node.is-group-head .re-chart-topology__node-detail { margin-top: 0; }
.re-chart-topology__item.is-group:not(.is-expanded) > .re-chart-topology__node { width: fit-content; min-width: 140px; max-width: 100%; }
@media (max-width: 700px) {
  .re-chart-topology__columns { gap: 48px; min-width: 660px; justify-content: flex-start; }
  .re-chart-topology__col { flex-basis: 110px; }
  .re-chart-topology__col.has-groups { flex-basis: 300px; }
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

.re-chart-topology.is-paused .re-chart-topology__wire.is-active { animation-play-state: paused; }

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
