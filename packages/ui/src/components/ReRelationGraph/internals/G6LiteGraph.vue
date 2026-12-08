<script setup lang="ts">
/**
 * ReRelationGraph · G6 Lite 引擎（轻量 Canvas 实现）
 *
 * <p>由主题层经 {@code GraphCore} 按 {@code engine="g6-lite"} 显式选择；不参与自动选型。
 * 能力边界（与 G6 核心对齐的部分）：</p>
 * <ul>
 *   <li>节点 / 边渲染：分组配色、标签、图片图标、线宽 / 虚线 / 箭头 / 边标签；</li>
 *   <li>布局：circular / concentric / grid / dagre / force / d3-force / force-atlas2 /
 *       fruchterman；G6 专属布局按 {@link ./liteCore} 的别名降级；</li>
 *   <li>视口：拖拽平移、滚轮缩放、适应画布、聚焦节点；</li>
 *   <li>交互：点选（可多选）、悬停高亮、tooltip（含业务插槽）、最短路径高亮；</li>
 *   <li>数据：命令式增删改、整图替换、数据变更事件。</li>
 * </ul>
 *
 * <p><b>仅 G6 生效</b>（Lite 不静默假装支持）：分组轮廓 / combo 折叠 / 小地图 /
 * 右键浮层 / HTML 节点 / 框选 / 编辑历史与快捷键 / 拖拽连线。调用这些 API 返回
 * 空结果或 no-op，属约定行为。</p>
 *
 * <p>配色不写死：分组色、文字、边框、背景全部从 koi 令牌运行时解析
 * （{@code getComputedStyle}），主题切换时重新读取并刷新画布。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { createVNode, onBeforeUnmount, onMounted, ref, render, useSlots, watch } from "vue";
import { Graph } from "@antv/g6-lite";
import type {
  BehaviorOption,
  EdgeConfig,
  ElementState,
  GraphEdge,
  GraphNode,
  NodeConfig,
  ThemeOption,
  TooltipContext,
} from "@antv/g6-lite";
import { DEFAULT_LAYOUT, type LayoutType } from "./layouts";
import { GROUP_PALETTE, groupColorOf, resolveGroupPalette } from "./palette";
import type { RelationEdge, RelationNode } from "./G6Graph.vue";
import {
  buildLiteData,
  edgeIdForTarget,
  edgeIdOf,
  resolveLiteLayout,
  type LiteData,
} from "./liteCore";

const props = withDefaults(
  defineProps<{
    nodes?: RelationNode[];
    edges?: RelationEdge[];
    height?: string | number;
    layout?: LayoutType | { type: string; [key: string]: unknown };
    layoutOptions?: Record<string, unknown>;
    nodeSize?: number;
    edgeArrow?: boolean | "both";
    edgeDashed?: boolean;
    edgeWidth?: number;
    edgeLabel?: boolean;
    clickSelect?: boolean;
    highlight?: boolean;
    tooltip?: boolean;
    nodeTooltip?: boolean;
    edgeTooltip?: boolean;
    tooltipOptions?: {
      getContent?: (data: Record<string, unknown>, kind: "node" | "edge") => string;
      [key: string]: unknown;
    };
    emptyText?: string;
  }>(),
  {
    nodes: () => [],
    edges: () => [],
    height: "100%",
    layout: DEFAULT_LAYOUT,
    layoutOptions: () => ({}),
    nodeSize: 40,
    edgeArrow: false,
    edgeDashed: false,
    edgeWidth: 1.4,
    edgeLabel: true,
    clickSelect: false,
    highlight: true,
    tooltip: true,
    nodeTooltip: true,
    edgeTooltip: true,
    tooltipOptions: () => ({}),
    emptyText: "暂无数据",
  },
);

const emit = defineEmits<{
  (e: "ready", graph: Graph): void;
  (e: "node-click", detail: { id: string; data?: unknown }): void;
  (e: "node-dblclick", detail: { id: string; data?: unknown }): void;
  (e: "edge-click", detail: { id: string; source: string; target: string; data?: unknown }): void;
  (e: "node-mouseover", detail: { id: string; data?: unknown }): void;
  (e: "node-mouseout", detail: { id: string; data?: unknown }): void;
  (e: "edge-mouseover", detail: { id: string; source: string; target: string; data?: unknown }): void;
  (e: "edge-mouseout", detail: { id: string; source: string; target: string; data?: unknown }): void;
  (e: "update:layout", value: string): void;
  (e: "update:clickSelect", value: boolean): void;
  (e: "update:highlight", value: boolean): void;
  (e: "update:tooltip", value: boolean): void;
  (e: "update:nodeTooltip", value: boolean): void;
  (e: "update:edgeTooltip", value: boolean): void;
  (e: "selection-change", detail: { nodes: string[]; edges: string[]; combos: string[] }): void;
  (e: "path-change", detail: {
    from: string;
    to: string;
    found: boolean;
    nodes: string[];
    edges: string[];
  }): void;
  (e: "nodes-change", nodes: RelationNode[]): void;
  (e: "edges-change", edges: RelationEdge[]): void;
  (e: "node-created", detail: { node: RelationNode }): void;
  (e: "edge-created", detail: { edge: RelationEdge }): void;
  (e: "node-deleted", detail: { id: string; node: RelationNode }): void;
  (e: "edge-deleted", detail: { id: string; edge: RelationEdge }): void;
}>();

const slots = useSlots();
const containerRef = ref<HTMLDivElement | null>(null);

let graph: Graph | null = null;
let alive = false;
let themeObserver: MutationObserver | null = null;

const nodesState = ref<RelationNode[]>([...(props.nodes ?? [])]);
const edgesState = ref<RelationEdge[]>([...(props.edges ?? [])]);
const layoutState = ref<LayoutType | { type: string; [key: string]: unknown }>(
  props.layout ?? DEFAULT_LAYOUT,
);
const layoutOptionsState = ref<Record<string, unknown>>({ ...(props.layoutOptions ?? {}) });

const clickSelectState = ref<boolean>(props.clickSelect ?? false);
const highlightState = ref<boolean>(props.highlight ?? true);
const tooltipState = ref<boolean>(props.tooltip ?? true);
const nodeTooltipState = ref<boolean>(props.nodeTooltip ?? true);
const edgeTooltipState = ref<boolean>(props.edgeTooltip ?? true);

const selectedNodes = ref<string[]>([]);
const selectedEdges = ref<string[]>([]);
const pathInfoState = ref("");
const pathFromState = ref("");
const pathToState = ref("");
const pathModeState = ref(false);
const pathNodesState = ref<string[]>([]);
const pathEdgesState = ref<string[]>([]);
/** 渲染失败 / 环境不支持时的占位文案（不伪装成「暂无数据」） */
const errorText = ref("");

