/**
 * G6 Lite 引擎的数据 / 布局适配（纯函数，便于单测）。
 *
 * <p>只做「业务契约 → Lite GraphData」的确定性转换，不碰 DOM 与实例：
 * 这样布局映射、边 id 去重、悬空边过滤都能在 node 环境直接断言。</p>
 */
import type { GraphData, GraphEdge, LayoutConfig } from "@antv/g6-lite";
import { DEFAULT_LAYOUT, type LayoutType } from "./layouts";
import type { RelationEdge, RelationNode } from "./G6Graph.vue";

/** 边 id：显式 id 优先，否则 `${source}-${target}`（与 G6 核心同口径） */
export const edgeIdOf = (edge: RelationEdge): string =>
  String(edge.id ?? `${edge.source}-${edge.target}`);

/** Lite 引擎原生支持的布局 */
export const LITE_LAYOUTS = new Set([
  "circular",
  "concentric",
  "dagre",
  "d3-force",
  "force",
  "force-atlas2",
  "fruchterman",
  "grid",
]);

/**
 * G6 布局名 → Lite 布局名。
 *
 * <p>语义接近的映射到同一算法；Lite 没有对应实现的（分组 / 鱼骨 / 树类 / 辐射 / MDS）
 * 统一降级，保证「换引擎不白屏」，具体降级目标见下表。</p>
 */
export const LITE_LAYOUT_ALIAS: Record<string, string> = {
  group: "grid",
  fishbone: "dagre",
  mindmap: "dagre",
  "compact-box": "dagre",
  dendrogram: "dagre",
  indented: "dagre",
  "antv-dagre": "dagre",
  radial: "concentric",
  mds: "force-atlas2",
  random: "grid",
};

/** 归一化布局名（未知布局回落 grid，确定性优先于随机） */
export const liteLayoutName = (g6Type: string): string =>
  LITE_LAYOUT_ALIAS[g6Type] ?? (LITE_LAYOUTS.has(g6Type) ? g6Type : "grid");

/**
 * 组装 Lite 布局配置。
 *
 * <p>{@code layoutOptions} 同名键优先；dagre 的 {@code direction} 转成
 * {@code rankdir}，并补上节点占位，避免分层布局把所有节点当 0 尺寸叠在一起。</p>
 */
export const resolveLiteLayout = (
  layout: LayoutType | { type: string; [key: string]: unknown } | undefined,
  layoutOptions: Record<string, unknown> | undefined,
  nodeSize: number,
): LayoutConfig => {
  const raw = layout ?? DEFAULT_LAYOUT;
  const base: Record<string, unknown> =
    typeof raw === "string" ? { type: raw } : { ...(raw as Record<string, unknown>) };
  const g6Type = String(base.type ?? DEFAULT_LAYOUT);
  delete base.type;
  const merged: Record<string, unknown> = { ...base, ...(layoutOptions ?? {}) };
  const type = liteLayoutName(g6Type);
  if (type === "dagre") {
    if (merged.direction != null && merged.rankdir == null) merged.rankdir = merged.direction;
    delete merged.direction;
    if (merged.nodesep == null) merged.nodesep = 30;
    if (merged.ranksep == null) merged.ranksep = 60;
    merged.nodeSize = [nodeSize, nodeSize];
  }
  if (type === "concentric" && merged.nodeSize == null) merged.nodeSize = [nodeSize, nodeSize];
  if (type === "circular" && merged.nodeSize == null) merged.nodeSize = [nodeSize, nodeSize];
  return { type, ...merged } as LayoutConfig;
};

/** Lite 渲染数据 + 渲染边 id → 业务边 的索引 */
export interface LiteData {
  data: GraphData;
  edgeLookup: Map<string, RelationEdge>;
}

/**
 * 业务数据 → Lite GraphData。
 *
 * <p>悬空边（两端节点不存在）不交给引擎：Lite 对缺失端点会抛错，整图渲染会失败；
 * 同一对节点间的平行边按 {@code id#1} 递增去重，事件回参再经 {@link LiteData.edgeLookup}
 * 映射回业务边。</p>
 */
export const buildLiteData = (
  nodes: RelationNode[],
  edges: RelationEdge[],
): LiteData => {
  const nodeIds = new Set<string>();
  const liteNodes: GraphData["nodes"] = [];
  for (const node of nodes) {
    const id = String(node?.id ?? "");
    // Lite 的节点 id 必须唯一且非空；重复 / 空 id 会让引擎拒绝整图渲染。
    if (!id || nodeIds.has(id)) continue;
    nodeIds.add(id);
    liteNodes.push({ id, data: { ...node } });
  }
  const edgeLookup = new Map<string, RelationEdge>();
  const used = new Set<string>();
  const liteEdges: GraphEdge[] = [];
  for (const edge of edges) {
    const source = String(edge.source);
    const target = String(edge.target);
    if (!nodeIds.has(source) || !nodeIds.has(target)) continue;
    const base = edgeIdOf(edge);
    let renderId = base;
    let index = 1;
    while (used.has(renderId)) renderId = `${base}#${index++}`;
    used.add(renderId);
    edgeLookup.set(renderId, edge);
    liteEdges.push({
      id: renderId,
      source,
      target,
      data: { ...edge },
    });
  }
  return {
    data: {
      nodes: liteNodes,
      edges: liteEdges,
    },
    edgeLookup,
  };
};

/**
 * 把「边定位参数」统一成业务边 id。
 *
 * <p>支持边 id、{@code "source-target"} 简写、{@code { source, target }} 对象；
 * 对象写法按两端反查，避免边 id 自带连字符时拆错。</p>
 */
export const edgeIdForTarget = (
  edges: RelationEdge[],
  target: string | { source: string; target: string },
): string => {
  if (typeof target === "string") {
    const exact = edges.find((edge) => edgeIdOf(edge) === target);
    return exact ? edgeIdOf(exact) : target;
  }
  const hit = edges.find(
    (edge) =>
      String(edge.source) === String(target.source) &&
      String(edge.target) === String(target.target),
  );
  return hit ? edgeIdOf(hit) : `${String(target.source)}-${String(target.target)}`;
};
