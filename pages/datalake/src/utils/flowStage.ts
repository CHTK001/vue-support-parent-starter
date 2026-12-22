/**
 * 服务编排的「舞台模型」：把真实数据（服务 + 管线 DSL + 已注册 Sink + 订阅）整理成
 * 与布局无关的节点清单，供 ReFlowGraph 的两种舞台布局（星轨 / 蓝图）共用。
 *
 * 数据源仍是 `buildServiceGraph`（保证与驾驶舱脉搏、旧版编排图同一口径、同一批节点 id），
 * 这里只做展示层拆解：主标签、副标签（impl）、字形、状态与占位节点标记。
 */
import type { FlowNode } from "@repo/ui/re-flow-graph";
import { buildServiceGraph, type ServiceNodeKind } from "./serviceGraph";
import { PIPELINE_STAGES, STAGE_LABELS } from "./pipelineForm";
import type { DatalakeSink, DlService, DlSubscription } from "../types/datalake";

/** ReFlowGraph 的两种布局方式（来自设计探索方案 02 / 04） */
export type StageLayout = "orbit" | "blueprint";

export const STAGE_LAYOUTS: Array<{ key: StageLayout; label: string; en: string; hint: string }> = [
  { key: "orbit", label: "星轨", en: "Orbit", hint: "径向同心环：采集 → 处理 → Sink → 订阅卫星" },
  { key: "blueprint", label: "蓝图", en: "Blueprint", hint: "工程图纸：正交折线、零件编号与尺寸标注" },
];

export interface StageItem {
  /** 与 buildServiceGraph 一致的节点 id：collector-0 / stage-filter-0 / sink-0 / sub-xxx */
  id: string;
  kind: ServiceNodeKind;
  /** 处理段 key（filter/parser/cleaner/standardizer/decision/pass） */
  stage?: string;
  stageLabel?: string;
  /** 原始下标：采集器 / Sink 的配置 index，处理器的段内序号 */
  index: number;
  /** 主标签（节点上最大的一行字） */
  label: string;
  /** 副标签（实现 / 类型） */
  impl: string;
  /** 状态摘要（来自图节点 presentation.summary） */
  summary: string;
  /** 单字字形（布局里的圆形/方块徽标） */
  glyph: string;
  /** 是否启用（订阅客户端禁用 / Sink 未注册时为 false） */
  enabled: boolean;
  /** Sink 是否已注册到运行时 */
  registered: boolean;
  /** 占位节点（无采集器 / 直通 / 无投递目标 / 无订阅客户端） */
  placeholder: boolean;
  /** 节点对应的订阅客户端 id（仅 subscriber） */
  subscriberId?: string;
  raw: FlowNode;
}

/** 打开 ReDrawer 时回填的初始值（从真实服务 / DSL 条目拆出） */
export interface NodeInitial {
  /** 处理节点：所属阶段；采集器：passive / active */
  stage?: string;
  /** 处理节点：实现名（DSL 里的 name）；采集器 / Sink：类型 */
  impl?: string;
  collectorKind?: "passive" | "active";
  sources?: string[];
  /** 除 name / type 外的其余 DSL 字段，或采集器 config */
  config?: Record<string, unknown>;
}

/** ReDrawer 提交给宿主的表单载荷 */
export interface NodeDrawerForm {
  kind: "collector" | "stage" | "sink";
  stage: string;
  impl: string;
  sinkType: string;
  collectorKind: "passive" | "active";
  collectorType: string;
  sourcesText: string;
  /** 解析后的 JSON 对象（处理节点为除 name 外的参数；Sink 为除 type 外的参数） */
  config: Record<string, unknown>;
}

/**
 * 节点实时进度状态（布局只消费结论，不自己推导）：
 *  - passed：已通过（绿色）
 *  - active：正在经过（橙色）
 *  - failed：失败（红色）
 *  - warn：有异常（黄色）
 */
export type StageNodeState = "passed" | "active" | "failed" | "warn";

/** 节点 id → 进度状态；缺省表示空闲/未经过 */
export type StageNodeStates = Record<string, StageNodeState | undefined>;

export interface StageGroup {
  key: string;
  label: string;
  items: StageItem[];
}

export interface StageEdge {
  from: string;
  to: string;
  /** 订阅连线（realtime → subscriber） */
  subscriber?: boolean;
}

export interface StageModel {
  serviceId: string;
  serviceName: string;
  pipelineId: string;
  running: boolean;
  degraded: boolean;
  collectors: StageItem[];
  stages: StageGroup[];
  /** 全部处理段节点（按管线顺序；含直通占位） */
  stageItems: StageItem[];
  sinks: StageItem[];
  subscribers: StageItem[];
  all: StageItem[];
  edges: StageEdge[];
}