/* ---------------- 主题色（koi 令牌，运行时解析） ---------------- */

interface GraphColors {
  groups: readonly string[];
  brand: string;
  text: string;
  textSecondary: string;
  surface: string;
  border: string;
  fontFamily: string;
}

const readColors = (): GraphColors => {
  const root = typeof document !== "undefined" ? document.documentElement : null;
  const rootStyle = root ? getComputedStyle(root) : null;
  const bodyStyle = typeof document !== "undefined" ? getComputedStyle(document.body) : null;
  const read = (name: string, fallback: string): string =>
    rootStyle?.getPropertyValue(name).trim() || fallback;
  const text = read("--text-primary", bodyStyle?.color ?? "");
  return {
    groups: resolveGroupPalette(root),
    brand: read("--brand-500", text),
    text,
    textSecondary: read("--text-secondary", text),
    surface: read("--bg-container", bodyStyle?.backgroundColor || "transparent"),
    border: read("--border-default", text),
    fontFamily: read("--font-sans", bodyStyle?.fontFamily ?? "sans-serif"),
  };
};

/**
 * 初始值只用于「样式函数被提前调用」的兜底；真正的颜色在 {@link initGraph}
 * 建图前读取一次，主题切换时再读。
 */
let colors: GraphColors = {
  groups: GROUP_PALETTE,
  brand: GROUP_PALETTE[0],
  text: "",
  textSecondary: "",
  surface: "",
  border: "",
  fontFamily: "sans-serif",
};

const isDark = (): boolean =>
  typeof document !== "undefined" && document.documentElement.classList.contains("dark");

/** G6 Lite 走 regl（WebGL）；无 WebGL 的环境要明确提示，而不是留一块黑画布 */
const supportsWebgl = (): boolean => {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
};

/* ---------------- 业务数据索引 ---------------- */

let edgeLookup = new Map<string, RelationEdge>();

const businessNodeOf = (id: string): RelationNode | null =>
  nodesState.value.find((node) => String(node.id) === String(id)) ?? null;

const businessEdgeOf = (renderId: string): RelationEdge | null =>
  edgeLookup.get(renderId) ?? null;

const renderedEdgeIdOf = (businessId: string): string | undefined => {
  for (const [renderId, edge] of edgeLookup) {
    if (edgeIdOf(edge) === businessId) return renderId;
  }
  return undefined;
};

const syncData = (): LiteData => {
  const built = buildLiteData(nodesState.value, edgesState.value);
  edgeLookup = built.edgeLookup;
  return built;
};

/* ---------------- 图配置 ---------------- */

const buildNodeConfig = (): NodeConfig => ({
  type: "circle",
  style: (node: GraphNode) => {
    const data = (node.data ?? {}) as Record<string, unknown>;
    const group = typeof data.group === "string" ? data.group : "";
    const fill = group ? groupColorOf(group, colors.groups) : colors.brand;
    const rawSize = data.size;
    const size =
      typeof rawSize === "number" && Number.isFinite(rawSize) && rawSize > 0
        ? rawSize
        : props.nodeSize;
    const image = typeof data.image === "string" ? data.image : "";
    return {
      size,
      fill,
      stroke: colors.surface,
      strokeWidth: 1.5,
      label: String(data.label ?? node.id),
      labelPlacement: "bottom",
      labelFontSize: 12,
      labelFontFamily: colors.fontFamily,
      labelColor: colors.text,
      labelBackground: colors.surface,
      labelBackgroundPadding: 2,
      ...(image
        ? {
            icon: image,
            iconType: "image" as const,
            iconWidth: size * 0.92,
            iconHeight: size * 0.92,
          }
        : {}),
    };
  },
  stateStyles: {
    selected: { stroke: colors.brand, strokeWidth: 3 },
    active: { stroke: colors.brand, strokeWidth: 2.5 },
    highlight: { stroke: colors.brand, strokeWidth: 2.5, haloWidth: 4 },
    inactive: { opacity: 0.16 },
  },
});

const edgeWidthOf = (edge: GraphEdge): number => {
  const business = businessEdgeOf(String(edge.id ?? ""));
  return typeof business?.width === "number" ? business.width : props.edgeWidth;
};

const edgeDashedOf = (edge: GraphEdge): boolean => {
  const business = businessEdgeOf(String(edge.id ?? ""));
  return typeof business?.dashed === "boolean" ? business.dashed : props.edgeDashed;
};

const edgeArrowOf = (edge: GraphEdge): boolean | "both" => {
  const business = businessEdgeOf(String(edge.id ?? ""));
  return business?.arrow ?? props.edgeArrow;
};

const edgeColorOf = (edge: GraphEdge): string => {
  const business = businessEdgeOf(String(edge.id ?? ""));
  return typeof business?.color === "string" && business.color ? business.color : colors.border;
};

const edgeLabelOf = (edge: GraphEdge): string | false => {
  if (!props.edgeLabel) return false;
  const business = businessEdgeOf(String(edge.id ?? ""));
  return business?.label ? String(business.label) : false;
};

const buildEdgeConfig = (): EdgeConfig => ({
  type: "cubic",
  style: {
    stroke: (_source, _target, edge) => edgeColorOf(edge),
    lineWidth: (_source, _target, edge) => edgeWidthOf(edge),
    lineDash: (_source, _target, edge) => (edgeDashedOf(edge) ? [6, 4] : []),
    endArrow: (_source, _target, edge) => {
      const arrow = edgeArrowOf(edge);
      return arrow === true || arrow === "both";
    },
    startArrow: (_source, _target, edge) => edgeArrowOf(edge) === "both",
    arrowSize: 9,
    label: (_source, _target, edge) => edgeLabelOf(edge),
    labelFontSize: 11,
    labelFontFamily: colors.fontFamily,
    labelColor: colors.textSecondary,
    labelBackground: colors.surface,
    labelBackgroundPadding: 2,
    curvature: 0.2,
  },
  stateStyles: {
    selected: { stroke: colors.brand, lineWidth: 2.6 },
    active: { stroke: colors.brand, lineWidth: 2.2 },
    highlight: { stroke: colors.brand, lineWidth: 2.4 },
    inactive: { opacity: 0.1 },
  },
});

const buildTheme = (): ThemeOption => ({
  type: isDark() ? "dark" : "light",
  canvasBackground: "transparent",
  nodeFill: colors.brand,
  nodeStroke: colors.surface,
  nodeSize: props.nodeSize,
  edgeStroke: colors.border,
  edgeLineWidth: props.edgeWidth,
  edgeDefaultColor: colors.border,
});

