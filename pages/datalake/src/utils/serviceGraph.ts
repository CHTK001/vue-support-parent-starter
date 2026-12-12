/**
 * 数据湖服务编排图构建：把「服务的采集器 + 管线各段 + Sink + 订阅」拼成 ReFlowGraph 数据。
 *
 * 节点坐标按列手排（采集器列 → 处理段列 → Sink 列 → 订阅列），
 * 不依赖自动布局，保证总览页多个服务的图形态一致、可横向扫读。
 */
import type { FlowEdge, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import { PIPELINE_STAGES, STAGE_LABELS, readPipelineSinks, readPipelineStages } from "./pipelineForm";
import type { DatalakeSink, DlService } from "../types/datalake";

/** 数据湖图的节点类型目录（ReFlowGraph 只渲染登记过的 type） */
export const dlNodeTypes: FlowNodeTypeDef[] = [
  { type: "collector", label: "采集器" },
  { type: "stage", label: "处理段" },
  { type: "sink", label: "Sink" },
  { type: "subscriber", label: "订阅" },
];

/**
 * 列间距（相邻列原点横向间隔）。节点宽 216、列间距 340 时净间隙只有 124：
 * fit() 的缩放是按内容包围盒算的且封顶 1.2，3440px 宽的长链在 1200px 容器里只剩
 * 0.33 倍率，124px 间隙被压到约 41px，连线横段被箭头和端口圆吞掉。
 *
 * 解法不是继续拉大间距（总宽发散会同比压小整图），而是让卡片按「内容宽」整体
 * 宽度：`DlFlowGraph` 挂载后先 `fit()` 看全图，再按最小可读缩放（0.6）算出
 * 需横向滚动的宽度，把节点间距直接放大到该宽度。scale >= 0.6 时每条边横段
 * 长度 = 间距 − 216，间距取 350 → 屏幕上至少 80px，箭头/端口圆不再吞线。
 */
const COLUMN_GAP = 350;

/** 行高（像素） */
const ROW_GAP = 100;

/** 解析管线 DSL（失败返回空对象，图退化为只有采集器/Sink） */
function parseDsl(dsl?: string): Record<string, unknown> {
  if (!dsl) return {};
  try {
    const value: unknown = JSON.parse(dsl);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** 采集器计数（被动取 received，主动取 eventCount） */
function collectorCount(status?: Record<string, unknown> | null): number {
  if (!status) return 0;
  const value = status.received ?? status.eventCount;
  return typeof value === "number" ? value : 0;
}

/**
 * 构建单个服务的全景图。
 *
 * @param service         服务（含运行时）
 * @param dsl             绑定的管线 DSL 原文
 * @param subscriberCount 订阅器数量（有 realtime Sink 时挂一个订阅节点）
 * @param sinks           已注册 Sink（用于标注是否注册）
 * @returns ReFlowGraph 数据
 */
export function buildServiceGraph(
  service: DlService,
  dsl: string | undefined,
  subscriberCount: number,
  sinks: DatalakeSink[],
): FlowGraphData {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const base = parseDsl(dsl);
  const stages = readPipelineStages(base);
  const pipelineSinks = readPipelineSinks(base);

  // 采集器列
  const runtimeCollectors = service.runtime?.collectors ?? [];
  const specs = service.collectors ?? [];
  const collectorIds: string[] = [];
  specs.forEach((spec, index) => {
    const runtime = runtimeCollectors[index];
    const kind = spec.kind === "active" ? "主动" : "被动";
    const live = collectorCount(runtime?.status);
    const id = `collector-${index}`;
    collectorIds.push(id);
    nodes.push({
      id,
      type: "collector",
      label: `${kind} ${spec.type}${live > 0 ? ` · ${live}` : ""}`,
      x: 0,
      y: index * ROW_GAP,
    });
  });
  if (collectorIds.length === 0) {
    collectorIds.push("collector-none");
    nodes.push({ id: "collector-none", type: "collector", label: "无采集器", x: 0, y: 0 });
  }

  // 处理段列
  const stageIds: string[] = [];
  let stageColumn = 1;
  for (const stage of PIPELINE_STAGES) {
    const items = (stages[stage] ?? []).filter((item) => item.type);
    if (!items.length) continue;
    const id = `stage-${stage}`;
    stageIds.push(id);
    nodes.push({
      id,
      type: "stage",
      label: `${STAGE_LABELS[stage] ?? stage} ${items.map((item) => item.type).join(" / ")}`,
      x: stageColumn * COLUMN_GAP,
      y: 0,
    });
    stageColumn += 1;
  }

  // Sink 列
  const sinkIds: string[] = [];
  const sinkColumn = stageColumn;
  pipelineSinks.filter((sink) => sink.type).forEach((sink, index) => {
    const id = `sink-${index}`;
    sinkIds.push(id);
    const registered = sinks.some((item) => item.type === sink.type);
    nodes.push({
      id,
      type: "sink",
      label: `${sink.type}${registered ? "" : "（未注册）"}`,
      x: sinkColumn * COLUMN_GAP,
      y: index * ROW_GAP,
    });
  });
  if (sinkIds.length === 0) {
    sinkIds.push("sink-none");
    nodes.push({ id: "sink-none", type: "sink", label: "无投递目标", x: sinkColumn * COLUMN_GAP, y: 0 });
  }

  // 订阅列：只有管线挂了 realtime 且确实有订阅器时才出现
  const hasRealtime = pipelineSinks.some((sink) => sink.type === "realtime");
  let subscriberId: string | null = null;
  if (hasRealtime && subscriberCount > 0) {
    subscriberId = "subscriber-all";
    nodes.push({
      id: subscriberId,
      type: "subscriber",
      label: `订阅 ${subscriberCount}`,
      x: (sinkColumn + 1) * COLUMN_GAP,
      y: 0,
    });
  }

  // 连线：采集器 → 首段；各段串联；末段 → 各 Sink；realtime → 订阅
  const firstTarget = stageIds[0] ?? sinkIds[0];
  for (const collectorId of collectorIds) {
    edges.push({ id: `e-${collectorId}-${firstTarget}`, from: collectorId, to: firstTarget, kind: "normal" });
  }
  for (let i = 0; i < stageIds.length - 1; i += 1) {
    edges.push({ id: `e-${stageIds[i]}-${stageIds[i + 1]}`, from: stageIds[i], to: stageIds[i + 1], kind: "normal" });
  }
  const lastStage = stageIds[stageIds.length - 1] ?? collectorIds[0];
  if (stageIds.length === 0) {
    // 没有处理段：采集器直接连 Sink
    edges.length = 0;
    for (const collectorId of collectorIds) {
      for (const sinkId of sinkIds) {
        edges.push({ id: `e-${collectorId}-${sinkId}`, from: collectorId, to: sinkId, kind: "normal" });
      }
    }
  } else {
    for (const sinkId of sinkIds) {
      edges.push({ id: `e-${lastStage}-${sinkId}`, from: lastStage, to: sinkId, kind: "normal" });
    }
  }
  if (subscriberId) {
    const realtimeIndex = pipelineSinks.findIndex((sink) => sink.type === "realtime");
    const realtimeId = sinkIds[realtimeIndex] ?? sinkIds[0];
    if (realtimeId) {
      edges.push({ id: `e-${realtimeId}-${subscriberId}`, from: realtimeId, to: subscriberId, kind: "condition" });
    }
  }
  return { nodes, edges };
}

/**
 * 构建单条管线的编排图（不含采集器与订阅）。
 *
 * @param dsl 管线 DSL 原文
 * @returns ReFlowGraph 数据
 */
export function buildPipelineGraph(dsl: string | undefined): FlowGraphData {
  const base = parseDsl(dsl);
  const stages = readPipelineStages(base);
  const pipelineSinks = readPipelineSinks(base);
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const stageIds: string[] = [];
  let column = 0;
  for (const stage of PIPELINE_STAGES) {
    const items = (stages[stage] ?? []).filter((item) => item.type);
    if (!items.length) continue;
    const id = `stage-${stage}`;
    stageIds.push(id);
    nodes.push({
      id,
      type: "stage",
      label: `${STAGE_LABELS[stage] ?? stage} ${items.map((item) => item.type).join(" / ")}`,
      x: column * COLUMN_GAP,
      y: 0,
    });
    column += 1;
  }
  const sinkIds: string[] = [];
  pipelineSinks.filter((sink) => sink.type).forEach((sink, index) => {
    const id = `sink-${index}`;
    sinkIds.push(id);
    nodes.push({ id, type: "sink", label: sink.type, x: column * COLUMN_GAP, y: index * ROW_GAP });
  });
  if (nodes.length === 0) {
    nodes.push({ id: "empty", type: "stage", label: "未配置编排", x: 0, y: 0 });
  }
  for (let i = 0; i < stageIds.length - 1; i += 1) {
    edges.push({ id: `e-${stageIds[i]}-${stageIds[i + 1]}`, from: stageIds[i], to: stageIds[i + 1], kind: "normal" });
  }
  if (stageIds.length && sinkIds.length) {
    const last = stageIds[stageIds.length - 1];
    for (const sinkId of sinkIds) {
      edges.push({ id: `e-${last}-${sinkId}`, from: last, to: sinkId, kind: "normal" });
    }
  } else if (!stageIds.length && sinkIds.length) {
    edges.push({ id: `e-empty-${sinkIds[0]}`, from: "empty", to: sinkIds[0], kind: "normal" });
  }
  return { nodes, edges };
}