const SINK_GLYPH: Record<string, string> = { realtime: "播", history: "史", statistic: "统", jdbc: "仓", log: "志", http: "推", kafka: "流" };

function stageGlyph(stage?: string): string {
  switch (stage) {
    case "filter": return "滤";
    case "parser": return "析";
    case "cleaner": return "洗";
    case "standardizer": return "标";
    case "decision": return "决";
    case "pass": return "过";
    default: return "处";
  }
}

function toItem(node: FlowNode, sinks: DatalakeSink[], subscribers: DlSubscription[]): StageItem {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const kind = (data.nodeKind as ServiceNodeKind) ?? "stage";
  const summary = String((data.presentation as { summary?: string } | undefined)?.summary ?? "");
  const base = {
    id: node.id,
    kind,
    index: typeof data.index === "number" ? data.index : 0,
    summary,
    registered: true,
    placeholder: false,
    enabled: true,
    raw: node,
    label: node.label,
    impl: "",
    glyph: "·",
  } as StageItem;

  if (kind === "collector") {
    base.placeholder = base.index < 0;
    base.label = node.label;
    base.impl = "采集器";
    base.glyph = node.label.includes("HTTP") ? "入" : "采";
    return base;
  }
  if (kind === "stage") {
    const stage = typeof data.stage === "string" ? data.stage : "filter";
    base.stage = stage;
    base.stageLabel = STAGE_LABELS[stage] ?? (stage === "pass" ? "直通" : stage);
    base.placeholder = stage === "pass";
    if (stage === "pass") {
      base.label = "直通";
      base.impl = "全部通过";
      base.glyph = "过";
    } else {
      // 真实 DSL 只有实现名（如 null / json）；主标签用实现名，副标签用所属阶段
      const impl = node.label.includes(" · ") ? node.label.split(" · ").slice(1).join(" · ") : node.label;
      base.label = impl;
      base.impl = base.stageLabel;
      base.glyph = stageGlyph(stage);
    }
    return base;
  }
  if (kind === "sink") {
    const sinkType = String(data.sinkType ?? "");
    base.placeholder = base.index < 0;
    base.label = sinkType || "Sink";
    base.impl = sinkType || "sink";
    base.registered = sinks.some((item) => item.type === sinkType);
    base.enabled = base.placeholder ? true : base.registered;
    base.glyph = SINK_GLYPH[sinkType] ?? "投";
    return base;
  }
  // subscriber
  const subscriberId = String(data.subscriberId ?? "");
  base.subscriberId = subscriberId;
  base.placeholder = !subscriberId;
  base.label = subscriberId || "订阅客户端";
  const live = subscribers.find((item) => item.subscriberId === subscriberId);
  base.enabled = live ? live.enabled !== false : !base.placeholder;
  base.impl = live ? (live.enabled ? "启用" : "已禁用") : "等待 SPI 注册";
  base.glyph = "◦";
  return base;
}

/**
 * 构建服务编排舞台模型。
 *
 * @param service     服务（含 runtime）
 * @param dsl         绑定管线 DSL
 * @param subscribers 订阅客户端
 * @param sinks       已注册 Sink
 */
export function buildStageModel(
  service: DlService,
  dsl: string | undefined,
  subscribers: DlSubscription[] = [],
  sinks: DatalakeSink[] = [],
): StageModel {
  const { data } = buildServiceGraph(service, dsl, subscribers, sinks, { compact: false });
  const all = data.nodes.map((node) => toItem(node, sinks, subscribers));
  const byId = new Map(all.map((item) => [item.id, item]));
  const collectors = all.filter((item) => item.kind === "collector");
  const stageItems = all.filter((item) => item.kind === "stage");
  const sinksItems = all.filter((item) => item.kind === "sink");
  const subscriberItems = all.filter((item) => item.kind === "subscriber");

  const stages: StageGroup[] = [];
  for (const stage of PIPELINE_STAGES) {
    const items = stageItems.filter((item) => item.stage === stage);
    if (items.length) stages.push({ key: stage, label: STAGE_LABELS[stage] ?? stage, items });
  }

  const edges: StageEdge[] = (data.edges ?? [])
    .filter((edge) => byId.has(edge.from) && byId.has(edge.to))
    .map((edge) => ({ from: edge.from, to: edge.to, subscriber: byId.get(edge.to)?.kind === "subscriber" }));

  return {
    serviceId: service.id,
    serviceName: service.name || service.id,
    pipelineId: service.pipelineId || "",
    running: Boolean(service.runtime?.running),
    degraded: Boolean(service.runtime?.degraded),
    collectors,
    stages,
    stageItems,
    sinks: sinksItems,
    subscribers: subscriberItems,
    all,
    edges,
  };
}