/* ---------------- tooltip ---------------- */

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );

const tooltipRow = (label: string, value: string): string =>
  `<div style="display:flex;gap:8px;line-height:1.7"><span style="color:var(--text-secondary)">${escapeHtml(label)}</span><span style="color:var(--text-primary)">${escapeHtml(value)}</span></div>`;

const defaultNodeTooltip = (data: Record<string, unknown>, fallbackId: string): string => {
  const title = String(data.label ?? data.id ?? fallbackId);
  const group = String(data.group ?? "");
  const type = String(data.type ?? "");
  return `<div style="min-width:96px;font-size:12px">
    <div style="font-size:13px;font-weight:700;margin-bottom:2px">${escapeHtml(title)}</div>
    ${group ? tooltipRow("分组", group) : ""}
    ${type ? tooltipRow("类型", type) : ""}
  </div>`;
};

const defaultEdgeTooltip = (
  data: Record<string, unknown>,
  meta: { source: string; target: string },
): string => {
  const label = String(data.label ?? "");
  return `<div style="min-width:96px;font-size:12px">
    <div style="font-size:13px;font-weight:700;margin-bottom:2px">${escapeHtml(meta.source)} → ${escapeHtml(meta.target)}</div>
    ${label ? tooltipRow("关系", label) : ""}
  </div>`;
};

/**
 * 插槽内容 → HTML 字符串。
 *
 * <p>Lite 的 tooltip getContent 是同步的，所以这里同步渲染后立刻卸载；
 * 与 G6 核心的异步版本不同，不支持内部再等待异步组件。</p>
 */
const slotToHtml = (
  name: "node-tooltip" | "edge-tooltip",
  scope: Record<string, unknown>,
): string | null => {
  const slot = slots[name];
  if (!slot) return null;
  const raw = slot(scope);
  if (raw.length === 1 && typeof (raw[0] as { children?: unknown })?.children === "string") {
    return (raw[0] as { children: string }).children;
  }
  const host = document.createElement("div");
  render(createVNode({ render: () => slot(scope) }), host);
  const html = host.innerHTML;
  render(null, host);
  return html;
};

const nodeTooltipOn = (): boolean => tooltipState.value && nodeTooltipState.value;
const edgeTooltipOn = (): boolean => tooltipState.value && edgeTooltipState.value;

const tooltipContent = (ctx: TooltipContext): string => {
  if (ctx.itemType === "edge") {
    const renderId = String(ctx.edgeId ?? "");
    const edge = businessEdgeOf(renderId);
    const data = (edge ?? {}) as unknown as Record<string, unknown>;
    const id = edge ? edgeIdOf(edge) : renderId;
    const source = String(ctx.source ?? edge?.source ?? "");
    const target = String(ctx.target ?? edge?.target ?? "");
    const slotted = slotToHtml("edge-tooltip", { edge: data, id, source, target, data: ctx.data ?? {} });
    if (slotted != null) return slotted;
    const custom = props.tooltipOptions?.getContent;
    if (typeof custom === "function") return custom(data, "edge");
    return defaultEdgeTooltip(data, { source, target });
  }
  const nodeId = String(ctx.nodeId ?? "");
  const node = businessNodeOf(nodeId);
  const data = (node ?? {}) as unknown as Record<string, unknown>;
  const id = String(node?.id ?? nodeId);
  const slotted = slotToHtml("node-tooltip", { node: data, id, data: ctx.data ?? {} });
  if (slotted != null) return slotted;
  const custom = props.tooltipOptions?.getContent;
  if (typeof custom === "function") return custom(data, "node");
  return defaultNodeTooltip(data, id);
};

const buildTooltipBehavior = (): BehaviorOption | null => {
  if (!nodeTooltipOn() && !edgeTooltipOn()) return null;
  const options = props.tooltipOptions ?? {};
  const rawOffset = options.offset;
  const offset: [number, number] =
    Array.isArray(rawOffset) && rawOffset.length === 2 && rawOffset.every((v) => typeof v === "number")
      ? [rawOffset[0] as number, rawOffset[1] as number]
      : [12, 12];
  const delay = typeof options.delay === "number" ? options.delay : 80;
  return {
    type: "tooltip",
    trigger: "hover",
    offset,
    delay,
    getContent: tooltipContent,
    enable: (ctx: TooltipContext) =>
      ctx.itemType === "node" ? nodeTooltipOn() : edgeTooltipOn(),
  };
};

const buildBehaviors = (): BehaviorOption[] => {
  const list: BehaviorOption[] = ["drag-canvas", "zoom-canvas", "drag-node"];
  const tooltip = buildTooltipBehavior();
  if (tooltip) list.push(tooltip);
  return list;
};

const rebuildBehaviors = () => {
  if (!graph || !alive) return;
  graph.setBehaviors(buildBehaviors());
};

/* ---------------- 选择 / 悬停 / 路径 ---------------- */

const emitSelection = () => {
  emit("selection-change", {
    nodes: [...selectedNodes.value],
    edges: [...selectedEdges.value],
    combos: [],
  });
};

const hoverActive = new Set<string>();
const hoverInactive = new Set<string>();
let hoveredId = "";

/** 丢弃悬停记账（数据整体替换 / 删除元素后，旧 id 已不存在，不能再拿去 setState） */
const resetHoverTracking = () => {
  hoveredId = "";
  hoverActive.clear();
  hoverInactive.clear();
};

const clearHover = () => {
  hoveredId = "";
  if (!graph || !alive) {
    hoverActive.clear();
    hoverInactive.clear();
    return;
  }
  const items: Array<{ id: string; state: ElementState; value: boolean }> = [];
  for (const id of hoverActive) items.push({ id, state: "active", value: false });
  for (const id of hoverInactive) items.push({ id, state: "inactive", value: false });
  hoverActive.clear();
  hoverInactive.clear();
  if (items.length) graph.batchSetState(items);
};

const applyHover = (hotNodes: Set<string>, hotEdges: Set<string>) => {
  if (!graph || !alive) return;
  const items: Array<{ id: string; state: ElementState; value: boolean }> = [];
  for (const node of graph.getNodes()) {
    const on = hotNodes.has(node.id);
    items.push({ id: node.id, state: on ? "active" : "inactive", value: true });
    (on ? hoverActive : hoverInactive).add(node.id);
  }
  for (const edge of graph.getEdges()) {
    const on = hotEdges.has(edge.id);
    items.push({ id: edge.id, state: on ? "active" : "inactive", value: true });
    (on ? hoverActive : hoverInactive).add(edge.id);
  }
  graph.batchSetState(items);
};

