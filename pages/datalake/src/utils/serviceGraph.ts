/**
 * 数据湖服务编排图构建：采集器 → 管线处理段（逐处理器子进程）→ Sink → 订阅。
 *
 * 节点坐标按列手排（采集器列 → 处理段列 → Sink 列 → 订阅列），不依赖自动布局。
 * 两种口径：
 *  - 完整口径（服务配置页）：展示配置里的全部处理器、全部 Sink、匹配的订阅客户端；
 *  - 紧凑口径（驾驶舱 / 服务管理卡片脉搏）：每列最多保留 3 个最活跃节点，
 *    与后端「每 2 秒 services 快照」同源，前端只负责把计数贴到节点摘要上。
 */
import type { FlowEdge, FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import { PIPELINE_STAGES, STAGE_LABELS, readPipelineSinks, readPipelineStages } from "./pipelineForm";
import type { DatalakeSink, DlService, DlSubscription } from "../types/datalake";

/** 节点类型目录（颜色全部取 koi 令牌，暗色自动跟随） */
export const dlNodeTypes: FlowNodeTypeDef[] = [
  { type: "collector", label: "采集器", color: "var(--brand-500)" },
  { type: "stage-filter", label: "过滤", color: "var(--status-warning)" },
  { type: "stage-parser", label: "解析", color: "var(--brand-400)" },
  { type: "stage-cleaner", label: "清洗", color: "var(--status-success)" },
  { type: "stage-standardizer", label: "标准化", color: "var(--brand-300)" },
  { type: "stage-decision", label: "决策", color: "var(--brand-600)" },
  { type: "stage-pass", label: "直通", color: "var(--text-tertiary)" },
  { type: "stage", label: "处理段", color: "var(--brand-400)" },
  { type: "sink", label: "Sink", color: "var(--brand-600)" },
  { type: "subscriber", label: "订阅", color: "var(--sev-p3-text)" },
];

/** 节点业务元信息键（放在 node.data 里供点击定位配置） */
export type ServiceNodeKind = "collector" | "stage" | "sink" | "subscriber";

export interface ServiceGraphOptions {
  /** 紧凑脉搏：每列最多 maxPerColumn 个节点（默认 3） */
  compact?: boolean;
  maxPerColumn?: number;
}

export interface ServiceGraphResult {
  data: FlowGraphData;
  /** 因紧凑口径被折叠的节点数量（0 表示全部展示） */
  hidden: number;
}

/** 列间距（节点宽 216，列距 300 → 连线横向净空 84px） */
const COLUMN_GAP = 300;

/** 行高（像素） */
const ROW_GAP = 86;

/** 解析管线 DSL（失败返回空对象） */
function parseDsl(dsl?: string): Record<string, unknown> {
  if (!dsl) return {};
  try {
    const value: unknown = JSON.parse(dsl);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function collectorCount(status?: Record<string, unknown> | null): number {
  if (!status) return 0;
  const value = status.received ?? status.eventCount;
  return typeof value === "number" ? value : 0;
}

interface ProcessorEntry {
  id: string;
  stage: string;
  type: string;
  order: number;
}

/** 展开管线处理段：每个处理器一个子进程节点（按 PIPELINE_STAGES 顺序）。 */
function processorsOf(dsl?: string): ProcessorEntry[] {
  const stages = readPipelineStages(parseDsl(dsl));
  const list: ProcessorEntry[] = [];
  for (const stage of PIPELINE_STAGES) {
    const items = (stages[stage] ?? []).filter((item) => item.type);
    items.forEach((item, index) => {
      list.push({ id: `stage-${stage}-${index}`, stage, type: item.type, order: list.length + 1 });
    });
  }
  return list;
}

/**
 * 构建单个服务的全景图（采集器 → 处理段逐处理器 → Sink → 订阅客户端）。
 *
 * @param service     服务定义（含实时 runtime）
 * @param dsl         绑定的管线 DSL 原文
 * @param subscribers 订阅客户端清单（实时/广播口径，匹配 realtime Sink 时展开）
 * @param sinks       已注册 Sink（标注是否注册）
 * @param options     紧凑口径选项
 * @returns 图数据与被折叠节点数
 */
export function buildServiceGraph(
  service: DlService,
  dsl: string | undefined,
  subscribers: DlSubscription[] = [],
  sinks: DatalakeSink[] = [],
  options: ServiceGraphOptions = {},
): ServiceGraphResult {
  const compact = Boolean(options.compact);
  const maxPerColumn = Math.max(1, options.maxPerColumn ?? 3);
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  let hidden = 0;

  const runtime = service.runtime;
  const delivered = runtime?.delivered ?? 0;
  const received = runtime?.received ?? 0;
  const failed = runtime?.failed ?? 0;

  // ---------- 采集器列 ----------
  const runtimeCollectors = runtime?.collectors ?? [];
  const specs = service.collectors ?? [];
  const collectorEntries = specs.map((spec, index) => {
    const live = runtimeCollectors[index];
    const count = collectorCount(live?.status);
    return { spec, index, live, count, running: live ? live.running !== false : Boolean(runtime?.running) };
  });
  const orderedCollectors = compact
    ? [...collectorEntries].sort((a, b) => Number(b.running) - Number(a.running) || b.count - a.count || a.index - b.index)
    : collectorEntries;
  const shownCollectors = compact ? orderedCollectors.slice(0, maxPerColumn) : orderedCollectors;
  hidden += collectorEntries.length - shownCollectors.length;
  const collectorIds: string[] = [];
  shownCollectors.forEach((entry, row) => {
    const kind = entry.spec.kind === "active" ? "主动" : "被动";
    const id = `collector-${entry.index}`;
    collectorIds.push(id);
    const summary = !entry.running
      ? "未运行"
      : entry.count > 0
        ? `收 ${entry.count}${failed > 0 && entry.index === 0 ? ` · 失败 ${failed}` : ""}`
        : `运行中${entry.index === 0 && received > 0 ? ` · 收 ${received}` : ""}`;
    nodes.push({
      id,
      type: "collector",
      label: `${kind} ${entry.spec.type}`,
      x: 0,
      y: row * ROW_GAP,
      data: { nodeKind: "collector", index: entry.index, presentation: { summary } },
    });
  });
  if (collectorIds.length === 0) {
    collectorIds.push("collector-none");
    nodes.push({
      id: "collector-none",
      type: "collector",
      label: "无采集器",
      x: 0,
      y: 0,
      data: { nodeKind: "collector", index: -1, presentation: { summary: "请添加采集器" } },
    });
  }

  // ---------- 处理段列（逐处理器子进程；没有处理器时给「直通」节点） ----------
  const processors = processorsOf(dsl);
  const stageIds: string[] = [];
  let stageColumn = 1;
  if (processors.length === 0) {
    const id = "stage-pass";
    stageIds.push(id);
    nodes.push({
      id,
      type: "stage-pass",
      label: "直通",
      x: stageColumn * COLUMN_GAP,
      y: 0,
      data: { nodeKind: "stage", stage: "pass", index: 0, presentation: { summary: "全部通过" } },
    });
    stageColumn += 1;
  } else {
    // 处理段按「段」分列：同段内多个处理器同列换行，保持流水线阶段感
    const byStage = new Map<string, ProcessorEntry[]>();
    processors.forEach((item) => {
      const list = byStage.get(item.stage) ?? [];
      list.push(item);
      byStage.set(item.stage, list);
    });
    let remainingBudget = compact ? maxPerColumn : Number.POSITIVE_INFINITY;
    for (const stage of PIPELINE_STAGES) {
      const items = byStage.get(stage) ?? [];
      if (!items.length) continue;
      const showCount = Math.min(items.length, remainingBudget);
      const shown = items.slice(0, showCount);
      hidden += items.length - shown.length;
      remainingBudget -= shown.length;
      if (!shown.length) break;
      shown.forEach((item, row) => {
        stageIds.push(item.id);
        nodes.push({
          id: item.id,
          type: `stage-${stage}`,
          label: `${STAGE_LABELS[stage] ?? stage} · ${item.type}`,
          x: stageColumn * COLUMN_GAP,
          y: row * ROW_GAP,
          data: { nodeKind: "stage", stage, index: row, presentation: { summary: `步骤 ${item.order}` } },
        });
      });
      stageColumn += 1;
    }
  }

  // ---------- Sink 列 ----------
  const pipelineSinks = readPipelineSinks(parseDsl(dsl)).filter((sink) => sink.type);
  const sinkEntries = pipelineSinks.map((sink, index) => ({
    sink,
    index,
    registered: sinks.some((item) => item.type === sink.type),
  }));
  const orderedSinks = compact
    ? [...sinkEntries].sort((a, b) => Number(b.sink.type === "realtime") - Number(a.sink.type === "realtime") || Number(b.registered) - Number(a.registered) || a.index - b.index)
    : sinkEntries;
  const shownSinks = compact ? orderedSinks.slice(0, maxPerColumn) : orderedSinks;
  hidden += sinkEntries.length - shownSinks.length;
  const sinkIds: string[] = [];
  shownSinks.forEach((entry, row) => {
    const id = `sink-${entry.index}`;
    sinkIds.push(id);
    const summary = entry.sink.type === "realtime"
      ? `实时广播${delivered > 0 ? ` · 投 ${delivered}` : ""}`
      : entry.registered
        ? `${delivered > 0 ? `投 ${delivered}` : "已注册"}`
        : "未注册";
    nodes.push({
      id,
      type: "sink",
      label: entry.sink.type,
      x: stageColumn * COLUMN_GAP,
      y: row * ROW_GAP,
      data: { nodeKind: "sink", index: entry.index, sinkType: entry.sink.type, presentation: { summary } },
    });
  });
  if (sinkIds.length === 0) {
    sinkIds.push("sink-none");
    nodes.push({
      id: "sink-none",
      type: "sink",
      label: "无投递目标",
      x: stageColumn * COLUMN_GAP,
      y: 0,
      data: { nodeKind: "sink", index: -1, sinkType: "", presentation: { summary: "请新增 Sink" } },
    });
  }

  // ---------- 订阅列（仅当管线挂了 realtime Sink） ----------
  const realtimeEntry = sinkEntries.find((entry) => entry.sink.type === "realtime");
  let subscriberColumn = stageColumn + 1;
  const subscriberIds: string[] = [];
  if (realtimeEntry) {
    const orderedSubs = compact
      ? [...subscribers].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.offset ?? 0) - (a.offset ?? 0))
      : subscribers;
    const shownSubs = compact ? orderedSubs.slice(0, maxPerColumn) : orderedSubs;
    hidden += subscribers.length - shownSubs.length;
    shownSubs.forEach((sub, row) => {
      const id = `sub-${sub.subscriberId}`;
      subscriberIds.push(id);
      nodes.push({
        id,
        type: "subscriber",
        label: sub.subscriberId,
        x: subscriberColumn * COLUMN_GAP,
        y: row * ROW_GAP,
        data: {
          nodeKind: "subscriber",
          subscriberId: sub.subscriberId,
          presentation: {
            summary: subscribers.length > 0
              ? `${sub.enabled ? "启用" : "已禁用"}${(sub.offset ?? 0) > 0 ? ` · 位点 ${sub.offset}` : ""}`
              : "等待 SPI 注册",
          },
        },
      });
    });
    if (subscriberIds.length === 0) {
      const id = "sub-none";
      subscriberIds.push(id);
      nodes.push({
        id,
        type: "subscriber",
        label: "无订阅客户端",
        x: subscriberColumn * COLUMN_GAP,
        y: 0,
        data: { nodeKind: "subscriber", subscriberId: "", presentation: { summary: "等待 SPI 注册" } },
      });
    }
    subscriberColumn += 1;
  }

  // ---------- 连线 ----------
  const firstTarget = stageIds[0] ?? sinkIds[0];
  for (const collectorId of collectorIds) {
    edges.push({ id: `e-${collectorId}-${firstTarget}`, from: collectorId, to: firstTarget, kind: "normal" });
  }
  for (let i = 0; i < stageIds.length - 1; i += 1) {
    edges.push({ id: `e-${stageIds[i]}-${stageIds[i + 1]}`, from: stageIds[i], to: stageIds[i + 1], kind: "normal" });
  }
  const lastStage = stageIds[stageIds.length - 1] ?? collectorIds[0];
  if (stageIds.length === 0) {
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
  if (realtimeEntry && subscriberIds.length) {
    const realtimeId = `sink-${realtimeEntry.index}`;
    if (sinkIds.includes(realtimeId)) {
      for (const subId of subscriberIds) {
        edges.push({ id: `e-${realtimeId}-${subId}`, from: realtimeId, to: subId, kind: "condition" });
      }
    }
  }
  return { data: { nodes, edges }, hidden };
}

/**
 * 构建单条管线的编排图（不含采集器与订阅；逐处理器子进程 + 直通 + Sink）。
 *
 * @param dsl 管线 DSL 原文
 * @returns ReFlowGraph 数据
 */
export function buildPipelineGraph(dsl: string | undefined): FlowGraphData {
  const processors = processorsOf(dsl);
  const pipelineSinks = readPipelineSinks(parseDsl(dsl)).filter((sink) => sink.type);
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const stageIds: string[] = [];
  let column = 0;
  if (processors.length === 0) {
    nodes.push({ id: "stage-pass", type: "stage-pass", label: "直通", x: 0, y: 0, data: { presentation: { summary: "全部通过" } } });
    stageIds.push("stage-pass");
    column = 1;
  } else {
    const byStage = new Map<string, ProcessorEntry[]>();
    processors.forEach((item) => {
      const list = byStage.get(item.stage) ?? [];
      list.push(item);
      byStage.set(item.stage, list);
    });
    for (const stage of PIPELINE_STAGES) {
      const items = byStage.get(stage) ?? [];
      if (!items.length) continue;
      items.forEach((item, row) => {
        stageIds.push(item.id);
        nodes.push({
          id: item.id,
          type: `stage-${stage}`,
          label: `${STAGE_LABELS[stage] ?? stage} · ${item.type}`,
          x: column * COLUMN_GAP,
          y: row * ROW_GAP,
          data: { nodeKind: "stage", stage, index: row, presentation: { summary: `步骤 ${item.order}` } },
        });
      });
      column += 1;
    }
  }
  const sinkIds: string[] = [];
  pipelineSinks.forEach((sink, index) => {
    const id = `sink-${index}`;
    sinkIds.push(id);
    nodes.push({ id, type: "sink", label: sink.type, x: column * COLUMN_GAP, y: index * ROW_GAP, data: { nodeKind: "sink", index, sinkType: sink.type } });
  });
  if (sinkIds.length === 0) {
    nodes.push({ id: "sink-none", type: "sink", label: "无投递目标", x: column * COLUMN_GAP, y: 0, data: { nodeKind: "sink", index: -1, sinkType: "" } });
  }
  for (let i = 0; i < stageIds.length - 1; i += 1) {
    edges.push({ id: `e-${stageIds[i]}-${stageIds[i + 1]}`, from: stageIds[i], to: stageIds[i + 1], kind: "normal" });
  }
  const last = stageIds[stageIds.length - 1];
  if (last) {
    for (const sinkId of sinkIds.length ? sinkIds : ["sink-none"]) {
      edges.push({ id: `e-${last}-${sinkId}`, from: last, to: sinkId, kind: "normal" });
    }
  }
  return { nodes, edges };
}

/** 从紧凑脉搏里取「活动的前 N 条连线」用于 ReFlowGraph 实时动画（默认 3 条）。 */
export function topActiveEdgeIds(data: FlowGraphData, limit = 3): string[] {
  const normal = data.edges.filter((edge) => edge.kind === "normal" || edge.kind === "condition");
  // 优先点亮「通向 Sink / 订阅」的下游连线，更接近数据出湖的真实活动
  const score = (edge: FlowEdge): number => {
    const target = data.nodes.find((node) => node.id === edge.to);
    const kind = target?.data?.nodeKind;
    return kind === "subscriber" ? 0 : kind === "sink" ? 1 : kind === "stage" ? 2 : 3;
  };
  return [...normal].sort((a, b) => score(a) - score(b)).slice(0, limit).map((edge) => edge.id);
}