const hoverNode = (id: string) => {
  if (!graph || !alive || !id || !graph.hasNode(id) || hoveredId === id) return;
  clearHover();
  hoveredId = id;
  const hotNodes = new Set<string>([id, ...graph.getNeighborNodes(id)]);
  const hotEdges = new Set<string>(graph.getAdjacentEdges(id).map((edge) => edge.id));
  applyHover(hotNodes, hotEdges);
};

const hoverEdge = (id: string) => {
  if (!graph || !alive || !id || !graph.hasEdge(id) || hoveredId === id) return;
  clearHover();
  hoveredId = id;
  const edge = businessEdgeOf(id);
  const hotNodes = new Set<string>(
    [String(edge?.source ?? ""), String(edge?.target ?? "")].filter(Boolean),
  );
  applyHover(hotNodes, new Set<string>([id]));
};

const toggleNodeSelection = (id: string) => {
  if (!graph || !alive || !graph.hasNode(id)) return;
  const exists = selectedNodes.value.includes(id);
  graph.setItemState(id, "selected", !exists);
  selectedNodes.value = exists
    ? selectedNodes.value.filter((item) => item !== id)
    : [...selectedNodes.value, id];
  emitSelection();
};

const toggleEdgeSelection = (renderId: string, businessId: string) => {
  if (!graph || !alive || !graph.hasEdge(renderId)) return;
  const exists = selectedEdges.value.includes(businessId);
  graph.setItemState(renderId, "selected", !exists);
  selectedEdges.value = exists
    ? selectedEdges.value.filter((item) => item !== businessId)
    : [...selectedEdges.value, businessId];
  emitSelection();
};

const clearSelection = () => {
  if (!graph || !alive) return;
  for (const id of selectedNodes.value) {
    if (graph.hasNode(id)) graph.setItemState(id, "selected", false);
  }
  for (const id of selectedEdges.value) {
    const renderId = renderedEdgeIdOf(id);
    if (renderId && graph.hasEdge(renderId)) graph.setItemState(renderId, "selected", false);
  }
  selectedNodes.value = [];
  selectedEdges.value = [];
  emitSelection();
};

const applySelectionStates = () => {
  if (!graph || !alive) return;
  const beforeNodes = selectedNodes.value.length;
  const beforeEdges = selectedEdges.value.length;
  selectedNodes.value = selectedNodes.value.filter((id) => graph!.hasNode(id));
  selectedEdges.value = selectedEdges.value.filter((id) => Boolean(renderedEdgeIdOf(id)));
  for (const id of selectedNodes.value) graph.setItemState(id, "selected", true);
  for (const id of selectedEdges.value) {
    const renderId = renderedEdgeIdOf(id);
    if (renderId) graph.setItemState(renderId, "selected", true);
  }
  if (beforeNodes !== selectedNodes.value.length || beforeEdges !== selectedEdges.value.length) {
    emitSelection();
  }
};

const clearPath = (): boolean => {
  if (!graph || !alive) return false;
  for (const id of pathNodesState.value) {
    if (graph.hasNode(id)) graph.clearItemStates(id);
  }
  for (const id of pathEdgesState.value) {
    const renderId = renderedEdgeIdOf(id);
    if (renderId && graph.hasEdge(renderId)) graph.clearItemStates(renderId);
  }
  const wasActive = pathModeState.value;
  pathNodesState.value = [];
  pathEdgesState.value = [];
  pathModeState.value = false;
  pathFromState.value = "";
  pathToState.value = "";
  pathInfoState.value = "";
  // 清路径状态时不能把用户已有的选中态一并抹掉
  applySelectionStates();
  return wasActive;
};

const shortestPath = (
  source: string,
  target: string,
  options?: { highlight?: boolean; directed?: boolean; focus?: boolean },
) => {
  const from = String(source);
  const to = String(target);
  const result = { nodes: [] as string[], edges: [] as string[], found: false };
  if (!graph || !alive || !from || !to) return result;
  if (options?.highlight !== false && pathModeState.value) clearPath();

  const adjacency = new Map<string, Array<{ id: string; next: string }>>();
  const nodeIds = new Set(nodesState.value.map((node) => String(node.id)));
  for (const edge of edgesState.value) {
    const start = String(edge.source);
    const end = String(edge.target);
    if (!nodeIds.has(start) || !nodeIds.has(end)) continue;
    const id = edgeIdOf(edge);
    if (!adjacency.has(start)) adjacency.set(start, []);
    adjacency.get(start)!.push({ id, next: end });
    if (!options?.directed) {
      if (!adjacency.has(end)) adjacency.set(end, []);
      adjacency.get(end)!.push({ id, next: start });
    }
  }

  const parents = new Map<string, { prev: string; edge: string }>();
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === to) break;
    for (const step of adjacency.get(current) ?? []) {
      if (seen.has(step.next)) continue;
      seen.add(step.next);
      parents.set(step.next, { prev: current, edge: step.id });
      queue.push(step.next);
    }
  }

  if (!seen.has(to)) {
    pathInfoState.value = `没有找到 ${from} → ${to} 的路径`;
    emit("path-change", { from, to, found: false, nodes: [], edges: [] });
    return result;
  }

  const pathNodes: string[] = [to];
  const pathEdges: string[] = [];
  let cursor = to;
  while (cursor !== from) {
    const step = parents.get(cursor);
    if (!step) break;
    pathEdges.unshift(step.edge);
    pathNodes.unshift(step.prev);
    cursor = step.prev;
  }

  result.nodes = pathNodes;
  result.edges = pathEdges;
  result.found = true;

  if (options?.highlight !== false) {
    clearPath();
    pathFromState.value = from;
    pathToState.value = to;
    pathNodesState.value = [...pathNodes];
    pathEdgesState.value = [...pathEdges];
    pathModeState.value = true;
    for (const id of pathNodes) graph.setItemState(id, "highlight", true);
    for (const id of pathEdges) {
      const renderId = renderedEdgeIdOf(id);
      if (renderId) graph.setItemState(renderId, "highlight", true);
    }
    if (options?.focus !== false) void focusElements(pathNodes);
  }

  pathInfoState.value = `${from} → ${to}：${result.nodes.length} 节点 / ${result.edges.length} 边（${result.nodes.join(" → ")}）`;
  emit("path-change", {
    from,
    to,
    found: true,
    nodes: [...result.nodes],
    edges: [...result.edges],
  });
  return result;
};

const setPathEndpoint = (id: string, end: "from" | "to") => {
  if (end === "from") pathFromState.value = String(id);
  else pathToState.value = String(id);
  if (pathFromState.value && pathToState.value) {
    return shortestPath(pathFromState.value, pathToState.value);
  }
  return null;
};

/* ---------------- 事件 ---------------- */

const bindEvents = (instance: Graph) => {
  instance.on("node:pointerenter", (ev) => {
    const id = String(ev.targetId ?? ev.nodeId ?? "");
    emit("node-mouseover", { id, data: businessNodeOf(id) ?? undefined });
    if (highlightState.value) hoverNode(id);
  });
  instance.on("node:pointerleave", (ev) => {
    const id = String(ev.targetId ?? ev.nodeId ?? "");
    emit("node-mouseout", { id, data: businessNodeOf(id) ?? undefined });
    if (hoveredId === id) clearHover();
  });
  instance.on("edge:pointerenter", (ev) => {
    const id = String(ev.targetId ?? ev.edgeId ?? "");
    const edge = businessEdgeOf(id);
    emit("edge-mouseover", {
      id: edge ? edgeIdOf(edge) : id,
      source: String(edge?.source ?? ev.source ?? ""),
      target: String(edge?.target ?? ev.target ?? ""),
      data: edge ?? undefined,
    });
    if (highlightState.value) hoverEdge(id);
  });
  instance.on("edge:pointerleave", (ev) => {
    const id = String(ev.targetId ?? ev.edgeId ?? "");
    const edge = businessEdgeOf(id);
    emit("edge-mouseout", {
      id: edge ? edgeIdOf(edge) : id,
      source: String(edge?.source ?? ev.source ?? ""),
      target: String(edge?.target ?? ev.target ?? ""),
      data: edge ?? undefined,
    });
    if (hoveredId === id) clearHover();
  });
  instance.on("node:click", (ev) => {
    const id = String(ev.targetId ?? ev.nodeId ?? "");
    if (!id) return;
    emit("node-click", { id, data: businessNodeOf(id) ?? undefined });
    if (clickSelectState.value) toggleNodeSelection(id);
  });
  instance.on("node:dblclick", (ev) => {
    const id = String(ev.targetId ?? ev.nodeId ?? "");
    if (id) emit("node-dblclick", { id, data: businessNodeOf(id) ?? undefined });
  });
  instance.on("edge:click", (ev) => {
    const renderId = String(ev.targetId ?? ev.edgeId ?? "");
    const edge = businessEdgeOf(renderId);
    if (!edge) return;
    const businessId = edgeIdOf(edge);
    emit("edge-click", {
      id: businessId,
      source: String(edge.source),
      target: String(edge.target),
      data: edge,
    });
    if (clickSelectState.value) toggleEdgeSelection(renderId, businessId);
  });
  instance.on("canvas:click", () => {
    if (clickSelectState.value) clearSelection();
  });
};

/* ---------------- 数据更新 ---------------- */

const pushFullData = async (fit = false) => {
  if (!graph || !alive) return;
  resetHoverTracking();
  const built = syncData();
  await graph.setData(built.data, { fitView: fit });
  if (!graph || !alive) return;
  applySelectionStates();
};

const nextPosition = (): { x: number; y: number } => {
  const element = containerRef.value;
  if (!graph || !element) return { x: 0, y: 0 };
  const rect = element.getBoundingClientRect();
  const center = graph.screenToGraph(
    rect.left + rect.width / 2,
    rect.top + rect.height / 2,
  );
  const offset = (nodesState.value.length % 7) * 18;
  return { x: center.x + offset, y: center.y + offset };
};

const getNodes = () => nodesState.value.map((node) => ({ ...node }));
const getEdges = () => edgesState.value.map((edge) => ({ ...edge }));
const getNode = (id: string) =>
  nodesState.value.find((node) => String(node.id) === String(id)) ?? null;

const setNodes = (nodes: RelationNode[]) => {
  if (pathModeState.value) clearPath();
  nodesState.value = nodes.map((node) => ({ ...node }));
  const ids = new Set(nodesState.value.map((node) => String(node.id)));
  const before = edgesState.value.length;
  edgesState.value = edgesState.value.filter(
    (edge) => ids.has(String(edge.source)) && ids.has(String(edge.target)),
  );
  void pushFullData();
  emit("nodes-change", getNodes());
  if (before !== edgesState.value.length) emit("edges-change", getEdges());
};

const setEdges = (edges: RelationEdge[]) => {
  if (pathModeState.value) clearPath();
  edgesState.value = edges.map((edge) => ({ ...edge }));
  void pushFullData();
  emit("edges-change", getEdges());
};

const setData = (data: { nodes?: RelationNode[]; edges?: RelationEdge[] }) => {
  if (pathModeState.value) clearPath();
  if (data.nodes) nodesState.value = data.nodes.map((node) => ({ ...node }));
  if (data.edges) edgesState.value = data.edges.map((edge) => ({ ...edge }));
  const ids = new Set(nodesState.value.map((node) => String(node.id)));
  edgesState.value = edgesState.value.filter(
    (edge) => ids.has(String(edge.source)) && ids.has(String(edge.target)),
  );
  void pushFullData();
  emit("nodes-change", getNodes());
  emit("edges-change", getEdges());
};

const addNodes = (input: RelationNode | RelationNode[]) => {
  const list = (Array.isArray(input) ? input : [input]).filter(Boolean);
  if (!list.length) return;
  const existed = new Set(nodesState.value.map((node) => String(node.id)));
  const fresh = list
    .filter((node) => node?.id != null && !existed.has(String(node.id)))
    .map((node) => ({ ...node }));
  if (!fresh.length) return;
  nodesState.value = [...nodesState.value, ...fresh];
  if (graph && alive) {
    const base = nextPosition();
    graph.addNodes(
      fresh.map((node, index) => ({
        id: String(node.id),
        x: base.x + index * 24,
        y: base.y + index * 24,
        data: { ...node },
      })),
    );
  }
  emit("nodes-change", getNodes());
  for (const node of fresh) emit("node-created", { node: { ...node } });
};

const removeNodes = (id: string | string[]) => {
  const ids = new Set((Array.isArray(id) ? id : [id]).map(String));
  if (!ids.size) return;
  const removedNodes = nodesState.value.filter((node) => ids.has(String(node.id)));
  if (!removedNodes.length) return;
  if (pathModeState.value) clearPath();
  resetHoverTracking();
  const removedEdges = edgesState.value.filter(
    (edge) => ids.has(String(edge.source)) || ids.has(String(edge.target)),
  );
  nodesState.value = nodesState.value.filter((node) => !ids.has(String(node.id)));
  edgesState.value = edgesState.value.filter(
    (edge) => !ids.has(String(edge.source)) && !ids.has(String(edge.target)),
  );
  if (graph && alive) {
    for (const edge of removedEdges) {
      const renderId = renderedEdgeIdOf(edgeIdOf(edge));
      if (renderId) edgeLookup.delete(renderId);
    }
    graph.removeNodes([...ids]);
  }
  selectedNodes.value = selectedNodes.value.filter((item) => !ids.has(item));
  selectedEdges.value = selectedEdges.value.filter(
    (item) => !removedEdges.some((edge) => edgeIdOf(edge) === item),
  );
  emit("nodes-change", getNodes());
  emit("edges-change", getEdges());
  for (const edge of removedEdges) {
    emit("edge-deleted", { id: edgeIdOf(edge), edge: { ...edge } });
  }
  for (const node of removedNodes) {
    emit("node-deleted", { id: String(node.id), node: { ...node } });
  }
  emitSelection();
};

const updateNode = (id: string, patch: Partial<RelationNode>) => {
  const key = String(id);
  const current = nodesState.value.find((node) => String(node.id) === key);
  if (!current) return false;
  const next = { ...current, ...patch, id: current.id };
  nodesState.value = nodesState.value.map((node) =>
    String(node.id) === key ? next : node,
  );
  if (graph && alive) graph.updateNodeData(key, { ...next });
  emit("nodes-change", getNodes());
  return true;
};

const addEdges = (input: RelationEdge | RelationEdge[]) => {
  const list = (Array.isArray(input) ? input : [input]).filter(Boolean);
  if (!list.length) return;
  const nodeIds = new Set(nodesState.value.map((node) => String(node.id)));
  const existed = new Set(edgesState.value.map((edge) => edgeIdOf(edge)));
  const fresh = list
    .filter((edge) => nodeIds.has(String(edge.source)) && nodeIds.has(String(edge.target)))
    .filter((edge) => !existed.has(edgeIdOf(edge)))
    .map((edge) => ({ ...edge }));
  if (!fresh.length) return;
  edgesState.value = [...edgesState.value, ...fresh];
  if (graph && alive) {
    const payload: Array<{ id: string; source: string; target: string; data: Record<string, unknown> }> = [];
    const used = new Set(edgeLookup.keys());
    for (const edge of fresh) {
      const base = edgeIdOf(edge);
      let renderId = base;
      let index = 1;
      while (used.has(renderId)) renderId = `${base}#${index++}`;
      used.add(renderId);
      edgeLookup.set(renderId, edge);
      payload.push({
        id: renderId,
        source: String(edge.source),
        target: String(edge.target),
        data: { ...edge },
      });
    }
    graph.addEdges(payload);
  }
  emit("edges-change", getEdges());
  for (const edge of fresh) emit("edge-created", { edge: { ...edge } });
};

const removeEdges = (
  target: string | Array<string | { source: string; target: string }>,
) => {
  const list = Array.isArray(target) ? target : [target];
  const keys = new Set(list.map((item) => edgeIdForTarget(edgesState.value, item)));
  const removed = edgesState.value.filter((edge) => keys.has(edgeIdOf(edge)));
  if (!removed.length) return;
  if (pathModeState.value) clearPath();
  resetHoverTracking();
  edgesState.value = edgesState.value.filter((edge) => !keys.has(edgeIdOf(edge)));
  if (graph && alive) {
    const renderIds: string[] = [];
    for (const edge of removed) {
      const renderId = renderedEdgeIdOf(edgeIdOf(edge));
      if (renderId) {
        renderIds.push(renderId);
        edgeLookup.delete(renderId);
      }
    }
    if (renderIds.length) graph.removeEdges(renderIds);
  }
  selectedEdges.value = selectedEdges.value.filter((item) => !keys.has(item));
  emit("edges-change", getEdges());
  for (const edge of removed) emit("edge-deleted", { id: edgeIdOf(edge), edge: { ...edge } });
  emitSelection();
};

const updateEdge = (
  target: string | { source: string; target: string },
  patch: Partial<RelationEdge>,
) => {
  const key = edgeIdForTarget(edgesState.value, target);
  const current = edgesState.value.find((edge) => edgeIdOf(edge) === key);
  if (!current) return;
  const next = { ...current, ...patch, source: current.source, target: current.target };
  edgesState.value = edgesState.value.map((edge) =>
    edgeIdOf(edge) === key ? next : edge,
  );
  const renderId = renderedEdgeIdOf(key);
  if (graph && renderId) graph.updateEdgeData(renderId, { ...next });
  emit("edges-change", getEdges());
};

const clear = () => {
  resetHoverTracking();
  nodesState.value = [];
  edgesState.value = [];
  edgeLookup = new Map();
  selectedNodes.value = [];
  selectedEdges.value = [];
  clearPath();
  void pushFullData();
  emit("nodes-change", []);
  emit("edges-change", []);
  emitSelection();
};

/* ---------------- 选择 / 状态 / 视口 API ---------------- */

const select = (ids: string[], state: "selected" | "highlight" | "inactive" = "selected") => {
  if (!graph || !alive) return;
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  for (const raw of ids.map(String)) {
    if (graph.hasNode(raw)) {
      nodeIds.push(raw);
      graph.setItemState(raw, state, true);
    } else {
      const renderId = renderedEdgeIdOf(raw);
      if (renderId && graph.hasEdge(renderId)) {
        edgeIds.push(raw);
        graph.setItemState(renderId, state, true);
      }
    }
  }
  if (state === "selected") {
    selectedNodes.value = nodeIds;
    selectedEdges.value = edgeIds;
    emitSelection();
  }
};

const getSelection = () => ({
  nodes: [...selectedNodes.value],
  edges: [...selectedEdges.value],
  combos: [] as string[],
});

const clearStates = () => {
  if (!graph || !alive) return;
  clearPath();
  clearHover();
  for (const node of graph.getNodes()) graph.clearItemStates(node.id);
  for (const edge of graph.getEdges()) graph.clearItemStates(edge.id);
  selectedNodes.value = [];
  selectedEdges.value = [];
  pathInfoState.value = "";
  emitSelection();
};

const highlightElements = (ids: string[]) => {
  if (!graph || !alive) return;
  for (const raw of ids.map(String)) {
    if (graph.hasNode(raw)) {
      graph.clearItemStates(raw);
      graph.setItemState(raw, "highlight", true);
      continue;
    }
    const renderId = renderedEdgeIdOf(raw);
    if (renderId && graph.hasEdge(renderId)) {
      graph.clearItemStates(renderId);
      graph.setItemState(renderId, "highlight", true);
    }
  }
};

const fitView = () => {
  if (!graph || !alive) return;
  graph.fitView({ padding: 24 });
};

const centerOn = async (id: string) => {
  if (!graph || !alive) return;
  const key = String(id);
  if (!key) return;
  graph.focusItem(key, 24);
};

const focusElements = async (id: string | string[]) => {
  if (!graph || !alive) return;
  const ids = (Array.isArray(id) ? id : [id]).map(String).filter(Boolean);
  if (!ids.length) return;
  graph.focusItem(ids, 40);
};

const shortestPathFromSelection = () => {
  if (selectedNodes.value.length < 2) return null;
  return shortestPath(selectedNodes.value[0], selectedNodes.value[1]);
};

const countEdgeCrossings = (): number => {
  if (!graph || !alive) return 0;
  interface CrossingSegment {
    ends: readonly [string, string];
    a: readonly [number, number];
    b: readonly [number, number];
  }
  const segments: CrossingSegment[] = [];
  for (const edge of edgesState.value) {
    const from = graph.getElementPosition(String(edge.source));
    const to = graph.getElementPosition(String(edge.target));
    if (!from || !to) continue;
    segments.push({
      ends: [String(edge.source), String(edge.target)],
      a: [from.x, from.y],
      b: [to.x, to.y],
    });
  }

  const crosses = (
    p1: readonly [number, number],
    p2: readonly [number, number],
    p3: readonly [number, number],
    p4: readonly [number, number],
  ) => {
    const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
    if (Math.abs(d) < 1e-9) return false;
    const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
    const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
    return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98;
  };

  let total = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      if (segments[i].ends.some((id) => segments[j].ends.includes(id))) continue;
      if (crosses(segments[i].a, segments[i].b, segments[j].a, segments[j].b)) total += 1;
    }
  }
  return total;
};

const selectAll = (): boolean => {
  if (!graph || !alive) return false;
  const nodeIds = nodesState.value
    .map((node) => String(node.id))
    .filter((id) => graph!.hasNode(id));
  const edgeIds = edgesState.value
    .map((edge) => edgeIdOf(edge))
    .filter((id) => Boolean(renderedEdgeIdOf(id)));
  for (const id of nodeIds) graph.setItemState(id, "selected", true);
  for (const id of edgeIds) {
    const renderId = renderedEdgeIdOf(id);
    if (renderId) graph.setItemState(renderId, "selected", true);
  }
  selectedNodes.value = nodeIds;
  selectedEdges.value = edgeIds;
  emitSelection();
  return true;
};

const deleteSelection = (): boolean => {
  const nodeIds = new Set(selectedNodes.value.map(String));
  const edgeKeys = new Set(selectedEdges.value.map(String));
  if (!nodeIds.size && !edgeKeys.size) return false;
  // 先删节点（连带边，事件由 removeNodes 统一抛），再删「仅选中」的边；
  // 已被节点连带删掉的边在 removeEdges 里找不到，不会重复发 edge-deleted。
  if (nodeIds.size) removeNodes([...nodeIds]);
  if (edgeKeys.size) removeEdges([...edgeKeys]);
  return true;
};

/* ---------------- 交互开关 ---------------- */

const setClickSelect = (value: boolean) => {
  clickSelectState.value = value;
  emit("update:clickSelect", value);
};
const setHighlight = (value: boolean) => {
  highlightState.value = value;
  if (!value) clearHover();
  emit("update:highlight", value);
};
const setTooltip = (value: boolean) => {
  tooltipState.value = value;
  rebuildBehaviors();
  emit("update:tooltip", value);
};
const setNodeTooltip = (value: boolean) => {
  nodeTooltipState.value = value;
  rebuildBehaviors();
  emit("update:nodeTooltip", value);
};
const setEdgeTooltip = (value: boolean) => {
  edgeTooltipState.value = value;
  rebuildBehaviors();
  emit("update:edgeTooltip", value);
};

/* ---------------- 生命周期 ---------------- */

const applyLayout = async () => {
  if (!graph || !alive) return;
  graph.setLayout(resolveLiteLayout(layoutState.value, layoutOptionsState.value, props.nodeSize));
  await graph.layout();
  if (!graph || !alive) return;
  fitView();
};

const setLayout = (
  type: string | { type: string; [key: string]: unknown },
  options?: Record<string, unknown>,
) => {
  layoutState.value =
    typeof type === "string"
      ? options
        ? { type, ...options }
        : (type as LayoutType)
      : { ...type };
  emit("update:layout", typeof type === "string" ? type : String(type.type ?? DEFAULT_LAYOUT));
  void applyLayout();
};

const applyTheme = () => {
  colors = readColors();
  if (!graph || !alive) return;
  try {
    graph.updateOptions({
      theme: buildTheme(),
      node: buildNodeConfig(),
      edge: buildEdgeConfig(),
    });
    // updateOptions 只替换配置；refresh 同步重算样式并重绘，保证明暗切换后
    // 分组色 / 文字色 / 边框色立即生效（不重跑布局）。
    graph.refresh();
  } catch {
    /* 画布已销毁（快速切换主题 + 卸载），忽略 */
  }
};

const initGraph = async () => {
  const element = containerRef.value;
  if (!element || graph) return;
  if (slots["node-content"]) {
    console.warn(
      '[ReRelationGraph] engine="g6-lite" 不支持 #node-content（HTML 节点），该插槽仅在 engine="g6" 生效。',
    );
  }
  if (slots["context-menu"]) {
    console.warn(
      '[ReRelationGraph] engine="g6-lite" 不支持右键浮层 #context-menu，该插槽仅在 engine="g6" 生效。',
    );
  }
  if (!supportsWebgl()) {
    errorText.value = "当前环境不支持 WebGL，无法使用 g6-lite 引擎";
    console.error("[ReRelationGraph] g6-lite 需要 WebGL，当前环境不可用");
    return;
  }
  errorText.value = "";
  colors = readColors();
  const built = syncData();
  let instance: Graph;
  try {
    instance = new Graph({
      container: element,
      data: built.data,
      autoFit: false,
      node: buildNodeConfig(),
      edge: buildEdgeConfig(),
      layout: resolveLiteLayout(layoutState.value, layoutOptionsState.value, props.nodeSize),
      behaviors: buildBehaviors(),
      theme: buildTheme(),
      label: { hideOnCollision: false },
    });
  } catch (error) {
    errorText.value = "g6-lite 初始化失败";
    console.error("[ReRelationGraph] g6-lite 初始化失败", error);
    return;
  }
  graph = instance;
  alive = true;
  bindEvents(instance);
  try {
    await instance.render();
  } catch (error) {
    errorText.value = "g6-lite 渲染失败";
    console.error("[ReRelationGraph] g6-lite 渲染失败", error);
    return;
  }
  if (!alive || graph !== instance) return;
  errorText.value = "";
  fitView();
  emit("ready", instance);
};

onMounted(() => {
  requestAnimationFrame(() => {
    void initGraph();
  });
  if (typeof MutationObserver !== "undefined") {
    themeObserver = new MutationObserver(() => applyTheme());
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
  }
});

onBeforeUnmount(() => {
  alive = false;
  themeObserver?.disconnect();
  themeObserver = null;
  clearHover();
  graph?.destroy();
  graph = null;
  edgeLookup = new Map();
});

/* ---------------- props / 状态同步 ---------------- */

watch(
  () => props.nodes,
  (value) => {
    nodesState.value = [...(value ?? [])];
    void pushFullData();
  },
  { deep: true },
);
watch(
  () => props.edges,
  (value) => {
    edgesState.value = [...(value ?? [])];
    void pushFullData();
  },
  { deep: true },
);
watch(
  () => props.layout,
  (value) => {
    if (value != null) {
      layoutState.value = value;
      void applyLayout();
    }
  },
);
watch(
  () => props.layoutOptions,
  (value) => {
    layoutOptionsState.value = { ...(value ?? {}) };
    void applyLayout();
  },
  { deep: true },
);
watch(
  () => props.clickSelect,
  (value) => {
    if (value != null) clickSelectState.value = value;
  },
);
watch(
  () => props.highlight,
  (value) => {
    if (value != null) {
      highlightState.value = value;
      if (!value) clearHover();
    }
  },
);
watch(
  () => props.tooltip,
  (value) => {
    if (value != null) {
      tooltipState.value = value;
      rebuildBehaviors();
    }
  },
);
watch(
  () => props.nodeTooltip,
  (value) => {
    if (value != null) {
      nodeTooltipState.value = value;
      rebuildBehaviors();
    }
  },
);
watch(
  () => props.edgeTooltip,
  (value) => {
    if (value != null) {
      edgeTooltipState.value = value;
      rebuildBehaviors();
    }
  },
);

/* ---------------- 对外实例 API ---------------- */

defineExpose({
  /** 底层 Lite Graph 实例（高级调用用；与 G6 实例不同源） */
  get graph() {
    return graph;
  },
  get layout() {
    const value = layoutState.value;
    return typeof value === "string" ? value : String(value.type ?? DEFAULT_LAYOUT);
  },
  setLayout,
  get layoutOptions() {
    return layoutOptionsState.value;
  },
  get groupType() {
    return "none";
  },
  get groupVisible() {
    return false;
  },
  get groupAutoHidden() {
    return true;
  },
  setGroupType() {
    /* g6-lite 不画分组轮廓 */
  },
  setGroupVisible() {
    /* g6-lite 不画分组轮廓 */
  },
  get clickSelect() {
    return clickSelectState.value;
  },
  get brushSelect() {
    return false;
  },
  get highlight() {
    return highlightState.value;
  },
  get minimap() {
    return false;
  },
  get combo() {
    return false;
  },
  get tooltip() {
    return tooltipState.value;
  },
  get nodeTooltip() {
    return nodeTooltipState.value;
  },
  get edgeTooltip() {
    return edgeTooltipState.value;
  },
  get contextMenu() {
    return null;
  },
  setClickSelect,
  setBrushSelect() {
    /* g6-lite 不支持框选 */
  },
  setHighlight,
  setMinimap() {
    /* g6-lite 没有小地图 */
  },
  setCombo() {
    /* g6-lite 没有 combo 折叠 */
  },
  setTooltip,
  setNodeTooltip,
  setEdgeTooltip,
  closeContextMenu() {
    /* g6-lite 没有右键浮层 */
  },
  select,
  getSelection,
  clearSelection,
  clearStates,
  highlightElements,
  centerOn,
  focus: focusElements,
  shortestPath,
  shortestPathFromSelection,
  clearPath,
  setPathEndpoint,
  get connecting() {
    return false;
  },
  get connectFrom() {
    return "";
  },
  startConnect() {
    /* g6-lite 不支持拖拽连线 */
  },
  cancelConnect() {
    /* g6-lite 不支持拖拽连线 */
  },
  countEdgeCrossings,
  collapseGroup() {
    /* g6-lite 没有 combo 折叠 */
  },
  expandGroup() {
    /* g6-lite 没有 combo 折叠 */
  },
  toggleGroupCollapsed() {
    /* g6-lite 没有 combo 折叠 */
  },
  getCollapsedGroups() {
    return [] as string[];
  },
  isGroupCollapsed() {
    return false;
  },
  getNodes,
  getEdges,
  getNode,
  setNodes,
  setEdges,
  setData,
  addNode: (node: RelationNode) => addNodes(node),
  addNodes,
  removeNode: (id: string) => removeNodes(id),
  removeNodes,
  updateNode,
  addEdge: (edge: RelationEdge) => addEdges(edge),
  addEdges,
  removeEdge: (target: string | { source: string; target: string }) => removeEdges([target]),
  removeEdges,
  updateEdge,
  clear,
  undo() {
    return false;
  },
  redo() {
    return false;
  },
  clearHistory() {
    /* g6-lite 不记录编辑历史 */
  },
  get canUndo() {
    return false;
  },
  get canRedo() {
    return false;
  },
  get history() {
    return { canUndo: false, canRedo: false, undoCount: 0, redoCount: 0, lastAction: "" };
  },
  get pathInfo() {
    return pathInfoState.value;
  },
  get pathActive() {
    return pathModeState.value;
  },
  get pathFrom() {
    return pathFromState.value;
  },
  get pathTo() {
    return pathToState.value;
  },
  get pathPicking() {
    return false;
  },
  get shortcuts() {
    return {};
  },
  deleteSelection,
  selectAll,
  fitView,
});
</script>

<template>
  <div
    class="rrg-lite"
    :style="{ height: typeof height === 'number' ? height + 'px' : height }"
  >
    <div ref="containerRef" class="rrg-lite__canvas"></div>
    <div v-if="errorText" class="rrg-lite__empty">{{ errorText }}</div>
    <div v-else-if="!nodesState.length" class="rrg-lite__empty">{{ emptyText }}</div>
  </div>
</template>

<style scoped>
.rrg-lite {
  position: relative;
  width: 100%;
  min-height: 300px;
}

.rrg-lite__canvas {
  width: 100%;
  height: 100%;
  min-height: 300px;
  overflow: hidden;
}

/* 空态占位：居中、不拦截鼠标（画布仍可拖动平移） */
.rrg-lite__empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 24px;
  font-size: 13px;
  line-height: 1.6;
  text-align: center;
  color: var(--text-secondary);
  pointer-events: none;
}
</style>
